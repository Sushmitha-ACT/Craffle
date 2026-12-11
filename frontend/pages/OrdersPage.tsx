/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  Package, Search, ArrowUpDown, CheckCircle2,
  Clock, Truck, MapPin, Phone, ChefHat, Copy, Check,
  XCircle, Store, ShoppingBag, CreditCard,
  AlertCircle, X, Eye, Navigation, RotateCcw
} from 'lucide-react';
import { Order, OrderItem } from '@shared/types';

interface OrdersPageProps {
  orders: Order[];
  onSelectOrder: (order: Order) => void;
  onCancelOrder?: (orderId: string) => void;
  onExplore?: () => void;
}

type StatusFilter =
  | 'ALL'
  | 'PENDING'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REFUNDED';

type SortOption = 'NEWEST' | 'OLDEST' | 'AMOUNT_HIGH' | 'AMOUNT_LOW';

const DELIVERY_STEPS = [
  { status: 'Pending', label: 'Order Placed', icon: Clock, desc: 'Order received and awaiting confirmation' },
  { status: 'Confirmed', label: 'Confirmed', icon: Package, desc: 'Order confirmed by seller' },
  { status: 'Preparing', label: 'Preparing', icon: ChefHat, desc: 'Creator is preparing your items' },
  { status: 'Ready for Pickup', label: 'Packed & Ready', icon: Package, desc: 'Ready for delivery pickup' },
  { status: 'Delivery Partner Assigned', label: 'Partner Assigned', icon: Truck, desc: 'Delivery partner assigned' },
  { status: 'Out for Delivery', label: 'Out for Delivery', icon: Truck, desc: 'On the way to your address' },
  { status: 'Delivered', label: 'Delivered', icon: CheckCircle2, desc: 'Delivered successfully' },
];

const PICKUP_STEPS = [
  { status: 'Pending', label: 'Request Sent', icon: Clock, desc: 'Self-pickup request received' },
  { status: 'Confirmed', label: 'Confirmed', icon: Package, desc: 'Order confirmed by seller' },
  { status: 'Preparing', label: 'Preparing', icon: ChefHat, desc: 'Creator is preparing your items' },
  { status: 'Ready for Pickup', label: 'Ready for Pickup', icon: MapPin, desc: 'Ready for collection at seller location' },
  { status: 'Picked Up', label: 'Picked Up', icon: CheckCircle2, desc: 'Collected successfully' },
];

export default function OrdersPage({ orders, onSelectOrder, onCancelOrder, onExplore }: OrdersPageProps) {
  const safeOrders = useMemo(() => (Array.isArray(orders) ? orders : []), [orders]);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('NEWEST');
  const [detailOrder, setDetailOrder] = useState<any | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const classifyOrder = (o: any): Exclude<StatusFilter, 'ALL'> => {
    const refundSt = String(o.refundStatus || 'NONE').toUpperCase();
    const paySt = String(o.paymentStatus || '').toUpperCase();
    if (refundSt === 'REFUNDED' || paySt === 'REFUNDED') return 'REFUNDED';

    const st = String(o.status || 'Pending').toUpperCase();
    if (st === 'CANCELLED') return 'CANCELLED';
    if (st === 'DELIVERED' || st === 'PICKED UP') return 'DELIVERED';
    if (st === 'OUT FOR DELIVERY') return 'OUT_FOR_DELIVERY';
    if (st === 'PREPARING' || st === 'READY FOR PICKUP' || st === 'DELIVERY PARTNER ASSIGNED') return 'PROCESSING';
    if (st === 'CONFIRMED') return 'CONFIRMED';
    return 'PENDING';
  };

  const counts = useMemo(() => {
    const map: Record<StatusFilter, number> = {
      ALL: safeOrders.length,
      PENDING: 0,
      CONFIRMED: 0,
      PROCESSING: 0,
      OUT_FOR_DELIVERY: 0,
      DELIVERED: 0,
      CANCELLED: 0,
      REFUNDED: 0
    };
    let totalSpent = 0;

    safeOrders.forEach((o: any) => {
      const cat = classifyOrder(o);
      map[cat]++;
      if (cat !== 'CANCELLED' && cat !== 'REFUNDED') {
        totalSpent += Number(o.total || 0);
      }
    });

    const activeCount = map.PENDING + map.CONFIRMED + map.PROCESSING + map.OUT_FOR_DELIVERY;
    return { ...map, activeCount, totalSpent };
  }, [safeOrders]);

  const filteredOrders = useMemo(() => {
    let list = [...safeOrders];

    if (statusFilter !== 'ALL') {
      list = list.filter((o) => classifyOrder(o) === statusFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((o: any) => {
        const idMatch = (o.id || o._id || '').toLowerCase().includes(q);
        const sellerMatch = (o.sellerName || '').toLowerCase().includes(q);
        const itemsMatch = Array.isArray(o.items) && o.items.some((i: any) => (i.name || '').toLowerCase().includes(q));
        return idMatch || sellerMatch || itemsMatch;
      });
    }

    list.sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      const totalA = Number(a.total || 0);
      const totalB = Number(b.total || 0);
      if (sortBy === 'OLDEST') return dateA - dateB;
      if (sortBy === 'AMOUNT_HIGH') return totalB - totalA;
      if (sortBy === 'AMOUNT_LOW') return totalA - totalB;
      return dateB - dateA;
    });

    return list;
  }, [safeOrders, statusFilter, searchQuery, sortBy]);

  const handleCopyId = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return 'Recent';
    try {
      return new Date(dateStr).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return dateStr;
    }
  };

  const formatDateTime = (dateStr?: string) => {
    if (!dateStr) return 'Recent';
    try {
      return new Date(dateStr).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  };

  const getFulfillmentBadge = (o: any) => {
    const cat = classifyOrder(o);
    if (cat === 'DELIVERED') {
      return {
        label: o.status || 'Delivered',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
      };
    }
    if (cat === 'REFUNDED') {
      return {
        label: 'Refunded',
        className: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-800'
      };
    }
    if (cat === 'CANCELLED') {
      return {
        label: 'Cancelled',
        className: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800'
      };
    }
    if (cat === 'OUT_FOR_DELIVERY' || cat === 'PROCESSING') {
      return {
        label: o.status || 'Processing',
        className: 'bg-orange-50 text-[#FF6B35] border-orange-200 dark:bg-orange-950/40 dark:text-orange-400 dark:border-orange-800'
      };
    }
    if (cat === 'CONFIRMED') {
      return {
        label: 'Confirmed',
        className: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800'
      };
    }
    return {
      label: o.status || 'Pending',
      className: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800'
    };
  };

  const getPaymentBadge = (o: any) => {
    const payStatus = String(o.paymentStatus || 'Pending');
    const upper = payStatus.toUpperCase();
    const method = String(o.paymentMethod || 'RAZORPAY').toUpperCase();
    const label = upper === 'COMPLETED' ? 'Paid' : payStatus;

    if (upper === 'COMPLETED') {
      return {
        text: `${label} (${method})`,
        className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
      };
    }
    if (upper === 'REFUNDED') {
      return {
        text: `Refunded (${method})`,
        className: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20'
      };
    }
    if (upper === 'FAILED') {
      return {
        text: `Failed (${method})`,
        className: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
      };
    }
    return {
      text: `${label} (${method})`,
      className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
    };
  };

  const filterTabs: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'ALL', label: 'All Orders', count: counts.ALL },
    { key: 'PENDING', label: 'Pending', count: counts.PENDING },
    { key: 'CONFIRMED', label: 'Confirmed', count: counts.CONFIRMED },
    { key: 'PROCESSING', label: 'Processing', count: counts.PROCESSING },
    { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', count: counts.OUT_FOR_DELIVERY },
    { key: 'DELIVERED', label: 'Delivered', count: counts.DELIVERED },
    { key: 'CANCELLED', label: 'Cancelled', count: counts.CANCELLED },
    { key: 'REFUNDED', label: 'Refunded', count: counts.REFUNDED },
  ];

  return (
    <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-8 page-enter">
      {/* HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-6 mb-6 border-b border-[var(--border)]">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-orange-500/10 text-[#FF6B35] flex items-center justify-center shrink-0 border border-orange-500/20">
            <Package className="w-6 h-6 sm:w-7 sm:h-7" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text)] tracking-tight">
              My Orders
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Track live fulfillment, review payment receipts, and inspect your Craffle purchases
            </p>
          </div>
        </div>

        {/* Search & Sort */}
        {safeOrders.length > 0 && (
          <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
            <div className="relative flex-1 sm:w-72">
              <Search className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by order ID, product or seller..."
                className="w-full pl-10 pr-8 py-2.5 bg-[var(--panel)] border border-[var(--border)] rounded-xl text-sm text-[var(--text)] placeholder-[var(--muted)] outline-none focus:border-[#FF6B35] focus:ring-2 focus:ring-orange-500/20"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
                  title="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ArrowUpDown className="w-4 h-4 text-[var(--muted)] hidden sm:block" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full sm:w-auto px-3 py-2.5 bg-[var(--panel)] border border-[var(--border)] rounded-xl text-sm font-semibold text-[var(--text)] outline-none focus:border-[#FF6B35] cursor-pointer"
              >
                <option value="NEWEST">Newest First</option>
                <option value="OLDEST">Oldest First</option>
                <option value="AMOUNT_HIGH">Highest Amount</option>
                <option value="AMOUNT_LOW">Lowest Amount</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {safeOrders.length === 0 ? (
        <div className="bg-[var(--panel)] rounded-3xl p-12 sm:p-16 text-center border border-[var(--border)] shadow-xs flex flex-col items-center justify-center min-h-[380px]">
          <div className="w-20 h-20 bg-orange-500/10 border border-orange-500/20 text-[#FF6B35] rounded-3xl flex items-center justify-center mb-5">
            <Package className="w-10 h-10" />
          </div>
          <h2 className="text-2xl font-extrabold text-[var(--text)] mb-2">No orders placed yet</h2>
          <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-md mb-6 leading-relaxed">
            Discover passionate home chefs and handmade creators in your neighborhood to place your first order.
          </p>
          <button
            type="button"
            onClick={() => (onExplore ? onExplore() : (window.location.hash = 'home'))}
            className="px-7 py-3.5 bg-[#FF6B35] hover:bg-[#e05621] text-white font-bold rounded-2xl shadow-md shadow-orange-500/20 transition-all inline-flex items-center gap-2 cursor-pointer"
          >
            <ShoppingBag className="w-5 h-5" /> Explore Homemade Creations
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* COMPACT PURCHASE SUMMARY */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl px-4 py-3.5 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] block">Total Orders</span>
                <span className="text-xl font-black text-[var(--text)]">{counts.ALL}</span>
              </div>
              <Package className="w-5 h-5 text-[var(--muted)]" />
            </div>
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl px-4 py-3.5 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] block">Active</span>
                <span className="text-xl font-black text-[#FF6B35]">{counts.activeCount}</span>
              </div>
              <Truck className="w-5 h-5 text-[#FF6B35]" />
            </div>
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl px-4 py-3.5 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] block">Delivered</span>
                <span className="text-xl font-black text-emerald-600">{counts.DELIVERED}</span>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </div>
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl px-4 py-3.5 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] block">Total Spent</span>
                <span className="text-xl font-black text-[var(--text)]">₹{counts.totalSpent.toLocaleString('en-IN')}</span>
              </div>
              <CreditCard className="w-5 h-5 text-[var(--muted)]" />
            </div>
          </div>

          {/* STATUS SEGMENTED TABS */}
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl p-2 flex items-center gap-1.5 overflow-x-auto custom-scrollbar">
            {filterTabs.map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${active
                      ? 'bg-[#FF6B35] text-white shadow-xs'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]'
                    }`}
                >
                  <span>{tab.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${active ? 'bg-white/25 text-white' : 'bg-[var(--bg-secondary)] text-[var(--muted)]'
                    }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ORDERS LIST */}
          {filteredOrders.length === 0 ? (
            <div className="bg-[var(--panel)] rounded-2xl p-12 text-center border border-[var(--border)] flex flex-col items-center justify-center">
              <AlertCircle className="w-10 h-10 text-[var(--muted)] mb-3" />
              <h3 className="text-lg font-bold text-[var(--text)] mb-1">No matching orders found</h3>
              <p className="text-sm text-[var(--text-secondary)] mb-4">Try clearing your search query or switching status tabs.</p>
              <button
                type="button"
                onClick={() => { setStatusFilter('ALL'); setSearchQuery(''); }}
                className="px-5 py-2 text-xs font-bold bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-[var(--text)] hover:border-[#FF6B35] cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredOrders.map((order: any, idx) => {
                const orderId = order.id || order._id || `order-${idx}`;
                const items: OrderItem[] = Array.isArray(order.items) ? order.items : [];
                const firstItem = items[0];
                const totalQty = items.reduce((s, i) => s + Number(i.quantity || 1), 0);
                const statusBadge = getFulfillmentBadge(order);
                const payBadge = getPaymentBadge(order);
                const cat = classifyOrder(order);
                const canTrack = !['CANCELLED', 'REFUNDED'].includes(cat);

                return (
                  <div
                    key={orderId}
                    className="bg-[var(--panel)] border border-[var(--border)] hover:border-orange-300 dark:hover:border-orange-800/70 rounded-2xl p-4 sm:p-5 shadow-xs transition-all"
                  >
                    {/* Card Top Metadata Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-4 border-b border-[var(--border)]/70">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <button
                          type="button"
                          onClick={(e) => handleCopyId(orderId, e)}
                          className="inline-flex items-center gap-1.5 font-mono font-bold text-[var(--text)] bg-[var(--bg-secondary)] px-2.5 py-1 rounded-lg border border-[var(--border)] hover:border-[#FF6B35] cursor-pointer"
                          title="Copy Order ID"
                        >
                          <span>#{orderId.slice(-8)}</span>
                          {copiedId === orderId ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 text-[var(--muted)]" />}
                        </button>
                        <span className="text-[var(--text-secondary)] font-medium">
                          {formatDate(order.createdAt)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)] bg-[var(--bg-secondary)] px-2 py-0.5 rounded-md border border-[var(--border)] font-semibold">
                          {String(order.fulfillmentMethod).toUpperCase() === 'SELF_PICKUP' ? (
                            <><Store className="w-3 h-3 text-[#FF6B35]" /> Self Pickup</>
                          ) : (
                            <><Truck className="w-3 h-3 text-[#FF6B35]" /> Delivery</>
                          )}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-0.5 text-[11px] font-bold rounded-full border ${payBadge.className}`}>
                          {payBadge.text}
                        </span>
                        <span className={`px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider rounded-full border ${statusBadge.className}`}>
                          {statusBadge.label}
                        </span>
                      </div>
                    </div>

                    {/* Card Main Body */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start gap-4 min-w-0 flex-1">
                        <div className="w-20 h-20 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center">
                          {firstItem?.image ? (
                            <img src={firstItem.image} alt={firstItem.name} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-7 h-7 text-[var(--muted)]" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <h3 className="text-base sm:text-lg font-bold text-[var(--text)] truncate">
                            {firstItem?.name || 'Homemade Creation'}
                            {items.length > 1 && (
                              <span className="text-xs font-semibold text-[var(--muted)] ml-2">
                                +{items.length - 1} more item{items.length - 1 > 1 ? 's' : ''}
                              </span>
                            )}
                          </h3>
                          <p className="text-xs sm:text-sm font-semibold text-[#FF6B35] flex items-center gap-1.5 truncate">
                            <Store className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{order.sellerName || 'Craffle Creator'}</span>
                          </p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            Quantity: <strong className="text-[var(--text)]">{totalQty}</strong>
                            {order.address && String(order.fulfillmentMethod).toUpperCase() !== 'SELF_PICKUP' && (
                              <span className="ml-3 hidden sm:inline">• {order.address}</span>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Total + Action Buttons */}
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-4 pt-3 md:pt-0 border-t md:border-t-0 border-[var(--border)]/70">
                        <div className="md:text-right">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] block">Total</span>
                          <span className="text-xl font-black text-[var(--text)]">₹{order.total ?? 0}</span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailOrder(order)}
                            className="px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] hover:bg-[var(--border)] border border-[var(--border)] text-xs font-bold text-[var(--text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" /> View Details
                          </button>

                          {canTrack && (
                            <button
                              type="button"
                              onClick={() => onSelectOrder(order)}
                              className="px-4 py-2 rounded-xl bg-[#FF6B35] hover:bg-[#e65a2a] text-white text-xs font-bold shadow-xs inline-flex items-center gap-1.5 transition-all cursor-pointer"
                            >
                              <Navigation className="w-3.5 h-3.5" /> Track Order
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ORDER DETAILS MODAL */}
      {detailOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailOrder(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[var(--panel)] border border-[var(--border)] rounded-3xl shadow-2xl p-6 sm:p-7 space-y-6 text-[var(--text)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border)]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#FF6B35]">Order Details</span>
                  <span className="font-mono text-xs font-bold text-[var(--muted)]">#{detailOrder.id}</span>
                </div>
                <h2 className="text-xl font-extrabold text-[var(--text)] mt-1">
                  {detailOrder.sellerName || 'Craffle Creator'}
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Placed on {formatDateTime(detailOrder.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="p-2 rounded-xl hover:bg-[var(--bg-secondary)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Close order details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cancellation / Refund Info */}
            {(classifyOrder(detailOrder) === 'CANCELLED' || classifyOrder(detailOrder) === 'REFUNDED') && (
              <div className={`p-4 rounded-2xl border flex items-start gap-3 text-xs sm:text-sm ${classifyOrder(detailOrder) === 'REFUNDED'
                  ? 'bg-purple-500/10 border-purple-500/25 text-purple-700 dark:text-purple-300'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
                }`}>
                {classifyOrder(detailOrder) === 'REFUNDED' ? (
                  <RotateCcw className="w-5 h-5 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <p className="font-bold">
                    {classifyOrder(detailOrder) === 'REFUNDED'
                      ? `Order Cancelled & Refunded (₹${detailOrder.refundAmount || detailOrder.total})`
                      : 'Order Cancelled'}
                  </p>
                  {detailOrder.cancelReason && <p>Reason: {detailOrder.cancelReason}</p>}
                  {detailOrder.refundId && <p className="font-mono text-xs">Refund Reference: {detailOrder.refundId}</p>}
                </div>
              </div>
            )}

            {/* Status Timeline */}
            {!['CANCELLED', 'REFUNDED'].includes(classifyOrder(detailOrder)) && (
              <div className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-2xl p-5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)] mb-4">
                  Order Status Timeline
                </h3>
                {(() => {
                  const isPickup = String(detailOrder.fulfillmentMethod || '').toUpperCase() === 'SELF_PICKUP';
                  const steps = isPickup ? PICKUP_STEPS : DELIVERY_STEPS;
                  const statusRaw = String(detailOrder.status || 'Pending').toLowerCase();
                  const idx = steps.findIndex((s) => s.status.toLowerCase() === statusRaw);
                  const activeIdx = idx >= 0 ? idx : 0;
                  const isFinalDone = statusRaw === 'delivered' || statusRaw === 'picked up';

                  return (
                    <div className="space-y-3.5 relative pl-1">
                      {steps.map((st, sIdx) => {
                        const completed = sIdx < activeIdx || (isFinalDone && sIdx === activeIdx);
                        const current = sIdx === activeIdx && !isFinalDone;
                        return (
                          <div key={st.status} className="flex items-start gap-3 relative">
                            {sIdx < steps.length - 1 && (
                              <div className={`absolute left-[13px] top-[24px] bottom-[-14px] w-0.5 ${sIdx < activeIdx ? 'bg-emerald-500' : 'bg-[var(--border)]'
                                }`} />
                            )}
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 z-10 ${completed
                                ? 'bg-emerald-500 text-white'
                                : current
                                  ? 'bg-[#FF6B35] text-white ring-4 ring-orange-500/20'
                                  : 'bg-[var(--panel)] text-[var(--muted)] border border-[var(--border)]'
                              }`}>
                              {completed ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <st.icon className="w-3.5 h-3.5" />}
                            </div>
                            <div className="flex-1 min-w-0 pt-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className={`text-xs font-extrabold ${current ? 'text-[#FF6B35]' : completed ? 'text-[var(--text)]' : 'text-[var(--muted)]'
                                  }`}>
                                  {st.label}
                                </span>
                                {current && (
                                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-orange-500/10 text-[#FF6B35]">
                                    Current
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[var(--text-secondary)]">{st.desc}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Product Details */}
            <div className="space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--muted)]">
                Products ({detailOrder.items?.length || 0})
              </h3>
              <div className="space-y-2">
                {(detailOrder.items || []).map((item: any, i: number) => (
                  <div key={i} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] text-xs sm:text-sm">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-[var(--panel)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center">
                        {item.image ? <img src={item.image} alt={item.name} className="w-full h-full object-cover" /> : <Package className="w-5 h-5 text-[var(--muted)]" />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-[var(--text)] truncate">{item.name}</p>
                        <p className="text-xs text-[var(--text-secondary)]">Qty: {item.quantity} × ₹{item.price}</p>
                      </div>
                    </div>
                    <span className="font-extrabold text-[var(--text)] shrink-0">₹{(item.quantity || 1) * (item.price || 0)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Grid: Payment Info + Delivery & Seller Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] space-y-2">
                <h4 className="font-extrabold uppercase tracking-wider text-[var(--muted)]">Order & Payment Summary</h4>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Product Subtotal</span>
                  <span className="font-bold">₹{detailOrder.productSubtotal ?? detailOrder.total}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Delivery Charge</span>
                  <span className="font-bold">{detailOrder.deliveryCharge ? `₹${detailOrder.deliveryCharge}` : 'FREE'}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[var(--border)] text-sm">
                  <span className="font-extrabold">Total Payable</span>
                  <span className="font-black text-[#FF6B35]">₹{detailOrder.total ?? 0}</span>
                </div>
                <div className="pt-2 border-t border-[var(--border)] space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Method</span>
                    <span className="font-bold uppercase">{detailOrder.paymentMethod || 'RAZORPAY'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Payment Status</span>
                    <span className="font-bold">{detailOrder.paymentStatus || 'Pending'}</span>
                  </div>
                  {detailOrder.paymentId && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Payment Ref</span>
                      <span className="font-mono truncate">{detailOrder.paymentId}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border)] space-y-2">
                <h4 className="font-extrabold uppercase tracking-wider text-[var(--muted)]">Seller & Fulfillment Info</h4>
                <p className="font-bold text-[var(--text)] flex items-center gap-1.5">
                  <Store className="w-3.5 h-3.5 text-[#FF6B35]" /> {detailOrder.sellerName || 'Craffle Creator'}
                </p>
                {detailOrder.sellerAddress && (
                  <p className="text-[var(--text-secondary)]">Kitchen: {detailOrder.sellerAddress}</p>
                )}
                {detailOrder.sellerPhone && (
                  <p className="text-[var(--text-secondary)] flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" /> {detailOrder.sellerPhone}
                  </p>
                )}
                <div className="pt-2 border-t border-[var(--border)] space-y-1">
                  <p className="font-bold text-[var(--text)]">
                    {String(detailOrder.fulfillmentMethod).toUpperCase() === 'SELF_PICKUP' ? 'Self Pickup' : 'Home Delivery'}
                  </p>
                  {detailOrder.address && <p className="text-[var(--text-secondary)]">{detailOrder.address}</p>}
                  {detailOrder.phone && <p className="text-[var(--text-secondary)]">Customer Contact: {detailOrder.phone}</p>}
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[var(--border)]">
              {onCancelOrder && ['PENDING', 'CONFIRMED'].includes(classifyOrder(detailOrder)) && (
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('Cancel this order? Paid online orders are automatically refunded.')) {
                      onCancelOrder(detailOrder.id);
                      setDetailOrder(null);
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 border border-rose-500/20 text-xs font-bold cursor-pointer"
                >
                  Cancel Order
                </button>
              )}
              {!['CANCELLED', 'REFUNDED'].includes(classifyOrder(detailOrder)) && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailOrder;
                    setDetailOrder(null);
                    onSelectOrder(target);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-[#FF6B35] hover:bg-[#e65a2a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" /> Open Live Tracking
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
