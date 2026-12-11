import mongoose from 'mongoose';
import { FeeConfig } from '../models/FeeConfig.js';
import { SellerServiceFee } from '../models/SellerServiceFee.js';
import { AdminRevenue } from '../models/AdminRevenue.js';
import { CommissionAudit } from '../models/Commission.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { Seller } from '../models/Seller.js';
import { recordLedgerEntry } from './ledgerService.js';
import { runWithOptionalTransaction } from './transactionHelper.js';

// Craffle follows Meesho's 0% product sales commission model
export const PRODUCT_SALES_COMMISSION_RATE = 0;

export function roundCurrency(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export async function getFeeConfig() {
  let config: any = await FeeConfig.findOne({ key: 'default' }).lean();
  if (!config) {
    try {
      const created = await FeeConfig.create({
        key: 'default',
        isConfigured: false,
        productSalesCommissionRate: 0,
        serviceFeeType: 'FIXED',
        serviceFeeValue: 0,
        feeCalculationBasis: 'PER_ORDER',
        applyToHomeDelivery: true,
        applyToSelfPickup: false,
        cancellationFee: 0,
        returnFee: 0,
        adminSharePercentage: 0,
        deliveryPricingMode: 'FIXED',
        baseDeliveryFee: 29,
        perKmDeliveryFee: 0,
        freeDeliveryThreshold: 500,
        deliveryPartnerPayoutMode: 'FIXED',
        baseDeliveryPartnerPayout: 25,
        perKmDeliveryPartnerPayout: 0,
        taxRatePercentage: 0,
        effectiveFrom: new Date(),
        updatedBy: 'system',
        updatedByEmail: 'system@craffle.com'
      });
      config = created.toObject();
    } catch (err: any) {
      if (err?.code === 11000) {
        config = await FeeConfig.findOne({ key: 'default' }).lean();
      } else {
        throw err;
      }
    }
  }
  return config!;
}

// Keep backward-compatible alias used by server startup sync
export async function getCommissionConfig() {
  const cfg = await getFeeConfig();
  return { ...cfg, commissionRate: 0 };
}

export async function updateFeeConfig(params: {
  serviceFeeType?: 'FIXED' | 'PERCENTAGE';
  serviceFeeValue?: number;
  feeCalculationBasis?: 'PRODUCT_SUBTOTAL' | 'PER_ORDER';
  applyToHomeDelivery?: boolean;
  applyToSelfPickup?: boolean;
  cancellationFee?: number;
  returnFee?: number;
  adminSharePercentage?: number;
  deliveryPricingMode?: 'FIXED' | 'DISTANCE_BASED';
  baseDeliveryFee?: number;
  perKmDeliveryFee?: number;
  freeDeliveryThreshold?: number;
  deliveryPartnerPayoutMode?: 'FIXED' | 'DISTANCE_BASED';
  baseDeliveryPartnerPayout?: number;
  perKmDeliveryPartnerPayout?: number;
  taxRatePercentage?: number;
  effectiveFrom?: string | Date;
  productSalesCommissionRate?: number;
  actorId: string;
  actorRole: string;
  actorEmail?: string;
  reason?: string;
}) {
  if (params.productSalesCommissionRate !== undefined && Number(params.productSalesCommissionRate) !== 0) {
    throw new Error('Product sales commission must remain 0% under Craffle business rules');
  }

  const feeVal = params.serviceFeeValue !== undefined ? Number(params.serviceFeeValue) : undefined;
  if (feeVal !== undefined && (!Number.isFinite(feeVal) || feeVal < 0)) {
    throw new Error('Service fee value must be a non-negative number');
  }
  if (params.serviceFeeType === 'PERCENTAGE' && feeVal !== undefined && feeVal > 100) {
    throw new Error('Percentage service fee cannot exceed 100%');
  }

  const adminShare = params.adminSharePercentage !== undefined ? Number(params.adminSharePercentage) : undefined;
  if (adminShare !== undefined && (!Number.isFinite(adminShare) || adminShare < 0 || adminShare > 100)) {
    throw new Error('Admin revenue allocation percentage must be between 0 and 100');
  }

  return runWithOptionalTransaction(async (session) => {
    const existing: any = await FeeConfig.findOne({ key: 'default' }).session(session);
    const prevSnapshot = existing ? existing.toObject() : null;

    const updateSet: any = {
      isConfigured: true,
      productSalesCommissionRate: 0,
      updatedBy: params.actorId,
      updatedByEmail: params.actorEmail || 'admin@craffle.com'
    };

    if (params.serviceFeeType !== undefined) updateSet.serviceFeeType = params.serviceFeeType;
    if (feeVal !== undefined) updateSet.serviceFeeValue = roundCurrency(feeVal);
    if (params.feeCalculationBasis !== undefined) updateSet.feeCalculationBasis = params.feeCalculationBasis;
    if (params.applyToHomeDelivery !== undefined) updateSet.applyToHomeDelivery = Boolean(params.applyToHomeDelivery);
    if (params.applyToSelfPickup !== undefined) updateSet.applyToSelfPickup = Boolean(params.applyToSelfPickup);
    if (params.cancellationFee !== undefined) updateSet.cancellationFee = roundCurrency(Math.max(0, Number(params.cancellationFee)));
    if (params.returnFee !== undefined) updateSet.returnFee = roundCurrency(Math.max(0, Number(params.returnFee)));
    if (adminShare !== undefined) updateSet.adminSharePercentage = roundCurrency(adminShare);
    if (params.deliveryPricingMode !== undefined) updateSet.deliveryPricingMode = params.deliveryPricingMode;
    if (params.baseDeliveryFee !== undefined) updateSet.baseDeliveryFee = roundCurrency(Math.max(0, Number(params.baseDeliveryFee)));
    if (params.perKmDeliveryFee !== undefined) updateSet.perKmDeliveryFee = roundCurrency(Math.max(0, Number(params.perKmDeliveryFee)));
    if (params.freeDeliveryThreshold !== undefined) updateSet.freeDeliveryThreshold = roundCurrency(Math.max(0, Number(params.freeDeliveryThreshold)));
    if (params.deliveryPartnerPayoutMode !== undefined) updateSet.deliveryPartnerPayoutMode = params.deliveryPartnerPayoutMode;
    if (params.baseDeliveryPartnerPayout !== undefined) updateSet.baseDeliveryPartnerPayout = roundCurrency(Math.max(0, Number(params.baseDeliveryPartnerPayout)));
    if (params.perKmDeliveryPartnerPayout !== undefined) updateSet.perKmDeliveryPartnerPayout = roundCurrency(Math.max(0, Number(params.perKmDeliveryPartnerPayout)));
    if (params.taxRatePercentage !== undefined) updateSet.taxRatePercentage = roundCurrency(Math.min(100, Math.max(0, Number(params.taxRatePercentage))));
    updateSet.effectiveFrom = params.effectiveFrom ? new Date(params.effectiveFrom) : new Date();

    const updated: any = await FeeConfig.findOneAndUpdate(
      { key: 'default' },
      { $set: updateSet },
      { upsert: true, new: true, session }
    );

    await CommissionAudit.create(
      [
        {
          entityType: 'COMMISSION_CONFIG',
          entityId: updated._id.toString(),
          action: 'FEE_CONFIG_UPDATED',
          previousValue: prevSnapshot,
          newValue: updated.toObject(),
          actorId: params.actorId,
          actorRole: params.actorRole,
          actorEmail: params.actorEmail || 'admin@craffle.com',
          reason: params.reason || 'Admin updated seller service fee & delivery configuration (0% product sales commission)'
        }
      ],
      { session: session || undefined }
    );

    await recordLedgerEntry({
      entryId: `fee_cfg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      eventType: 'FEE_CONFIG_UPDATED',
      debitParty: 'SYSTEM',
      creditParty: 'CONFIG',
      amount: Number(updated.serviceFeeValue || 0),
      actorId: params.actorId,
      actorRole: params.actorRole,
      note: params.reason || 'Seller service fee configuration updated',
      metadata: {
        serviceFeeType: updated.serviceFeeType,
        serviceFeeValue: updated.serviceFeeValue,
        adminSharePercentage: updated.adminSharePercentage
      },
      session
    });

    return {
      previousConfig: prevSnapshot,
      config: updated.toObject()
    };
  });
}

export function computeDeliveryChargeWithConfig(
  productSubtotal: number,
  fulfillmentMethod: 'DELIVERY' | 'SELF_PICKUP',
  feeConfig: any,
  distanceKm: number = 0
): number {
  if (fulfillmentMethod === 'SELF_PICKUP') return 0;

  const threshold = Number(feeConfig?.freeDeliveryThreshold ?? 500);
  if (threshold > 0 && productSubtotal >= threshold) return 0;

  const base = Number(feeConfig?.baseDeliveryFee ?? 29);
  if (feeConfig?.deliveryPricingMode === 'DISTANCE_BASED') {
    const perKm = Number(feeConfig?.perKmDeliveryFee ?? 0);
    return roundCurrency(Math.max(0, base + Math.max(0, distanceKm) * perKm));
  }
  return roundCurrency(Math.max(0, base));
}

export function computeDeliveryCharge(productSubtotal: number, fulfillmentMethod: 'DELIVERY' | 'SELF_PICKUP'): number {
  if (fulfillmentMethod === 'SELF_PICKUP') return 0;
  return productSubtotal >= 500 ? 0 : 29;
}

export function computeDeliveryPartnerPayable(
  fulfillmentMethod: 'DELIVERY' | 'SELF_PICKUP',
  feeConfig: any,
  distanceKm: number = 0
): number {
  if (fulfillmentMethod === 'SELF_PICKUP') return 0;
  const base = Number(feeConfig?.baseDeliveryPartnerPayout ?? 25);
  if (feeConfig?.deliveryPartnerPayoutMode === 'DISTANCE_BASED') {
    const perKm = Number(feeConfig?.perKmDeliveryPartnerPayout ?? 0);
    return roundCurrency(Math.max(0, base + Math.max(0, distanceKm) * perKm));
  }
  return roundCurrency(Math.max(0, base));
}

export function computeOrderFeeBreakdown(params: {
  productSubtotal: number;
  fulfillmentMethod: 'DELIVERY' | 'SELF_PICKUP';
  feeConfig: any;
  distanceKm?: number;
}) {
  const subtotal = roundCurrency(Math.max(0, params.productSubtotal));
  const cfg = params.feeConfig;
  const distanceKm = Math.max(0, Number(params.distanceKm || 0));

  const deliveryCharge = computeDeliveryChargeWithConfig(subtotal, params.fulfillmentMethod, cfg, distanceKm);
  const deliveryPartnerPayout = computeDeliveryPartnerPayable(params.fulfillmentMethod, cfg, distanceKm);

  const taxRate = Number(cfg?.taxRatePercentage || 0);
  const taxAmount = taxRate > 0 ? roundCurrency((subtotal * taxRate) / 100) : 0;
  const totalAmount = roundCurrency(subtotal + deliveryCharge + taxAmount);

  // Enforce 0% product sales commission
  const commissionRate = 0;
  const commissionAmount = 0;

  // Apply seller service fee ONLY if configured and effective and enabled for the fulfillment method
  const isEffective =
    Boolean(cfg?.isConfigured) &&
    Number(cfg?.serviceFeeValue || 0) > 0 &&
    (!cfg?.effectiveFrom || new Date() >= new Date(cfg.effectiveFrom));

  const appliesToMethod =
    params.fulfillmentMethod === 'DELIVERY'
      ? Boolean(cfg?.applyToHomeDelivery)
      : Boolean(cfg?.applyToSelfPickup);

  let sellerServiceFee = 0;
  let appliedFeeType: 'FIXED' | 'PERCENTAGE' | 'NONE' = 'NONE';
  let appliedFeeValue = 0;

  if (isEffective && appliesToMethod) {
    appliedFeeType = cfg.serviceFeeType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED';
    appliedFeeValue = Number(cfg.serviceFeeValue || 0);
    if (appliedFeeType === 'PERCENTAGE') {
      sellerServiceFee = roundCurrency((subtotal * appliedFeeValue) / 100);
    } else {
      sellerServiceFee = roundCurrency(appliedFeeValue);
    }
    sellerServiceFee = Math.min(subtotal, Math.max(0, sellerServiceFee));
  }

  // Admin share is an internal allocation from Craffle's actual earned seller service fee (never deducted from seller again)
  const adminSharePct = roundCurrency(Math.min(100, Math.max(0, Number(cfg?.adminSharePercentage || 0))));
  const adminRevenueShare = roundCurrency((sellerServiceFee * adminSharePct) / 100);
  const craffleRemainingRevenue = roundCurrency(sellerServiceFee - adminRevenueShare);

  // Seller net earnings = productSubtotal - sellerServiceFee (0% sales commission)
  const sellerEarnings = roundCurrency(subtotal - sellerServiceFee);

  return {
    productSubtotal: subtotal,
    deliveryCharge,
    taxAmount,
    totalAmount,
    commissionRate,
    commissionAmount,
    sellerServiceFee,
    appliedFeeType,
    appliedFeeValue,
    feeBasis: cfg?.feeCalculationBasis || 'PER_ORDER',
    adminSharePercentage: adminSharePct,
    adminRevenueShare,
    craffleRemainingRevenue,
    deliveryPartnerPayout,
    sellerEarnings,
    feeConfigSnapshot: {
      isConfigured: Boolean(cfg?.isConfigured),
      productSalesCommissionRate: 0,
      serviceFeeType: appliedFeeType,
      serviceFeeValue: appliedFeeValue,
      feeCalculationBasis: cfg?.feeCalculationBasis || 'PER_ORDER',
      applyToHomeDelivery: Boolean(cfg?.applyToHomeDelivery),
      applyToSelfPickup: Boolean(cfg?.applyToSelfPickup),
      cancellationFee: Number(cfg?.cancellationFee || 0),
      returnFee: Number(cfg?.returnFee || 0),
      adminSharePercentage: adminSharePct,
      deliveryPricingMode: cfg?.deliveryPricingMode || 'FIXED',
      baseDeliveryFee: Number(cfg?.baseDeliveryFee ?? 29),
      perKmDeliveryFee: Number(cfg?.perKmDeliveryFee ?? 0),
      freeDeliveryThreshold: Number(cfg?.freeDeliveryThreshold ?? 500),
      deliveryPartnerPayoutMode: cfg?.deliveryPartnerPayoutMode || 'FIXED',
      baseDeliveryPartnerPayout: Number(cfg?.baseDeliveryPartnerPayout ?? 25),
      perKmDeliveryPartnerPayout: Number(cfg?.perKmDeliveryPartnerPayout ?? 0),
      effectiveFrom: cfg?.effectiveFrom || new Date()
    }
  };
}

export interface ServerOrderItemInput {
  productId: string;
  quantity: number;
}

export async function calculateAuthoritativeOrderPricing(
  items: ServerOrderItemInput[],
  fulfillmentMethod: 'DELIVERY' | 'SELF_PICKUP',
  distanceKm: number = 0
) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('At least one product item is required');
  }

  const normalizedInputs = items.map((item) => {
    const qty = Number(item.quantity);
    if (!item.productId || !mongoose.Types.ObjectId.isValid(String(item.productId))) {
      throw new Error('Invalid product ID in order items');
    }
    if (!Number.isInteger(qty) || qty < 1) {
      throw new Error('Each item quantity must be a positive integer');
    }
    return { productId: String(item.productId), quantity: qty };
  });

  const productIds = [...new Set(normalizedInputs.map((i) => i.productId))];
  const dbProducts = await Product.find({ _id: { $in: productIds } }).lean();
  const productMap = new Map(dbProducts.map((p: any) => [p._id.toString(), p]));

  let sellerId: string | null = null;
  let productSubtotal = 0;
  const resolvedProducts: Array<{
    productId: mongoose.Types.ObjectId;
    name: string;
    quantity: number;
    price: number;
    image?: string;
  }> = [];

  for (const input of normalizedInputs) {
    const dbProd: any = productMap.get(input.productId);
    if (!dbProd) {
      throw new Error(`Product ${input.productId} not found`);
    }
    if (dbProd.status === 'Out of Stock' || dbProd.stock < input.quantity) {
      throw new Error(`Insufficient stock for "${dbProd.productName}"`);
    }
    const prodSellerId = dbProd.sellerId?.toString();
    if (!prodSellerId) {
      throw new Error(`Product "${dbProd.productName}" is missing seller association`);
    }
    if (!sellerId) {
      sellerId = prodSellerId;
    } else if (sellerId !== prodSellerId) {
      throw new Error('All items in a single checkout order must belong to the same seller');
    }

    const unitPrice = roundCurrency(Number(dbProd.price));
    productSubtotal = roundCurrency(productSubtotal + unitPrice * input.quantity);
    resolvedProducts.push({
      productId: dbProd._id,
      name: dbProd.productName,
      quantity: input.quantity,
      price: unitPrice,
      image: Array.isArray(dbProd.images) ? dbProd.images[0] : undefined
    });
  }

  const feeConfig = await getFeeConfig();
  const breakdown = computeOrderFeeBreakdown({
    productSubtotal,
    fulfillmentMethod,
    feeConfig,
    distanceKm
  });

  return {
    sellerId: sellerId!,
    products: resolvedProducts,
    ...breakdown
  };
}

/**
 * Idempotently records SellerServiceFee, AdminRevenue allocation, and FinancialLedger entries
 * for a verified online payment or a reconciled COD order.
 */
export async function recordOrderFinancials(params: {
  orderId: mongoose.Types.ObjectId | string;
  paymentId?: mongoose.Types.ObjectId | string | null;
  paymentMode: 'ONLINE' | 'COD';
  collectionMode?:
  | 'DEDUCTED_FROM_ONLINE_SETTLEMENT'
  | 'DEDUCTED_FROM_COD_REMITTANCE'
  | 'PAYABLE_BY_SELLER_TO_CRAFFLE'
  | 'RECOVERED_FROM_FUTURE_SETTLEMENT';
  adminRevenueStatus?: 'PENDING_RECONCILIATION' | 'RECONCILED';
  session?: mongoose.ClientSession | null;
}) {
  const {
    orderId,
    paymentId = null,
    paymentMode,
    collectionMode = paymentMode === 'ONLINE' ? 'DEDUCTED_FROM_ONLINE_SETTLEMENT' : 'DEDUCTED_FROM_COD_REMITTANCE',
    adminRevenueStatus = paymentMode === 'ONLINE' ? 'RECONCILED' : 'PENDING_RECONCILIATION',
    session = null
  } = params;

  const existingFee = await SellerServiceFee.findOne({ orderId }).session(session);
  const existingAdminRev = await AdminRevenue.findOne({ orderId }).session(session);
  if (existingFee && existingAdminRev) {
    return { created: false, serviceFee: existingFee, adminRevenue: existingAdminRev };
  }

  const order: any = await Order.findById(orderId).session(session);
  if (!order) throw new Error('Order not found for financial recording');

  const productSubtotal = Number(order.productSubtotal || 0);
  const serviceFeeAmount = Number(order.sellerServiceFee || 0);
  const adminShareAmount = Number(order.adminRevenueShare || 0);
  const craffleRemainingRevenue = Number(order.craffleRemainingRevenue ?? roundCurrency(serviceFeeAmount - adminShareAmount));
  const sellerNetEarnings = Number(order.sellerEarnings ?? roundCurrency(productSubtotal - serviceFeeAmount));
  const snap = order.feeConfigSnapshot || {};
  const feeStatus =
    collectionMode === 'PAYABLE_BY_SELLER_TO_CRAFFLE'
      ? 'PAYABLE_BY_SELLER'
      : 'COLLECTED';

  let serviceFeeDoc: any = existingFee;
  if (!serviceFeeDoc) {
    try {
      const [createdFee] = await SellerServiceFee.create(
        [
          {
            orderId: order._id,
            paymentId: paymentId || undefined,
            sellerId: order.sellerId,
            customerId: order.customerId,
            fulfillmentMethod: order.fulfillmentMethod,
            paymentMode,
            productSubtotal,
            deliveryCharge: Number(order.deliveryCharge || 0),
            productCommissionRate: 0,
            productCommissionAmount: 0,
            feeType: snap.serviceFeeType || (serviceFeeAmount > 0 ? 'FIXED' : 'NONE'),
            feeValue: Number(snap.serviceFeeValue || serviceFeeAmount || 0),
            feeBasis: snap.feeCalculationBasis || 'PER_ORDER',
            serviceFeeAmount,
            deliveryDeduction: 0,
            refundAdjustment: 0,
            sellerNetEarnings,
            collectionMode,
            status: feeStatus,
            feeConfigSnapshot: snap,
            idempotencyKey: `svc_fee_${order._id.toString()}`
          }
        ],
        { session: session || undefined }
      );
      serviceFeeDoc = createdFee;
    } catch (err: any) {
      if (err?.code === 11000) {
        serviceFeeDoc = await SellerServiceFee.findOne({ orderId: order._id }).session(session);
      } else {
        throw err;
      }
    }
  }

  let adminRevDoc: any = existingAdminRev;
  if (!adminRevDoc) {
    try {
      const [createdRev] = await AdminRevenue.create(
        [
          {
            orderId: order._id,
            serviceFeeId: serviceFeeDoc?._id,
            sellerId: order.sellerId,
            totalServiceFee: serviceFeeAmount,
            adminSharePercentage: Number(snap.adminSharePercentage || 0),
            adminShareAmount,
            craffleRemainingRevenue,
            status: adminRevenueStatus,
            ...(adminRevenueStatus === 'RECONCILED' ? { reconciledAt: new Date() } : {}),
            idempotencyKey: `adm_rev_${order._id.toString()}`
          }
        ],
        { session: session || undefined }
      );
      adminRevDoc = createdRev;
    } catch (err: any) {
      if (err?.code === 11000) {
        adminRevDoc = await AdminRevenue.findOne({ orderId: order._id }).session(session);
      } else {
        throw err;
      }
    }
  }

  // Track unpaid seller fee balance for COD self-pickup orders
  if (!existingFee && collectionMode === 'PAYABLE_BY_SELLER_TO_CRAFFLE' && serviceFeeAmount > 0) {
    await Seller.findByIdAndUpdate(
      order.sellerId,
      { $inc: { serviceFeeBalanceDue: serviceFeeAmount } },
      { session }
    );
  }

  if (serviceFeeAmount > 0) {
    await recordLedgerEntry({
      entryId: `ledger_svcfee_${order._id.toString()}`,
      orderId: order._id,
      paymentId,
      sellerId: order.sellerId,
      eventType: 'SELLER_SERVICE_FEE_CHARGED',
      debitParty: `SELLER:${order.sellerId.toString()}`,
      creditParty: 'CRAFFLE_PLATFORM',
      amount: serviceFeeAmount,
      note: `Seller service fee recorded (${collectionMode}); 0% product sales commission`,
      session
    });
  }

  if (adminShareAmount > 0) {
    await recordLedgerEntry({
      entryId: `ledger_admrev_${order._id.toString()}`,
      orderId: order._id,
      paymentId,
      sellerId: order.sellerId,
      eventType: 'ADMIN_REVENUE_ALLOCATED',
      debitParty: 'CRAFFLE_PLATFORM',
      creditParty: 'ADMIN_REVENUE_LEDGER',
      amount: adminShareAmount,
      note: `Internal admin share (${Number(snap.adminSharePercentage || 0)}%) allocated from earned service fee ₹${serviceFeeAmount}`,
      session
    });
  }

  return { created: true, serviceFee: serviceFeeDoc, adminRevenue: adminRevDoc };
}

export async function reverseOrderFinancials(params: {
  orderId: mongoose.Types.ObjectId | string;
  refundId?: string;
  reason: string;
  isPartialRefund?: boolean;
  refundRatio?: number;
  applyCancellationOrReturnCharge?: number;
  actorId: string;
  actorRole: string;
  session?: mongoose.ClientSession | null;
}) {
  const {
    orderId,
    refundId,
    reason,
    isPartialRefund = false,
    refundRatio = 1,
    applyCancellationOrReturnCharge = 0,
    actorId,
    actorRole,
    session = null
  } = params;

  const serviceFee: any = await SellerServiceFee.findOne({ orderId }).session(session);
  const adminRev: any = await AdminRevenue.findOne({ orderId }).session(session);

  if (!serviceFee && !adminRev) {
    return { reversed: false, reason: 'No service fee or admin revenue records found for order' };
  }

  if (serviceFee && serviceFee.status === 'REVERSED' && !isPartialRefund) {
    return { reversed: false, alreadyReversed: true, serviceFee, adminRevenue: adminRev };
  }

  if (serviceFee) {
    if (isPartialRefund) {
      const feeAdjustment = roundCurrency(serviceFee.serviceFeeAmount * refundRatio);
      const netAdjustment = roundCurrency(serviceFee.sellerNetEarnings * refundRatio);
      const newServiceFee = roundCurrency(Math.max(0, serviceFee.serviceFeeAmount - feeAdjustment));
      const newNet = roundCurrency(Math.max(0, serviceFee.sellerNetEarnings - netAdjustment));

      await SellerServiceFee.findByIdAndUpdate(
        serviceFee._id,
        {
          $set: {
            serviceFeeAmount: newServiceFee,
            sellerNetEarnings: newNet,
            refundAdjustment: roundCurrency((serviceFee.refundAdjustment || 0) + netAdjustment),
            status: newNet === 0 ? 'REVERSED' : 'ADJUSTED',
            ...(refundId ? { refundId } : {}),
            reversalReason: reason
          }
        },
        { session }
      );
    } else {
      // If seller had unpaid COD self-pickup fee due, release that due balance on full reversal (unless cancellation fee applies)
      if (serviceFee.status === 'PAYABLE_BY_SELLER' && serviceFee.serviceFeeAmount > 0) {
        await Seller.findByIdAndUpdate(
          serviceFee.sellerId,
          { $inc: { serviceFeeBalanceDue: -serviceFee.serviceFeeAmount } },
          { session }
        );
      }

      await SellerServiceFee.findByIdAndUpdate(
        serviceFee._id,
        {
          $set: {
            status: 'REVERSED',
            reversedAt: new Date(),
            reversalReason: reason,
            cancellationOrReturnCharge: roundCurrency(applyCancellationOrReturnCharge),
            refundAdjustment: serviceFee.sellerNetEarnings,
            ...(refundId ? { refundId } : {})
          }
        },
        { session }
      );
    }

    await recordLedgerEntry({
      entryId: `ledger_feerev_${orderId.toString()}_${refundId || Date.now()}`,
      orderId,
      sellerId: serviceFee.sellerId,
      eventType: 'SERVICE_FEE_REVERSED',
      debitParty: 'CRAFFLE_PLATFORM',
      creditParty: `SELLER:${serviceFee.sellerId.toString()}`,
      amount: isPartialRefund ? roundCurrency(serviceFee.serviceFeeAmount * refundRatio) : serviceFee.serviceFeeAmount,
      referenceId: refundId || '',
      actorId,
      actorRole,
      note: reason,
      session
    });
  }

  if (adminRev && adminRev.status !== 'REVERSED') {
    if (isPartialRefund) {
      const nextTotalFee = roundCurrency(Math.max(0, adminRev.totalServiceFee * (1 - refundRatio)));
      const nextAdminShare = roundCurrency((nextTotalFee * adminRev.adminSharePercentage) / 100);
      await AdminRevenue.findByIdAndUpdate(
        adminRev._id,
        {
          $set: {
            totalServiceFee: nextTotalFee,
            adminShareAmount: nextAdminShare,
            craffleRemainingRevenue: roundCurrency(nextTotalFee - nextAdminShare),
            ...(nextTotalFee === 0 ? { status: 'REVERSED', reversedAt: new Date(), reversalReason: reason } : {})
          }
        },
        { session }
      );
    } else {
      await AdminRevenue.findByIdAndUpdate(
        adminRev._id,
        {
          $set: {
            status: 'REVERSED',
            reversedAt: new Date(),
            reversalReason: reason
          }
        },
        { session }
      );
    }

    await recordLedgerEntry({
      entryId: `ledger_admrev_rev_${orderId.toString()}_${refundId || Date.now()}`,
      orderId,
      sellerId: adminRev.sellerId,
      eventType: 'ADMIN_REVENUE_REVERSED',
      debitParty: 'ADMIN_REVENUE_LEDGER',
      creditParty: 'CRAFFLE_PLATFORM',
      amount: isPartialRefund ? roundCurrency(adminRev.adminShareAmount * refundRatio) : adminRev.adminShareAmount,
      referenceId: refundId || '',
      actorId,
      actorRole,
      note: reason,
      session
    });
  }

  return { reversed: true };
}
