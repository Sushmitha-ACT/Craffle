/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  ShoppingCart, Minus, Plus, Trash2, ArrowRight,
  ArrowLeft, Store, Truck, ShieldCheck, Sparkles, AlertTriangle
} from 'lucide-react';
import { CartItem } from '@shared/types';

interface CartPageProps {
  items: CartItem[];
  loading?: boolean;
  onUpdateQuantity: (productId: string, delta: number, fulfillmentMethod?: 'DELIVERY' | 'SELF_PICKUP') => void;
  onRemoveItem: (productId: string, fulfillmentMethod?: 'DELIVERY' | 'SELF_PICKUP') => void;
  onContinueShopping: () => void;
  onProceedToCheckout: () => void;
}

export default function CartPage({
  items,
  loading = false,
  onUpdateQuantity,
  onRemoveItem,
  onContinueShopping,
  onProceedToCheckout
}: CartPageProps) {
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const productSubtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const hasDeliveryItem = items.some((i) => i.fulfillmentMethod !== 'SELF_PICKUP');
  const deliveryCharge = items.length > 0 && hasDeliveryItem ? (productSubtotal >= 500 ? 0 : 29) : 0;
  const totalAmount = productSubtotal + deliveryCharge;

  const distinctSellerIds = new Set(items.map((i) => {
    const raw = i.sellerId as any;
    return typeof raw === 'object' && raw !== null ? (raw._id || raw.id || String(raw)) : String(raw || '');
  }).filter(Boolean));
  const hasMultipleSellers = distinctSellerIds.size > 1;
  const hasStockIssue = items.some((i) => i.stock <= 0 || i.quantity > i.stock);

  return (
    <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-8 page-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 mb-8 border-b border-[var(--border)]">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-orange-500/10 text-[#FF6B35] flex items-center justify-center border border-orange-500/20 shrink-0">
            <ShoppingCart className="w-6 h-6 sm:w-7 sm:h-7" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text)] tracking-tight">
              Shopping Cart
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              {totalCount === 0
                ? 'Review items before heading to secure checkout'
                : `${totalCount} ${totalCount === 1 ? 'item' : 'items'} ready in your cart`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onContinueShopping}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--panel)] border border-[var(--border)] text-sm font-bold text-[var(--text)] hover:border-[#FF6B35] hover:text-[#FF6B35] transition-colors w-fit cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Continue Shopping
        </button>
      </div>

      {loading ? (
        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-16 flex flex-col items-center justify-center">
          <div className="w-10 h-10 border-4 border-[var(--border)] border-t-[#FF6B35] rounded-full animate-spin mb-4" />
          <p className="text-sm font-semibold text-[var(--text-secondary)]">Loading your cart...</p>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-12 sm:p-16 text-center shadow-sm flex flex-col items-center justify-center min-h-[400px]">
          <div className="w-20 h-20 rounded-3xl bg-orange-500/10 border border-orange-500/20 text-[#FF6B35] flex items-center justify-center mb-5">
            <ShoppingCart className="w-10 h-10" />
          </div>
          <h2 className="text-2xl font-extrabold text-[var(--text)] mb-2">Your Craffle cart is empty</h2>
          <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-md mb-7 leading-relaxed">
            Explore freshly prepared foods, pickles, cakes, and handmade gifts from local creators near you.
          </p>
          <button
            type="button"
            onClick={onContinueShopping}
            className="px-7 py-3.5 rounded-2xl bg-[#FF6B35] hover:bg-[#e65a2a] text-white font-bold text-sm sm:text-base shadow-md shadow-orange-500/20 transition-all inline-flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" /> Browse Homemade Creations
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Cart Items */}
          <div className="lg:col-span-8 space-y-4">
            {hasMultipleSellers && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 flex items-start gap-3 text-xs sm:text-sm font-semibold">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-500" />
                <div>
                  Your cart currently contains items from {distinctSellerIds.size} different sellers. Each checkout order must contain items from a single creator—please remove items from other sellers or use <strong>Buy Now</strong> for single-creator checkout.
                </div>
              </div>
            )}

            {items.map((item) => {
              const atMaxStock = item.quantity >= item.stock;
              const lineTotal = item.price * item.quantity;

              return (
                <div
                  key={`${item.productId}_${item.fulfillmentMethod}`}
                  className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row gap-4 sm:items-center justify-between transition-colors"
                >
                  <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
                    <div className="w-24 h-24 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] overflow-hidden shrink-0">
                      <img
                        src={item.image || 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=300&auto=format&fit=crop&q=80'}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#FF6B35]">
                        <Store className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{item.sellerName || 'Local Creator'}</span>
                      </div>
                      <h3 className="text-base sm:text-lg font-bold text-[var(--text)] truncate">
                        {item.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--text)]">Unit Price: ₹{item.price}</span>
                        <span>•</span>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--bg-secondary)] border border-[var(--border)] font-semibold">
                          {item.fulfillmentMethod === 'SELF_PICKUP' ? 'Self Pickup' : 'Home Delivery'}
                        </span>
                        <span>•</span>
                        <span className={item.stock <= 5 ? 'text-amber-600 font-bold' : 'text-[var(--muted)]'}>
                          {item.stock > 0 ? `${item.stock} in stock` : 'Out of stock'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quantity + Line Price + Remove */}
                  <div className="flex items-center justify-between sm:justify-end gap-4 sm:gap-6 pt-3 sm:pt-0 border-t sm:border-t-0 border-[var(--border)]">
                    <div className="flex flex-col items-start sm:items-center gap-1">
                      <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => onUpdateQuantity(item.productId, -1, item.fulfillmentMethod)}
                          className="w-9 h-9 flex items-center justify-center hover:bg-[var(--panel)] text-[var(--text)] transition-colors cursor-pointer"
                          aria-label={`Decrease quantity of ${item.name}`}
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="w-10 h-9 flex items-center justify-center text-sm font-extrabold text-[var(--text)] bg-[var(--panel)] border-x border-[var(--border)]">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={atMaxStock}
                          onClick={() => onUpdateQuantity(item.productId, 1, item.fulfillmentMethod)}
                          className="w-9 h-9 flex items-center justify-center hover:bg-[var(--panel)] disabled:opacity-40 disabled:cursor-not-allowed text-[var(--text)] transition-colors cursor-pointer"
                          aria-label={`Increase quantity of ${item.name}`}
                          title={atMaxStock ? `Max available stock (${item.stock}) reached` : 'Increase quantity'}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      {atMaxStock && (
                        <span className="text-[10px] font-bold text-amber-600">Max stock reached</span>
                      )}
                    </div>

                    <div className="text-right min-w-[76px]">
                      <div className="text-lg font-black text-[var(--text)]">₹{lineTotal}</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.productId, item.fulfillmentMethod)}
                      className="p-2.5 rounded-xl text-rose-500 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
                      title="Remove item"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="w-4.5 h-4.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Order Summary */}
          <div className="lg:col-span-4 lg:sticky lg:top-[96px]">
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-6 shadow-sm space-y-5">
              <h2 className="text-lg font-extrabold text-[var(--text)] pb-3 border-b border-[var(--border)]">
                Price Summary
              </h2>

              <div className="space-y-3 text-sm">
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Product Subtotal ({totalCount} {totalCount === 1 ? 'item' : 'items'})</span>
                  <span className="font-bold text-[var(--text)]">₹{productSubtotal}</span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[var(--muted)]" /> Delivery Charge
                  </span>
                  <span className={`font-bold ${deliveryCharge === 0 ? 'text-emerald-600' : 'text-[var(--text)]'}`}>
                    {deliveryCharge === 0 ? 'FREE' : `₹${deliveryCharge}`}
                  </span>
                </div>

                {hasDeliveryItem && productSubtotal < 500 && (
                  <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 text-xs font-semibold text-[#FF6B35]">
                    Add ₹{500 - productSubtotal} more to unlock FREE delivery!
                  </div>
                )}

                <div className="pt-3 border-t border-[var(--border)] flex justify-between items-center">
                  <span className="text-base font-extrabold text-[var(--text)]">Total Amount</span>
                  <span className="text-2xl font-black text-[#FF6B35]">₹{totalAmount}</span>
                </div>
              </div>

              <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                Final prices and stock are verified securely by Craffle servers at checkout.
              </p>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={hasMultipleSellers || hasStockIssue}
                  onClick={onProceedToCheckout}
                  className="w-full py-3.5 px-5 rounded-2xl bg-[#FF6B35] hover:bg-[#e65a2a] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm sm:text-base shadow-md shadow-orange-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Proceed to Checkout</span>
                  <ArrowRight className="w-4.5 h-4.5" />
                </button>

                <button
                  type="button"
                  onClick={onContinueShopping}
                  className="w-full py-3 px-5 rounded-2xl bg-[var(--bg-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-[var(--text)] font-bold text-sm transition-colors cursor-pointer"
                >
                  Continue Shopping
                </button>
              </div>

              <div className="pt-2 border-t border-[var(--border)] flex items-center justify-center gap-2 text-xs text-[var(--muted)] font-semibold">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <span>Verified Razorpay Protection</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
