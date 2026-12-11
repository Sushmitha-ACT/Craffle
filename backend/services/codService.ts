import mongoose from 'mongoose';
import { CodCollection, CodRemittance } from '../models/CodRecord.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Seller } from '../models/Seller.js';
import { SellerServiceFee } from '../models/SellerServiceFee.js';
import { AdminRevenue } from '../models/AdminRevenue.js';
import { DeliveryPartner } from '../models/DeliveryPartner.js';
import { Notification } from '../models/Notification.js';
import { recordOrderFinancials, roundCurrency } from './commissionService.js';
import { createEligibleDeliveryPartnerPayout, createEligiblePayoutOnFulfillment } from './payoutService.js';
import { recordLedgerEntry } from './ledgerService.js';
import { runWithOptionalTransaction } from './transactionHelper.js';

export async function initializeCodCollection(params: {
  order: any;
  session?: mongoose.ClientSession | null;
}) {
  const { order, session = null } = params;
  const existing = await CodCollection.findOne({ orderId: order._id }).session(session);
  if (existing) return existing;

  const [created] = await CodCollection.create(
    [
      {
        orderId: order._id,
        customerId: order.customerId,
        sellerId: order.sellerId,
        fulfillmentMethod: order.fulfillmentMethod,
        expectedAmount: Number(order.totalAmount || 0),
        collectedAmount: 0,
        collectionStatus: 'Pending Collection',
        sellerFeeSettlementStatus: order.fulfillmentMethod === 'SELF_PICKUP' ? 'Pending' : 'Waived'
      }
    ],
    { session: session || undefined }
  );
  return created;
}

/**
 * COD Home Delivery Step 1: Delivery partner marks cash collected from customer upon delivery.
 * Does NOT initiate seller settlement until cash is remitted and reconciled by admin!
 */
export async function recordCodDeliveryCollection(params: {
  orderId: string;
  deliveryPartnerId: string;
  collectedAmount: number;
  collectionProof: string;
  actorId: string;
  actorRole: string;
}) {
  const { orderId, deliveryPartnerId, collectedAmount, collectionProof, actorId, actorRole } = params;

  return runWithOptionalTransaction(async (session) => {
    const order: any = await Order.findById(orderId).session(session);
    if (!order) throw new Error('Order not found');
    if (order.paymentMethod !== 'COD' || order.fulfillmentMethod !== 'DELIVERY') {
      throw new Error('This operation is only valid for COD Home Delivery orders');
    }
    if (order.orderStatus === 'Cancelled') {
      throw new Error('Cannot collect COD for a cancelled order');
    }
    if (order.deliveryPartnerId?.toString() !== deliveryPartnerId) {
      throw new Error('Order is not assigned to this delivery partner');
    }

    const codDoc: any = await CodCollection.findOne({ orderId: order._id }).session(session);
    if (!codDoc) throw new Error('COD collection record not found');
    if (['Reconciled', 'Remitted', 'Reconciliation Pending'].includes(codDoc.collectionStatus)) {
      return { alreadyCollected: true, codCollection: codDoc, order };
    }

    const collected = roundCurrency(Number(collectedAmount));
    if (collected <= 0) throw new Error('Collected COD amount must be greater than zero');

    const updatedCod = await CodCollection.findByIdAndUpdate(
      codDoc._id,
      {
        $set: {
          deliveryPartnerId: new mongoose.Types.ObjectId(deliveryPartnerId),
          collectedAmount: collected,
          collectionStatus: 'Pending Remittance',
          collectedAt: new Date(),
          collectionProof: collectionProof || `Cash collected by partner at ${new Date().toISOString()}`
        }
      },
      { new: true, session }
    );

    const updatedOrder = await Order.findByIdAndUpdate(
      order._id,
      {
        $set: {
          orderStatus: 'Delivered',
          deliveredAt: new Date(),
          codStatus: 'Pending Remittance',
          settlementStatus: 'Not Eligible'
        }
      },
      { new: true, session }
    );

    await recordLedgerEntry({
      entryId: `ledger_cod_col_${order._id.toString()}`,
      orderId: order._id,
      deliveryPartnerId,
      sellerId: order.sellerId,
      eventType: 'COD_COLLECTED',
      debitParty: `CUSTOMER:${order.customerId.toString()}`,
      creditParty: `DELIVERY_PARTNER_CASH:${deliveryPartnerId}`,
      amount: collected,
      actorId,
      actorRole,
      note: collectionProof || 'COD cash collected at delivery; awaiting remittance to Craffle'
    , session });

    return { alreadyCollected: false, codCollection: updatedCod, order: updatedOrder };
  });
}

/**
 * COD Home Delivery Step 2: Delivery partner submits remitted cash reference for one or more collected orders.
 */
export async function submitCodRemittance(params: {
  deliveryPartnerId: string;
  orderIds: string[];
  remittedAmount: number;
  remittanceReference: string;
  proofNote?: string;
  actorId: string;
  actorRole: string;
}) {
  const { deliveryPartnerId, orderIds, remittedAmount, remittanceReference, proofNote, actorId, actorRole } = params;
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    throw new Error('At least one collected COD order ID is required');
  }
  if (!remittanceReference || !remittanceReference.trim()) {
    throw new Error('A remittance bank/deposit reference is required');
  }

  const numericRemitted = roundCurrency(Number(remittedAmount));
  if (numericRemitted <= 0) throw new Error('Remitted amount must be greater than zero');

  return runWithOptionalTransaction(async (session) => {
    const objectIds = orderIds.map((id) => new mongoose.Types.ObjectId(id));
    const codRecords: any[] = await CodCollection.find({
      orderId: { $in: objectIds },
      deliveryPartnerId: new mongoose.Types.ObjectId(deliveryPartnerId),
      collectionStatus: { $in: ['Collected', 'Pending Remittance'] }
    }).session(session);

    if (codRecords.length !== orderIds.length) {
      throw new Error('One or more orders are not eligible for COD remittance by this delivery partner');
    }

    const expectedTotalAmount = roundCurrency(
      codRecords.reduce((sum, r) => sum + Number(r.expectedAmount || 0), 0)
    );
    const mismatchAmount = roundCurrency(numericRemitted - expectedTotalAmount);

    const [remittance] = await CodRemittance.create(
      [
        {
          deliveryPartnerId: new mongoose.Types.ObjectId(deliveryPartnerId),
          orderIds: objectIds,
          expectedTotalAmount,
          remittedAmount: numericRemitted,
          remittanceReference: remittanceReference.trim(),
          proofNote: proofNote || '',
          status: 'Reconciliation Pending',
          mismatchAmount,
          mismatchReason: mismatchAmount !== 0
            ? `Remitted ₹${numericRemitted} differs from expected ₹${expectedTotalAmount} by ₹${mismatchAmount}`
            : ''
        }
      ],
      { session: session || undefined }
    );

    await CodCollection.updateMany(
      { _id: { $in: codRecords.map((r) => r._id) } },
      {
        $set: {
          collectionStatus: 'Reconciliation Pending',
          remittanceId: remittance._id
        }
      },
      { session }
    );

    await Order.updateMany(
      { _id: { $in: objectIds } },
      { $set: { codStatus: 'Reconciliation Pending' } },
      { session }
    );

    await recordLedgerEntry({
      entryId: `ledger_cod_remit_${remittance._id.toString()}`,
      deliveryPartnerId,
      eventType: 'COD_REMITTED',
      debitParty: `DELIVERY_PARTNER_CASH:${deliveryPartnerId}`,
      creditParty: 'CRAFFLE_COD_CLEARING',
      amount: numericRemitted,
      referenceId: remittanceReference.trim(),
      actorId,
      actorRole,
      note: `COD remittance submitted for ${orderIds.length} order(s) (Expected ₹${expectedTotalAmount})`,
      session
    });

    return remittance;
  });
}

/**
 * COD Home Delivery Step 3: Admin reconciles COD remittance.
 * - Rejects or flags mismatch if remittedAmount !== expectedTotalAmount (no payouts unlocked!)
 * - When verified & matched, marks orders Reconciled, records service fee & admin revenue,
 *   and unlocks Seller Payout + Delivery Partner Payout.
 */
export async function reconcileCodRemittance(params: {
  remittanceId: string;
  approved: boolean;
  note?: string;
  actorId: string;
  actorRole: string;
}) {
  const { remittanceId, approved, note, actorId, actorRole } = params;

  const outcome = await runWithOptionalTransaction(async (session) => {
    const remittance: any = await CodRemittance.findById(remittanceId).session(session);
    if (!remittance) throw new Error('COD remittance record not found');
    if (remittance.status === 'Reconciled') {
      return { alreadyReconciled: true, remittance };
    }

    const hasMismatch = roundCurrency(remittance.remittedAmount - remittance.expectedTotalAmount) !== 0;

    if (!approved || hasMismatch) {
      const failReason = hasMismatch
        ? `Reconciliation mismatch: expected ₹${remittance.expectedTotalAmount}, remitted ₹${remittance.remittedAmount}`
        : (note || 'Remittance rejected by admin');

      const updatedRemit = await CodRemittance.findByIdAndUpdate(
        remittance._id,
        {
          $set: {
            status: hasMismatch ? 'Mismatch' : 'Failed',
            mismatchReason: failReason,
            verifiedBy: actorId,
            verifiedAt: new Date()
          }
        },
        { new: true, session }
      );

      await CodCollection.updateMany(
        { remittanceId: remittance._id },
        {
          $set: {
            collectionStatus: 'Failed',
            reconciliationMismatchAmount: roundCurrency(remittance.remittedAmount - remittance.expectedTotalAmount),
            reconciliationNote: failReason,
            reconciledBy: actorId,
            reconciledAt: new Date()
          }
        },
        { session }
      );

      await Order.updateMany(
        { _id: { $in: remittance.orderIds } },
        { $set: { codStatus: 'Failed' } },
        { session }
      );

      await recordLedgerEntry({
        entryId: `ledger_cod_mismatch_${remittance._id.toString()}_${Date.now()}`,
        deliveryPartnerId: remittance.deliveryPartnerId,
        eventType: 'COD_MISMATCH',
        debitParty: 'CRAFFLE_COD_CLEARING',
        creditParty: `DELIVERY_PARTNER:${remittance.deliveryPartnerId.toString()}`,
        amount: roundCurrency(remittance.expectedTotalAmount - remittance.remittedAmount),
        referenceId: remittance.remittanceReference,
        actorId,
        actorRole,
        note: failReason,
        session
      });

      return { reconciled: false, mismatch: hasMismatch, reason: failReason, remittance: updatedRemit };
    }

    const updatedRemit = await CodRemittance.findByIdAndUpdate(
      remittance._id,
      {
        $set: {
          status: 'Reconciled',
          mismatchAmount: 0,
          mismatchReason: '',
          verifiedBy: actorId,
          verifiedAt: new Date()
        }
      },
      { new: true, session }
    );

    await CodCollection.updateMany(
      { remittanceId: remittance._id },
      {
        $set: {
          collectionStatus: 'Reconciled',
          reconciliationMismatchAmount: 0,
          reconciliationNote: note || 'Verified and matched',
          reconciledBy: actorId,
          reconciledAt: new Date()
        }
      },
      { session }
    );

    for (const oid of remittance.orderIds) {
      const order: any = await Order.findByIdAndUpdate(
        oid,
        {
          $set: {
            codStatus: 'Reconciled',
            paymentStatus: 'Completed'
          }
        },
        { new: true, session }
      );
      if (!order) continue;

      const payment: any = await Payment.findOneAndUpdate(
        { orderId: oid },
        {
          $set: {
            paymentStatus: 'Completed',
            transactionId: remittance.remittanceReference,
            verifiedAt: new Date()
          }
        },
        { new: true, session }
      );

      await recordOrderFinancials({
        orderId: order._id,
        paymentId: payment?._id || null,
        paymentMode: 'COD',
        collectionMode: 'DEDUCTED_FROM_COD_REMITTANCE',
        adminRevenueStatus: 'RECONCILED',
        session
      });

      await recordLedgerEntry({
        entryId: `ledger_cod_rec_${order._id.toString()}`,
        orderId: order._id,
        paymentId: payment?._id,
        deliveryPartnerId: remittance.deliveryPartnerId,
        sellerId: order.sellerId,
        eventType: 'COD_RECONCILED',
        debitParty: 'CRAFFLE_COD_CLEARING',
        creditParty: 'CRAFFLE_ESCROW',
        amount: order.totalAmount,
        referenceId: remittance.remittanceReference,
        actorId,
        actorRole,
        note: 'COD remittance reconciled; seller & delivery partner payouts unlocked',
        session
      });
    }

    return { reconciled: true, remittance: updatedRemit };
  });

  if (outcome.reconciled && outcome.remittance?.orderIds) {
    for (const oid of outcome.remittance.orderIds) {
      await createEligiblePayoutOnFulfillment({
        orderId: oid,
        actorId,
        actorRole
      });
    }
  }

  return outcome;
}

/**
 * COD Self-Pickup: Customer pays seller directly.
 * No delivery fee, no delivery partner assignment, no delivery partner payout.
 * Records applicable seller service fee as PAYABLE_BY_SELLER_TO_CRAFFLE.
 */
export async function confirmCodSelfPickupCollection(params: {
  orderId: string;
  sellerId: string;
  collectedAmount?: number;
  proof?: string;
  actorId: string;
  actorRole: string;
}) {
  const { orderId, sellerId, collectedAmount, proof, actorId, actorRole } = params;

  return runWithOptionalTransaction(async (session) => {
    const order: any = await Order.findById(orderId).session(session);
    if (!order) throw new Error('Order not found');
    if (order.paymentMethod !== 'COD' || order.fulfillmentMethod !== 'SELF_PICKUP') {
      throw new Error('This endpoint is only for COD Self-Pickup orders');
    }
    if (order.sellerId?.toString() !== sellerId) {
      throw new Error('Forbidden: order does not belong to this seller');
    }
    if (order.orderStatus === 'Cancelled') {
      throw new Error('Cannot complete a cancelled order');
    }

    const finalCollected = roundCurrency(Number(collectedAmount ?? order.totalAmount));
    if (finalCollected < order.totalAmount) {
      throw new Error(`Collected amount (₹${finalCollected}) is less than expected total (₹${order.totalAmount})`);
    }

    const updatedOrder = await Order.findByIdAndUpdate(
      order._id,
      {
        $set: {
          orderStatus: 'Picked Up',
          deliveredAt: new Date(),
          paymentStatus: 'Completed',
          codStatus: 'Collected',
          settlementStatus: 'Paid' // Seller already collected cash directly from customer
        }
      },
      { new: true, session }
    );

    const payment = await Payment.findOneAndUpdate(
      { orderId: order._id },
      { $set: { paymentStatus: 'Completed', verifiedAt: new Date() } },
      { new: true, session }
    );

    await CodCollection.findOneAndUpdate(
      { orderId: order._id },
      {
        $set: {
          collectedAmount: finalCollected,
          collectionStatus: 'Collected',
          collectedAt: new Date(),
          sellerCashConfirmedAt: new Date(),
          collectionProof: proof || 'Cash collected directly by seller on self-pickup',
          sellerFeeSettlementStatus: Number(order.sellerServiceFee || 0) > 0 ? 'Pending' : 'Waived'
        }
      },
      { upsert: true, session }
    );

    const finRes = await recordOrderFinancials({
      orderId: order._id,
      paymentId: payment?._id || null,
      paymentMode: 'COD',
      collectionMode: 'PAYABLE_BY_SELLER_TO_CRAFFLE',
      adminRevenueStatus: 'PENDING_RECONCILIATION',
      session
    });

    await recordLedgerEntry({
      entryId: `ledger_cod_selfpickup_${order._id.toString()}`,
      orderId: order._id,
      paymentId: payment?._id,
      sellerId: order.sellerId,
      eventType: 'COD_COLLECTED',
      debitParty: `CUSTOMER:${order.customerId.toString()}`,
      creditParty: `SELLER_DIRECT_CASH:${order.sellerId.toString()}`,
      amount: finalCollected,
      actorId,
      actorRole,
      note: 'COD Self-Pickup paid directly to seller; service fee payable to Craffle',
      session
    });

    return { order: updatedOrder, serviceFee: finRes.serviceFee };
  });
}

/**
 * Reconciles a COD Self-Pickup seller service fee once paid/received by Craffle.
 */
export async function reconcileCodSelfPickupFee(params: {
  orderId: string;
  reference: string;
  actorId: string;
  actorRole: string;
}) {
  const { orderId, reference, actorId, actorRole } = params;
  if (!reference || !reference.trim()) throw new Error('Payment / reconciliation reference is required');

  return runWithOptionalTransaction(async (session) => {
    const fee: any = await SellerServiceFee.findOne({ orderId }).session(session);
    if (!fee) throw new Error('Seller service fee record not found');
    if (fee.status === 'COLLECTED') return { alreadyReconciled: true, serviceFee: fee };
    if (fee.status !== 'PAYABLE_BY_SELLER') {
      throw new Error(`Service fee is in status ${fee.status}, not PAYABLE_BY_SELLER`);
    }

    const updatedFee = await SellerServiceFee.findByIdAndUpdate(
      fee._id,
      { $set: { status: 'COLLECTED' } },
      { new: true, session }
    );

    if (fee.serviceFeeAmount > 0) {
      await Seller.findByIdAndUpdate(
        fee.sellerId,
        { $inc: { serviceFeeBalanceDue: -fee.serviceFeeAmount } },
        { session }
      );
    }

    await CodCollection.findOneAndUpdate(
      { orderId },
      {
        $set: {
          collectionStatus: 'Reconciled',
          sellerFeeSettlementStatus: 'Reconciled',
          reconciledBy: actorId,
          reconciledAt: new Date(),
          reconciliationNote: `Seller service fee received (Ref: ${reference.trim()})`
        }
      },
      { session }
    );

    await Order.findByIdAndUpdate(orderId, { $set: { codStatus: 'Reconciled' } }, { session });

    await AdminRevenue.findOneAndUpdate(
      { orderId },
      { $set: { status: 'RECONCILED', reconciledAt: new Date() } },
      { session }
    );

    await recordLedgerEntry({
      entryId: `ledger_cod_sp_rec_${orderId}`,
      orderId,
      sellerId: fee.sellerId,
      eventType: 'COD_SELF_PICKUP_FEE_RECONCILED',
      debitParty: `SELLER:${fee.sellerId.toString()}`,
      creditParty: 'CRAFFLE_PLATFORM',
      amount: fee.serviceFeeAmount,
      referenceId: reference.trim(),
      actorId,
      actorRole,
      note: `COD self-pickup service fee reconciled (Ref: ${reference.trim()})`,
      session
    });

    return { reconciled: true, serviceFee: updatedFee };
  });
}

export async function assignDeliveryPartnerToOrder(params: {
  orderId: string;
  deliveryPartnerId: string;
  actorId: string;
  actorRole: string;
}) {
  const { orderId, deliveryPartnerId } = params;
  const [order, partner]: any[] = await Promise.all([
    Order.findById(orderId),
    DeliveryPartner.findById(deliveryPartnerId).lean()
  ]);

  if (!order) throw new Error('Order not found');
  if (order.fulfillmentMethod !== 'DELIVERY') {
    throw new Error('Cannot assign a delivery partner to a Self-Pickup order');
  }
  if (order.orderStatus === 'Cancelled' || order.refundStatus !== 'NONE') {
    throw new Error('Cannot assign delivery partner to a cancelled or refunded order');
  }
  if (!partner || partner.verificationStatus !== 'APPROVED' || !partner.isActive) {
    throw new Error('Delivery partner is not verified or active');
  }

  const updated = await Order.findByIdAndUpdate(
    order._id,
    {
      $set: {
        deliveryPartnerId: partner._id,
        deliveryAssignedAt: new Date(),
        orderStatus: order.orderStatus === 'Confirmed' || order.orderStatus === 'Pending' || order.orderStatus === 'Preparing' || order.orderStatus === 'Ready for Pickup'
          ? 'Delivery Partner Assigned'
          : order.orderStatus
      }
    },
    { new: true }
  );

  await CodCollection.findOneAndUpdate(
    { orderId: order._id },
    { $set: { deliveryPartnerId: partner._id } }
  );

  if (partner.userId) {
    await Notification.create({
      userId: partner.userId,
      title: '🛵 New Delivery Assignment',
      message: `You have been assigned order #${order._id.toString().slice(-6)}${order.paymentMethod === 'COD' ? ` (Collect COD ₹${order.totalAmount})` : ' (Prepaid Online)'}.`
    });
  }

  return updated;
}
