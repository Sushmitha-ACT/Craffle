import mongoose from 'mongoose';
import { Payout } from '../models/Payout.js';
import { DeliveryPartnerPayout } from '../models/DeliveryPartnerPayout.js';
import { DeliveryPartner } from '../models/DeliveryPartner.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { SellerServiceFee } from '../models/SellerServiceFee.js';
import { AdminRevenue } from '../models/AdminRevenue.js';
import { CommissionAudit } from '../models/Commission.js';
import { Seller } from '../models/Seller.js';
import { Notification } from '../models/Notification.js';
import { Settings } from '../models/Settings.js';
import { User } from '../models/User.js';
import { sendEmail } from './emailService.js';
import {
  createRouteTransferFromPayment,
  getRazorpayClient,
  isRazorpayRouteEnabled,
  releaseRouteTransferHold,
  reverseRouteTransfer
} from './razorpayService.js';
import { recordOrderFinancials, roundCurrency } from './commissionService.js';
import { recordLedgerEntry } from './ledgerService.js';
import { runWithOptionalTransaction } from './transactionHelper.js';

async function notifySellerPayoutPaid(sellerId: any, payout: any, orderId: string) {
  try {
    const seller: any = await Seller.findById(sellerId).lean();
    if (!seller?.userId) return;

    const shortOrderId = orderId.toString().slice(-6);
    const title = '💸 Seller Settlement Paid!';
    const message = `₹${payout.amount} for order #${shortOrderId} has been settled (Ref: ${payout.razorpayTransferId || payout.utr || payout._id.toString().slice(-8)}).`;

    await Notification.create({
      userId: seller.userId,
      title,
      message
    });

    const settings = await Settings.findOne({ userId: seller.userId }).lean();
    if (settings?.emailAlerts) {
      const user: any = await User.findById(seller.userId).lean();
      if (user?.email) {
        await sendEmail(
          user.email,
          `Craffle Settlement Paid — ₹${payout.amount}`,
          `<p>Hi ${seller.businessName || user.name},</p>
           <p>Your settlement of <b>₹${payout.amount}</b> for order <b>#${shortOrderId}</b> has been confirmed as <b>Paid</b>.</p>
           <p>Product Sales Commission: <b>0%</b> (₹0)</p>
           <p>Seller Service Fee: ₹${payout.serviceFeeDeducted || 0}</p>
           <p>Reference ID: ${payout.razorpayTransferId || payout.utr || payout._id.toString()}</p>`
        );
      }
    }
  } catch (err) {
    console.warn('[Seller Payout Notification Warning]:', err);
  }
}

async function notifyDeliveryPartnerPayoutPaid(deliveryPartnerId: any, payout: any, orderId: string) {
  try {
    const partner: any = await DeliveryPartner.findById(deliveryPartnerId).lean();
    if (!partner?.userId) return;

    await Notification.create({
      userId: partner.userId,
      title: '🛵 Delivery Payout Settled!',
      message: `₹${payout.amount} for completed delivery #${orderId.toString().slice(-6)} has been settled (Ref: ${payout.razorpayTransferId || payout.utr || payout._id.toString().slice(-8)}).`
    });
  } catch (err) {
    console.warn('[Delivery Payout Notification Warning]:', err);
  }
}

/**
 * Creates an eligible Seller Payout record upon order fulfillment (Delivered / Picked Up)
 * ONLY after verifying payment (and COD remittance reconciliation if COD Home Delivery),
 * order non-cancellation, zero refund holds, and seller payout eligibility.
 */
export async function createEligiblePayoutOnFulfillment(params: {
  orderId: mongoose.Types.ObjectId | string;
  actorId: string;
  actorRole: string;
}) {
  const { orderId, actorId, actorRole } = params;

  const prepResult = await runWithOptionalTransaction(async (session) => {
    const order: any = await Order.findById(orderId).session(session);
    if (!order) return { eligible: false, reason: 'Order not found' };

    if (order.orderStatus !== 'Delivered' && order.orderStatus !== 'Picked Up') {
      return { eligible: false, reason: 'Order is not yet fulfilled' };
    }

    if (
      order.returnStatus === 'RETURNED' ||
      (order.refundStatus && order.refundStatus !== 'NONE')
    ) {
      return { eligible: false, reason: 'Order has an active return or refund hold' };
    }

    if (order.paymentMethod === 'COD' && order.fulfillmentMethod === 'SELF_PICKUP') {
      return { eligible: false, reason: 'COD self-pickup collected directly by seller; no platform payout needed' };
    }

    if (order.paymentMethod === 'COD' && order.fulfillmentMethod === 'DELIVERY') {
      if (order.codStatus !== 'Reconciled') {
        return { eligible: false, reason: `COD remittance not yet reconciled (current status: ${order.codStatus})` };
      }
    }

    if (order.paymentStatus !== 'Completed') {
      return { eligible: false, reason: 'Customer payment is not verified/completed' };
    }

    const payment: any = await Payment.findOne({ orderId: order._id, paymentStatus: 'Completed' }).session(session);
    if (!payment) {
      return { eligible: false, reason: 'No completed payment record found for order' };
    }

    const finRes = await recordOrderFinancials({
      orderId: order._id,
      paymentId: payment._id,
      paymentMode: order.paymentMethod === 'COD' ? 'COD' : 'ONLINE',
      session
    });

    if (finRes.serviceFee?.status === 'REVERSED') {
      return { eligible: false, reason: 'Order financials have been reversed; seller payout blocked' };
    }

    const existingPayout = await Payout.findOne({ orderId: order._id }).session(session);
    if (existingPayout) {
      return { eligible: true, created: false, payout: existingPayout };
    }

    const seller: any = await Seller.findById(order.sellerId).session(session);
    if (!seller) return { eligible: false, reason: 'Seller account not found' };

    const isSellerEligible =
      seller.adminApprovalStatus === 'APPROVED' &&
      seller.settlementEligible !== false;

    const baseNetAmount = roundCurrency(Number(finRes.serviceFee?.sellerNetEarnings ?? order.sellerEarnings ?? 0));
    if (baseNetAmount <= 0) {
      return { eligible: false, reason: 'Seller net settlement amount is zero' };
    }

    // Recover any unpaid COD self-pickup service fees owed by seller to Craffle
    let recoveredCodFees = 0;
    const dueBalance = roundCurrency(Number(seller.serviceFeeBalanceDue || 0));
    if (dueBalance > 0) {
      recoveredCodFees = roundCurrency(Math.min(baseNetAmount, dueBalance));
      if (recoveredCodFees > 0) {
        await Seller.findByIdAndUpdate(
          seller._id,
          { $inc: { serviceFeeBalanceDue: -recoveredCodFees } },
          { session }
        );

        // Reconcile oldest PAYABLE_BY_SELLER service fees up to recovered amount
        const payableFees: any[] = await SellerServiceFee.find({
          sellerId: seller._id,
          status: 'PAYABLE_BY_SELLER'
        }).sort({ createdAt: 1 }).session(session);

        let remainingToCover = recoveredCodFees;
        for (const pf of payableFees) {
          if (remainingToCover <= 0) break;
          if (pf.serviceFeeAmount <= remainingToCover + 0.01) {
            await SellerServiceFee.findByIdAndUpdate(
              pf._id,
              { $set: { status: 'COLLECTED', collectionMode: 'RECOVERED_FROM_FUTURE_SETTLEMENT' } },
              { session }
            );
            await AdminRevenue.findOneAndUpdate(
              { orderId: pf.orderId },
              { $set: { status: 'RECONCILED', reconciledAt: new Date() } },
              { session }
            );
            remainingToCover = roundCurrency(remainingToCover - pf.serviceFeeAmount);
          }
        }
      }
    }

    const finalPayoutAmount = roundCurrency(Math.max(0, baseNetAmount - recoveredCodFees));
    const orderTransferId = payment.providerPayload?.routeTransferId;
    const routeReady = isSellerEligible && Boolean(seller.razorpayAccountId) && isRazorpayRouteEnabled();

    const reasonMsg = !isSellerEligible
      ? (seller.payoutHoldReason || 'Seller account is not eligible for payout')
      : routeReady
        ? 'Order fulfilled and verified; eligible for Razorpay Route settlement'
        : 'Order fulfilled and verified; awaiting Razorpay Route activation / seller linked account or admin settlement';

    try {
      const [created] = await Payout.create(
        [
          {
            orderId: order._id,
            serviceFeeId: finRes.serviceFee?._id,
            paymentId: payment._id,
            sellerId: order.sellerId,
            productSubtotal: Number(finRes.serviceFee?.productSubtotal ?? order.productSubtotal ?? 0),
            commissionRate: 0,
            commissionAmount: 0,
            serviceFeeDeducted: Number(finRes.serviceFee?.serviceFeeAmount ?? order.sellerServiceFee ?? 0),
            codSelfPickupFeeRecovered: recoveredCodFees,
            refundAdjustment: 0,
            amount: finalPayoutAmount,
            currency: 'INR',
            status: 'Pending',
            provider: routeReady ? 'razorpay_route' : 'manual_bank',
            razorpayOrderId: order.razorpayOrderId || payment.razorpayOrderId,
            razorpayPaymentId: payment.razorpayPaymentId || order.paymentId,
            razorpayTransferId: orderTransferId || undefined,
            razorpayAccountId: seller.razorpayAccountId || '',
            idempotencyKey: `payout_${order._id.toString()}`,
            eligibleAt: new Date(),
            failureReason: routeReady ? undefined : reasonMsg,
            auditTrail: [
              {
                action: 'SELLER_SETTLEMENT_ELIGIBLE',
                fromStatus: 'NONE',
                toStatus: 'Pending',
                actorId,
                actorRole,
                note: reasonMsg,
                timestamp: new Date()
              }
            ]
          }
        ],
        { session: session || undefined }
      );

      await Order.findByIdAndUpdate(
        order._id,
        { $set: { settlementStatus: 'Settlement Pending' } },
        { session }
      );

      await recordLedgerEntry({
        entryId: `ledger_seller_elig_${order._id.toString()}`,
        orderId: order._id,
        paymentId: payment._id,
        sellerId: order.sellerId,
        eventType: 'SELLER_SETTLEMENT_ELIGIBLE',
        debitParty: 'CRAFFLE_ESCROW',
        creditParty: `SELLER_PAYABLE:${order.sellerId.toString()}`,
        amount: finalPayoutAmount,
        actorId,
        actorRole,
        note: reasonMsg,
        session
      });

      return { eligible: true, created: true, payout: created, isSellerEligible };
    } catch (err: any) {
      if (err?.code === 11000) {
        const concurrent = await Payout.findOne({ orderId: order._id }).session(session);
        if (concurrent) return { eligible: true, created: false, payout: concurrent, isSellerEligible };
      }
      throw err;
    }
  });

  if (!prepResult.eligible || !prepResult.payout) {
    return prepResult;
  }

  // Also ensure Delivery Partner Payout is created for completed home deliveries
  await createEligibleDeliveryPartnerPayout({ orderId, actorId, actorRole }).catch((err) => {
    console.warn('[Delivery Partner Payout Warning]:', err?.message || err);
  });

  const payoutDoc: any = prepResult.payout;
  if (
    prepResult.isSellerEligible &&
    payoutDoc.status === 'Pending' &&
    payoutDoc.razorpayAccountId &&
    isRazorpayRouteEnabled()
  ) {
    try {
      const processed = await processPayoutViaRazorpayRoute(payoutDoc._id.toString(), {
        actorId: 'system',
        actorRole: 'SYSTEM'
      });
      return { ...prepResult, payout: processed.payout };
    } catch (err: any) {
      const latest = await Payout.findById(payoutDoc._id);
      return { ...prepResult, payout: latest || payoutDoc, routeError: err.message };
    }
  }

  return prepResult;
}

/**
 * Creates a separate Delivery Partner Payout ONLY when a Home Delivery order is Delivered
 * (and reconciled if COD). Never creates a payout for Self-Pickup or mere assignment.
 */
export async function createEligibleDeliveryPartnerPayout(params: {
  orderId: mongoose.Types.ObjectId | string;
  actorId: string;
  actorRole: string;
}) {
  const { orderId, actorId, actorRole } = params;

  const res = await runWithOptionalTransaction(async (session) => {
    const order: any = await Order.findById(orderId).session(session);
    if (!order) return { eligible: false, reason: 'Order not found' };

    if (order.fulfillmentMethod !== 'DELIVERY') {
      return { eligible: false, reason: 'Self-pickup does not incur delivery partner payouts' };
    }
    if (order.orderStatus !== 'Delivered') {
      return { eligible: false, reason: 'Order is not yet delivered' };
    }
    if (!order.deliveryPartnerId) {
      return { eligible: false, reason: 'No delivery partner assigned to this order' };
    }
    if (order.refundStatus !== 'NONE' || order.returnStatus === 'RETURNED') {
      return { eligible: false, reason: 'Order returned or refunded' };
    }
    if (order.paymentMethod === 'COD' && order.codStatus !== 'Reconciled') {
      return { eligible: false, reason: 'COD remittance must be reconciled before delivery payout' };
    }
    if (order.paymentMethod !== 'COD' && order.paymentStatus !== 'Completed') {
      return { eligible: false, reason: 'Online payment is not verified' };
    }

    const existing = await DeliveryPartnerPayout.findOne({ orderId: order._id }).session(session);
    if (existing) return { eligible: true, created: false, payout: existing };

    const partner: any = await DeliveryPartner.findById(order.deliveryPartnerId).session(session);
    if (!partner || partner.verificationStatus !== 'APPROVED') {
      return { eligible: false, reason: 'Delivery partner is not verified/approved for payout' };
    }

    const payableAmount = roundCurrency(Number(order.deliveryPartnerPayout || 0));
    if (payableAmount <= 0) {
      return { eligible: false, reason: 'Configured delivery partner payout amount is zero' };
    }

    const snap = order.feeConfigSnapshot || {};
    const payoutMode = snap.deliveryPartnerPayoutMode === 'DISTANCE_BASED' ? 'DISTANCE_BASED' : 'FIXED';
    const routeReady = Boolean(partner.razorpayAccountId) && isRazorpayRouteEnabled();

    try {
      const [created] = await DeliveryPartnerPayout.create(
        [
          {
            orderId: order._id,
            deliveryPartnerId: partner._id,
            distanceKm: Number(order.distanceKm || 0),
            payoutMode,
            amount: payableAmount,
            currency: 'INR',
            status: 'Pending',
            provider: routeReady ? 'razorpay_route' : 'manual_bank',
            razorpayAccountId: partner.razorpayAccountId || '',
            idempotencyKey: `dp_payout_${order._id.toString()}`,
            eligibleAt: new Date(),
            failureReason: routeReady ? undefined : 'Pending admin bank settlement / Route not activated',
            auditTrail: [
              {
                action: 'DELIVERY_PAYOUT_ELIGIBLE',
                fromStatus: 'NONE',
                toStatus: 'Pending',
                actorId,
                actorRole,
                note: 'Home delivery completed & payment verified',
                timestamp: new Date()
              }
            ]
          }
        ],
        { session: session || undefined }
      );

      await recordLedgerEntry({
        entryId: `ledger_dp_elig_${order._id.toString()}`,
        orderId: order._id,
        deliveryPartnerId: partner._id,
        eventType: 'DELIVERY_PARTNER_PAYOUT_ELIGIBLE',
        debitParty: 'CRAFFLE_DELIVERY_POOL',
        creditParty: `DELIVERY_PARTNER:${partner._id.toString()}`,
        amount: payableAmount,
        actorId,
        actorRole,
        note: `Delivery partner payout eligible (${payoutMode})`,
        session
      });

      return { eligible: true, created: true, payout: created };
    } catch (err: any) {
      if (err?.code === 11000) {
        const concurrent = await DeliveryPartnerPayout.findOne({ orderId: order._id }).session(session);
        if (concurrent) return { eligible: true, created: false, payout: concurrent };
      }
      throw err;
    }
  });

  return res;
}

/**
 * Initiates & verifies a real Razorpay Route transfer.
 * Never marks status as 'Paid' merely on request creation—verifies provider transfer status.
 */
export async function processPayoutViaRazorpayRoute(
  payoutId: string,
  actor: { actorId: string; actorRole: string; actorEmail?: string }
) {
  const existing: any = await Payout.findById(payoutId);
  if (!existing) throw new Error('Payout record not found');
  if (existing.status === 'Paid') return { alreadyPaid: true, payout: existing };

  const [order, serviceFee, seller]: any[] = await Promise.all([
    Order.findById(existing.orderId).lean(),
    SellerServiceFee.findOne({ orderId: existing.orderId }).lean(),
    Seller.findById(existing.sellerId).lean()
  ]);

  if (!order || ['Cancelled', 'Returned', 'Delivery Failed'].includes(order.orderStatus) || order.refundStatus !== 'NONE') {
    throw new Error('Cannot settle payout: order is cancelled, returned, or refunded');
  }
  if (order.paymentStatus !== 'Completed') {
    throw new Error('Cannot settle payout: order payment is not completed');
  }
  if (order.paymentMethod === 'COD' && order.fulfillmentMethod === 'DELIVERY' && order.codStatus !== 'Reconciled') {
    throw new Error('Cannot settle COD payout before cash remittance is reconciled');
  }
  if (!serviceFee || serviceFee.status === 'REVERSED') {
    throw new Error('Cannot settle payout: service fee record missing or reversed');
  }
  if (!seller || seller.adminApprovalStatus !== 'APPROVED' || seller.settlementEligible === false) {
    throw new Error(seller?.payoutHoldReason || 'Seller account is not eligible for payout');
  }

  const targetAccountId = seller.razorpayAccountId || existing.razorpayAccountId;
  if (!targetAccountId || !/^acc_[A-Za-z0-9]{14}$/.test(targetAccountId)) {
    throw new Error('Seller does not have a valid 18-character Razorpay Route linked account ID (acc_...)');
  }
  if (!isRazorpayRouteEnabled()) {
    throw new Error('Razorpay Route is not activated/enabled on this merchant account (RAZORPAY_ROUTE_ENABLED=false)');
  }
  if (!existing.razorpayPaymentId) {
    throw new Error('Missing Razorpay payment ID for Route transfer');
  }

  const locked: any = await Payout.findOneAndUpdate(
    { _id: existing._id, status: { $in: ['Pending', 'Failed'] } },
    {
      $set: {
        status: 'Processing',
        razorpayAccountId: targetAccountId,
        processedAt: new Date()
      },
      $push: {
        auditTrail: {
          action: 'SELLER_SETTLEMENT_PROCESSING',
          fromStatus: existing.status,
          toStatus: 'Processing',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          note: `Initiating Razorpay Route transfer to ${targetAccountId}`,
          timestamp: new Date()
        }
      }
    },
    { new: true }
  );

  if (!locked) {
    const latest = await Payout.findById(payoutId);
    return { alreadyProcessingOrPaid: true, payout: latest };
  }

  await Order.findByIdAndUpdate(order._id, { $set: { settlementStatus: 'Processing' } });

  try {
    let transferResponse: any;
    let transferId = locked.razorpayTransferId;

    if (transferId) {
      transferResponse = await releaseRouteTransferHold(transferId);
    } else {
      const amountInPaise = Math.round(Number(locked.amount) * 100);
      const res: any = await createRouteTransferFromPayment({
        razorpayPaymentId: locked.razorpayPaymentId,
        razorpayAccountId: targetAccountId,
        amountInPaise,
        notes: {
          orderId: locked.orderId.toString(),
          payoutId: locked._id.toString(),
          sellerId: locked.sellerId.toString()
        }
      });
      const transferItem = Array.isArray(res?.items) ? res.items[0] : res;
      transferId = transferItem?.id;
      transferResponse = transferItem || res;
    }

    // Verify transfer status directly from Razorpay API when transferId is present
    const client = getRazorpayClient();
    if (client && transferId) {
      try {
        transferResponse = await client.transfers.fetch(transferId);
      } catch { }
    }

    const rzpStatus = String(transferResponse?.status || '').toLowerCase();
    const isFailed = rzpStatus === 'failed' || rzpStatus === 'reversed';
    const isConfirmedPaid =
      rzpStatus === 'processed' ||
      rzpStatus === 'settled' ||
      Boolean(transferResponse?.recipient_settlement_id);

    if (isFailed) {
      throw new Error(transferResponse?.error?.description || `Razorpay transfer status: ${rzpStatus}`);
    }

    // Only mark Paid once provider confirms processed/settled; otherwise keep Processing awaiting webhook/verification
    const nextStatus = isConfirmedPaid ? 'Paid' : 'Processing';

    const updatedPayout: any = await Payout.findByIdAndUpdate(
      locked._id,
      {
        $set: {
          status: nextStatus,
          provider: 'razorpay_route',
          razorpayTransferId: transferId,
          settlementId: transferResponse?.recipient_settlement_id || undefined,
          ...(isConfirmedPaid ? { paidAt: new Date() } : {}),
          failureReason: '',
          providerResponse: transferResponse
        },
        $push: {
          auditTrail: {
            action: isConfirmedPaid ? 'SELLER_SETTLEMENT_PAID' : 'SELLER_TRANSFER_REQUESTED_AWAITING_CONFIRMATION',
            fromStatus: 'Processing',
            toStatus: nextStatus,
            actorId: actor.actorId,
            actorRole: actor.actorRole,
            note: `Razorpay transfer ${transferId || ''} status: ${rzpStatus || 'pending'}`,
            timestamp: new Date()
          }
        }
      },
      { new: true }
    );

    await Order.findByIdAndUpdate(order._id, {
      $set: { settlementStatus: isConfirmedPaid ? 'Paid' : 'Processing' }
    });

    await recordLedgerEntry({
      entryId: `ledger_seller_${nextStatus.toLowerCase()}_${locked._id.toString()}`,
      orderId: locked.orderId,
      sellerId: locked.sellerId,
      eventType: isConfirmedPaid ? 'SELLER_SETTLEMENT_PAID' : 'SELLER_SETTLEMENT_PROCESSING',
      debitParty: 'CRAFFLE_ESCROW',
      creditParty: `SELLER_BANK:${targetAccountId}`,
      amount: locked.amount,
      referenceId: transferId || '',
      actorId: actor.actorId,
      actorRole: actor.actorRole,
      note: `Razorpay Route transfer ${transferId} (${rzpStatus})`
    });

    if (isConfirmedPaid) {
      await notifySellerPayoutPaid(updatedPayout.sellerId, updatedPayout, updatedPayout.orderId.toString());
    }

    return { payout: updatedPayout };
  } catch (err: any) {
    const errMsg = err?.error?.description || err?.message || 'Razorpay Route transfer failed';
    const failedPayout: any = await Payout.findByIdAndUpdate(
      locked._id,
      {
        $set: {
          status: 'Failed',
          failureReason: errMsg,
          providerResponse: err?.error || { message: errMsg }
        },
        $push: {
          auditTrail: {
            action: 'SELLER_SETTLEMENT_FAILED',
            fromStatus: 'Processing',
            toStatus: 'Failed',
            actorId: actor.actorId,
            actorRole: actor.actorRole,
            note: errMsg,
            timestamp: new Date()
          }
        }
      },
      { new: true }
    );

    await Order.findByIdAndUpdate(order._id, { $set: { settlementStatus: 'Failed' } });

    await CommissionAudit.create({
      entityType: 'PAYOUT',
      entityId: failedPayout._id.toString(),
      action: 'SELLER_SETTLEMENT_FAILED',
      previousValue: { status: 'Processing' },
      newValue: { status: 'Failed', failureReason: errMsg },
      actorId: actor.actorId,
      actorRole: actor.actorRole,
      actorEmail: actor.actorEmail,
      reason: errMsg
    });

    await recordLedgerEntry({
      entryId: `ledger_seller_fail_${failedPayout._id.toString()}_${Date.now()}`,
      orderId: failedPayout.orderId,
      sellerId: failedPayout.sellerId,
      eventType: 'SELLER_SETTLEMENT_FAILED',
      debitParty: 'CRAFFLE_ESCROW',
      creditParty: `SELLER_PAYABLE:${failedPayout.sellerId.toString()}`,
      amount: failedPayout.amount,
      actorId: actor.actorId,
      actorRole: actor.actorRole,
      note: errMsg
    });

    throw new Error(errMsg);
  }
}

export async function markPayoutManuallyPaid(params: {
  payoutId: string;
  utr: string;
  note?: string;
  actorId: string;
  actorRole: string;
  actorEmail?: string;
}) {
  const { payoutId, utr, note, actorId, actorRole, actorEmail } = params;
  if (!utr || !utr.trim()) throw new Error('A valid bank UTR / settlement reference is required');

  const existing: any = await Payout.findById(payoutId);
  if (!existing) throw new Error('Payout record not found');
  if (existing.status === 'Paid') throw new Error('Payout is already marked Paid');

  const [order, serviceFee, seller]: any[] = await Promise.all([
    Order.findById(existing.orderId).lean(),
    SellerServiceFee.findOne({ orderId: existing.orderId }).lean(),
    Seller.findById(existing.sellerId).lean()
  ]);

  if (!order || ['Cancelled', 'Returned', 'Delivery Failed'].includes(order.orderStatus) || order.refundStatus !== 'NONE') {
    throw new Error('Cannot settle payout: order is cancelled, returned, or refunded');
  }
  if (order.paymentStatus !== 'Completed') {
    throw new Error('Cannot settle payout: order payment is not completed');
  }
  if (!serviceFee || serviceFee.status === 'REVERSED') {
    throw new Error('Cannot settle payout: service fee record missing or reversed');
  }
  if (!seller || seller.settlementEligible === false) {
    throw new Error(seller?.payoutHoldReason || 'Seller account is not eligible for payout');
  }

  const paidPayout: any = await Payout.findOneAndUpdate(
    { _id: existing._id, status: { $in: ['Pending', 'Failed'] } },
    {
      $set: {
        status: 'Paid',
        provider: 'manual_bank',
        utr: utr.trim(),
        paidAt: new Date(),
        processedAt: existing.processedAt || new Date(),
        failureReason: ''
      },
      $push: {
        auditTrail: {
          action: 'SELLER_SETTLEMENT_MANUAL_PAID',
          fromStatus: existing.status,
          toStatus: 'Paid',
          actorId,
          actorRole,
          note: note || `Admin settled via verified bank transfer (UTR: ${utr.trim()})`,
          timestamp: new Date()
        }
      }
    },
    { new: true }
  );

  if (!paidPayout) throw new Error('Payout could not be updated (may already be processing or paid)');

  await Order.findByIdAndUpdate(order._id, { $set: { settlementStatus: 'Paid' } });

  await CommissionAudit.create({
    entityType: 'PAYOUT',
    entityId: paidPayout._id.toString(),
    action: 'SELLER_SETTLEMENT_MANUAL_PAID',
    previousValue: { status: existing.status },
    newValue: { status: 'Paid', utr: utr.trim(), amount: paidPayout.amount },
    actorId,
    actorRole,
    actorEmail,
    reason: note || `Bank settlement UTR: ${utr.trim()}`
  });

  await recordLedgerEntry({
    entryId: `ledger_seller_manual_${paidPayout._id.toString()}`,
    orderId: paidPayout.orderId,
    sellerId: paidPayout.sellerId,
    eventType: 'SELLER_SETTLEMENT_PAID',
    debitParty: 'CRAFFLE_BUSINESS_BANK',
    creditParty: `SELLER_BANK:${paidPayout.sellerId.toString()}`,
    amount: paidPayout.amount,
    referenceId: utr.trim(),
    actorId,
    actorRole,
    note: note || `Manual UTR settlement: ${utr.trim()}`
  });

  await notifySellerPayoutPaid(paidPayout.sellerId, paidPayout, paidPayout.orderId.toString());
  return paidPayout;
}

export async function markDeliveryPayoutPaid(params: {
  deliveryPayoutId: string;
  utr: string;
  note?: string;
  actorId: string;
  actorRole: string;
}) {
  const { deliveryPayoutId, utr, note, actorId, actorRole } = params;
  if (!utr || !utr.trim()) throw new Error('A valid bank UTR reference is required');

  const existing: any = await DeliveryPartnerPayout.findById(deliveryPayoutId);
  if (!existing) throw new Error('Delivery partner payout record not found');
  if (existing.status === 'Paid') throw new Error('Delivery partner payout is already Paid');
  if (existing.status === 'Reversed') throw new Error('Cannot pay a reversed delivery payout');

  const paid: any = await DeliveryPartnerPayout.findOneAndUpdate(
    { _id: existing._id, status: { $in: ['Pending', 'Failed'] } },
    {
      $set: {
        status: 'Paid',
        provider: 'manual_bank',
        utr: utr.trim(),
        paidAt: new Date(),
        processedAt: existing.processedAt || new Date(),
        failureReason: ''
      },
      $push: {
        auditTrail: {
          action: 'DELIVERY_PAYOUT_PAID',
          fromStatus: existing.status,
          toStatus: 'Paid',
          actorId,
          actorRole,
          note: note || `Delivery payout settled (UTR: ${utr.trim()})`,
          timestamp: new Date()
        }
      }
    },
    { new: true }
  );

  if (!paid) throw new Error('Delivery payout could not be settled');

  await recordLedgerEntry({
    entryId: `ledger_dp_paid_${paid._id.toString()}`,
    orderId: paid.orderId,
    deliveryPartnerId: paid.deliveryPartnerId,
    eventType: 'DELIVERY_PARTNER_PAYOUT_PAID',
    debitParty: 'CRAFFLE_DELIVERY_POOL',
    creditParty: `DELIVERY_PARTNER_BANK:${paid.deliveryPartnerId.toString()}`,
    amount: paid.amount,
    referenceId: utr.trim(),
    actorId,
    actorRole,
    note: note || `Delivery partner payout settled: ${utr.trim()}`
  });

  await notifyDeliveryPartnerPayoutPaid(paid.deliveryPartnerId, paid, paid.orderId.toString());
  return paid;
}

export async function handlePayoutOnCancelOrRefund(params: {
  orderId: mongoose.Types.ObjectId | string;
  reason: string;
  isPartialRefund?: boolean;
  refundRatio?: number;
  actorId: string;
  actorRole: string;
  session?: mongoose.ClientSession | null;
}) {
  const { orderId, reason, isPartialRefund = false, refundRatio = 1, actorId, actorRole, session = null } = params;
  const payout: any = await Payout.findOne({ orderId }).session(session);
  const dpPayout: any = await DeliveryPartnerPayout.findOne({ orderId }).session(session);

  if (dpPayout && dpPayout.status !== 'Paid' && !isPartialRefund) {
    await DeliveryPartnerPayout.findByIdAndUpdate(
      dpPayout._id,
      {
        $set: {
          status: 'Reversed',
          reversedAt: new Date(),
          reversalReason: reason
        },
        $push: {
          auditTrail: {
            action: 'DELIVERY_PAYOUT_REVERSED',
            fromStatus: dpPayout.status,
            toStatus: 'Reversed',
            actorId,
            actorRole,
            note: reason,
            timestamp: new Date()
          }
        }
      },
      { session }
    );
  }

  if (!payout) {
    return { handled: false, reason: 'No seller payout record existed for this order' };
  }

  if (payout.status === 'Paid' && payout.razorpayTransferId && isRazorpayRouteEnabled() && !isPartialRefund) {
    try {
      const reversal = await reverseRouteTransfer(payout.razorpayTransferId);
      await Payout.findByIdAndUpdate(
        payout._id,
        {
          $set: {
            status: 'Reversed',
            reversedAt: new Date(),
            reversalReason: reason,
            providerResponse: reversal
          },
          $push: {
            auditTrail: {
              action: 'ROUTE_TRANSFER_REVERSED',
              fromStatus: 'Paid',
              toStatus: 'Reversed',
              actorId,
              actorRole,
              note: `Route transfer reversed: ${reason}`,
              timestamp: new Date()
            }
          }
        },
        { session }
      );
      await Order.findByIdAndUpdate(orderId, { $set: { settlementStatus: 'Reversed' } }, { session });
      return { handled: true, reversedTransfer: true };
    } catch (err: any) {
      await Payout.findByIdAndUpdate(
        payout._id,
        {
          $push: {
            auditTrail: {
              action: 'ROUTE_TRANSFER_REVERSAL_FAILED',
              fromStatus: 'Paid',
              toStatus: 'Paid',
              actorId,
              actorRole,
              note: err?.message || 'Transfer reversal failed',
              timestamp: new Date()
            }
          }
        },
        { session }
      );
      return { handled: true, reversedTransfer: false, error: err?.message };
    }
  }

  if (isPartialRefund && (payout.status === 'Pending' || payout.status === 'Failed')) {
    const deduction = roundCurrency(payout.amount * refundRatio);
    const nextAmount = roundCurrency(Math.max(0, payout.amount - deduction));
    await Payout.findByIdAndUpdate(
      payout._id,
      {
        $set: {
          amount: nextAmount,
          refundAdjustment: roundCurrency((payout.refundAdjustment || 0) + deduction)
        },
        $push: {
          auditTrail: {
            action: 'SELLER_SETTLEMENT_PARTIAL_ADJUSTMENT',
            fromStatus: payout.status,
            toStatus: payout.status,
            actorId,
            actorRole,
            note: `Adjusted by -₹${deduction}: ${reason}`,
            timestamp: new Date()
          }
        }
      },
      { session }
    );
    return { handled: true, adjusted: true, nextAmount };
  }

  if (payout.status === 'Pending' || payout.status === 'Failed') {
    await Payout.findByIdAndUpdate(
      payout._id,
      {
        $set: {
          status: 'Reversed',
          reversedAt: new Date(),
          reversalReason: reason,
          failureReason: `Reversed: ${reason}`
        },
        $push: {
          auditTrail: {
            action: 'SELLER_SETTLEMENT_REVERSED',
            fromStatus: payout.status,
            toStatus: 'Reversed',
            actorId,
            actorRole,
            note: reason,
            timestamp: new Date()
          }
        }
      },
      { session }
    );
    await Order.findByIdAndUpdate(orderId, { $set: { settlementStatus: 'Reversed' } }, { session });
    return { handled: true, reversed: true };
  }

  return { handled: false, reason: `Payout in status ${payout.status}` };
}
