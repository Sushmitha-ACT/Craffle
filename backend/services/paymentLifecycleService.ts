import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Seller } from '../models/Seller.js';
import { Notification } from '../models/Notification.js';
import { CodCollection } from '../models/CodRecord.js';
import {
  recordOrderFinancials,
  reverseOrderFinancials,
  roundCurrency
} from './commissionService.js';
import {
  createRazorpayRefund,
  fetchRazorpayPayment,
  isRazorpayConfigured,
  isRazorpayRouteEnabled
} from './razorpayService.js';
import { handlePayoutOnCancelOrRefund } from './payoutService.js';
import { recordLedgerEntry } from './ledgerService.js';
import { runWithOptionalTransaction } from './transactionHelper.js';

export async function finalizeVerifiedPayment(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string;
  source: 'checkout_verify' | 'webhook';
  providerPaymentData?: any;
  webhookEventId?: string;
}) {
  const {
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    source,
    providerPaymentData,
    webhookEventId
  } = params;

  let fetchedPayment = providerPaymentData;
  if (!fetchedPayment && isRazorpayConfigured()) {
    try {
      fetchedPayment = await fetchRazorpayPayment(razorpayPaymentId);
    } catch (err: any) {
      console.warn('[Razorpay Fetch Payment Warning]:', err?.message || err);
    }
  }

  if (fetchedPayment && fetchedPayment.status && !['captured', 'authorized'].includes(fetchedPayment.status)) {
    throw new Error(`Payment ${razorpayPaymentId} has non-captured provider status: ${fetchedPayment.status}`);
  }

  return runWithOptionalTransaction(async (session) => {
    const order: any = await Order.findOne({ razorpayOrderId }).session(session);
    if (!order) {
      throw new Error(`Order not found for razorpayOrderId ${razorpayOrderId}`);
    }

    if (fetchedPayment?.amount !== undefined) {
      const expectedPaise = Math.round(Number(order.totalAmount) * 100);
      if (Number(fetchedPayment.amount) !== expectedPaise) {
        throw new Error(
          `Payment amount mismatch: expected ${expectedPaise} paise, got ${fetchedPayment.amount} paise`
        );
      }
    }

    let payment: any = await Payment.findOne({ orderId: order._id }).session(session);
    const wasAlreadyCompleted = payment?.paymentStatus === 'Completed' && order.paymentStatus === 'Completed';

    const routeTransferId =
      fetchedPayment?.transfers?.[0]?.id ||
      payment?.providerPayload?.routeTransferId;

    const mergedPayload = {
      ...(payment?.providerPayload || {}),
      ...(fetchedPayment ? { razorpayPayment: fetchedPayment } : {}),
      ...(routeTransferId ? { routeTransferId } : {}),
      lastVerifiedSource: source
    };

    if (!payment) {
      const [createdPayment] = await Payment.create(
        [
          {
            orderId: order._id,
            customerId: order.customerId,
            sellerId: order.sellerId,
            provider: 'razorpay',
            paymentMethod: fetchedPayment?.method || order.paymentMethod || 'razorpay',
            productSubtotal: order.productSubtotal,
            deliveryCharge: order.deliveryCharge,
            taxAmount: order.taxAmount || 0,
            amount: order.totalAmount,
            currency: 'INR',
            paymentStatus: 'Completed',
            transactionId: razorpayPaymentId,
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature: razorpaySignature || undefined,
            webhookEventsProcessed: webhookEventId ? [webhookEventId] : [],
            providerPayload: mergedPayload,
            verifiedAt: new Date()
          }
        ],
        { session: session || undefined }
      );
      payment = createdPayment;
    } else {
      const updateSet: any = {
        paymentStatus: 'Completed',
        transactionId: razorpayPaymentId,
        razorpayPaymentId,
        razorpayOrderId,
        paymentMethod: fetchedPayment?.method || payment.paymentMethod,
        providerPayload: mergedPayload,
        verifiedAt: payment.verifiedAt || new Date()
      };
      if (razorpaySignature) updateSet.razorpaySignature = razorpaySignature;

      const updateOps: any = { $set: updateSet };
      if (webhookEventId) {
        updateOps.$addToSet = { webhookEventsProcessed: webhookEventId };
      }
      payment = await Payment.findByIdAndUpdate(payment._id, updateOps, { new: true, session });
    }

    const nextOrderStatus =
      order.orderStatus === 'Pending' && order.fulfillmentMethod !== 'SELF_PICKUP'
        ? 'Confirmed'
        : order.orderStatus;

    const updatedOrder: any = await Order.findByIdAndUpdate(
      order._id,
      {
        $set: {
          paymentId: razorpayPaymentId,
          paymentStatus: 'Completed',
          paymentMethod: fetchedPayment?.method || order.paymentMethod || 'RAZORPAY',
          orderStatus: nextOrderStatus
        }
      },
      { new: true, session }
    );

    await recordLedgerEntry({
      entryId: `ledger_pay_${order._id.toString()}`,
      orderId: order._id,
      paymentId: payment._id,
      sellerId: order.sellerId,
      eventType: 'CUSTOMER_PAYMENT_CAPTURED',
      debitParty: `CUSTOMER:${order.customerId.toString()}`,
      creditParty: 'RAZORPAY_ESCROW',
      amount: order.totalAmount,
      referenceId: razorpayPaymentId,
      note: `Verified online payment via ${source}`,
      session
    });

    const financials = await recordOrderFinancials({
      orderId: order._id,
      paymentId: payment._id,
      paymentMode: 'ONLINE',
      collectionMode: 'DEDUCTED_FROM_ONLINE_SETTLEMENT',
      adminRevenueStatus: 'RECONCILED',
      session
    });

    if (!wasAlreadyCompleted) {
      const shortId = order._id.toString().slice(-6);
      const seller: any = await Seller.findById(order.sellerId).session(session).lean();
      if (seller?.userId) {
        const isPickup = order.fulfillmentMethod === 'SELF_PICKUP';
        await Notification.create(
          [
            {
              userId: seller.userId,
              title: isPickup ? '📦 New Paid Self Pickup Request' : '🛍️ New Paid Delivery Order',
              message: `Order #${shortId} (₹${order.totalAmount}) payment verified via Razorpay.`
            }
          ],
          { session: session || undefined }
        );
      }

      await Notification.create(
        [
          {
            userId: order.customerId,
            title: order.fulfillmentMethod === 'SELF_PICKUP' ? '📍 Paid Pickup Request Sent!' : '✅ Order Paid & Confirmed!',
            message: `Payment of ₹${order.totalAmount} for order #${shortId} has been verified.`
          }
        ],
        { session: session || undefined }
      );
    }

    return {
      alreadyCompleted: wasAlreadyCompleted,
      order: updatedOrder,
      payment,
      serviceFee: financials.serviceFee,
      adminRevenue: financials.adminRevenue
    };
  });
}

export async function handleFailedPayment(params: {
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  code?: string;
  reason?: string;
  providerPayload?: any;
  webhookEventId?: string;
}) {
  const { razorpayOrderId, razorpayPaymentId, code, reason, providerPayload, webhookEventId } = params;
  if (!razorpayOrderId && !razorpayPaymentId) {
    return { updated: false, reason: 'Missing order or payment identifier' };
  }

  return runWithOptionalTransaction(async (session) => {
    const orderQuery: any = razorpayOrderId ? { razorpayOrderId } : { paymentId: razorpayPaymentId };
    const order: any = await Order.findOne(orderQuery).session(session);
    if (!order) return { updated: false, reason: 'Order not found' };

    if (['Completed', 'Refunded', 'Partially Refunded'].includes(order.paymentStatus)) {
      return { updated: false, reason: `Order already in ${order.paymentStatus} payment state` };
    }

    await Order.findByIdAndUpdate(
      order._id,
      {
        $set: {
          paymentStatus: 'Failed',
          orderStatus: 'Cancelled',
          settlementStatus: 'Reversed',
          cancelledAt: new Date(),
          cancelReason: reason || 'Payment failed at provider'
        }
      },
      { session }
    );

    const paymentQuery: any = razorpayOrderId ? { razorpayOrderId } : { orderId: order._id };
    const updateOps: any = {
      $set: {
        paymentStatus: 'Failed',
        failureCode: code || 'PAYMENT_FAILED',
        failureReason: reason || 'Payment failed',
        ...(razorpayPaymentId ? { razorpayPaymentId } : {}),
        ...(providerPayload ? { providerPayload } : {})
      }
    };
    if (webhookEventId) {
      updateOps.$addToSet = { webhookEventsProcessed: webhookEventId };
    }

    await Payment.findOneAndUpdate(paymentQuery, updateOps, { session });

    await recordLedgerEntry({
      entryId: `ledger_payfail_${order._id.toString()}`,
      orderId: order._id,
      sellerId: order.sellerId,
      eventType: 'CUSTOMER_PAYMENT_FAILED',
      debitParty: `CUSTOMER:${order.customerId.toString()}`,
      creditParty: 'RAZORPAY_ESCROW',
      amount: 0,
      referenceId: razorpayPaymentId || razorpayOrderId || '',
      note: reason || 'Payment failed',
      session
    });

    await handlePayoutOnCancelOrRefund({
      orderId: order._id,
      reason: reason || 'Payment failed',
      actorId: 'system',
      actorRole: 'SYSTEM',
      session
    });

    return { updated: true, orderId: order._id.toString() };
  });
}

export async function processOrderCancellationAndRefund(params: {
  orderId: string;
  reason: string;
  outcomeType?: 'CANCELLED' | 'RETURNED' | 'DELIVERY_FAILED' | 'COD_REFUSED';
  requestedRefundAmount?: number;
  actorId: string;
  actorRole: string;
  actorEmail?: string;
  externalRefundId?: string;
  externalRefundAmount?: number;
  skipProviderRefundCall?: boolean;
}) {
  const {
    orderId,
    reason,
    outcomeType = 'CANCELLED',
    requestedRefundAmount,
    actorId,
    actorRole,
    externalRefundId,
    externalRefundAmount,
    skipProviderRefundCall
  } = params;

  const orderSnapshot: any = await Order.findById(orderId).lean();
  if (!orderSnapshot) throw new Error('Order not found');

  if (orderSnapshot.refundStatus === 'REFUNDED') {
    return { alreadyRefunded: true, order: orderSnapshot };
  }

  const paymentSnapshot: any = await Payment.findOne({ orderId: orderSnapshot._id }).lean();

  const alreadyRefundedSoFar = Number(orderSnapshot.refundAmount || 0);
  const maxRemainingRefundable = roundCurrency(Math.max(0, Number(orderSnapshot.totalAmount) - alreadyRefundedSoFar));

  let targetRefundAmount =
    externalRefundAmount !== undefined
      ? roundCurrency(externalRefundAmount)
      : requestedRefundAmount !== undefined
        ? roundCurrency(requestedRefundAmount)
        : maxRemainingRefundable;

  if (targetRefundAmount < 0 || targetRefundAmount > maxRemainingRefundable + 0.01) {
    throw new Error(`Refund amount ₹${targetRefundAmount} exceeds remaining refundable amount ₹${maxRemainingRefundable}`);
  }

  const isPartialRefund =
    targetRefundAmount > 0 &&
    roundCurrency(alreadyRefundedSoFar + targetRefundAmount) < roundCurrency(Number(orderSnapshot.totalAmount));

  let refundId = externalRefundId || '';
  let refundAmount = targetRefundAmount;
  let providerRefundResponse: any = null;

  const hasCapturedOnlinePayment =
    ['Completed', 'Partially Refunded'].includes(orderSnapshot.paymentStatus) &&
    orderSnapshot.paymentMethod !== 'COD' &&
    Boolean(paymentSnapshot?.razorpayPaymentId || orderSnapshot.paymentId);

  if (hasCapturedOnlinePayment && targetRefundAmount > 0 && !skipProviderRefundCall && !refundId && isRazorpayConfigured()) {
    const rzpPaymentId = paymentSnapshot?.razorpayPaymentId || orderSnapshot.paymentId;
    const refundRes: any = await createRazorpayRefund({
      razorpayPaymentId: rzpPaymentId,
      amountInPaise: Math.round(targetRefundAmount * 100),
      notes: {
        orderId: orderSnapshot._id.toString(),
        reason,
        outcomeType
      },
      reverseAll: !isPartialRefund && isRazorpayRouteEnabled()
    });
    refundId = refundRes.id;
    refundAmount = roundCurrency((refundRes.amount || Math.round(targetRefundAmount * 100)) / 100);
    providerRefundResponse = refundRes;
  }

  return runWithOptionalTransaction(async (session) => {
    const order: any = await Order.findById(orderId).session(session);
    if (!order) throw new Error('Order not found');
    if (order.refundStatus === 'REFUNDED') {
      return { alreadyRefunded: true, order };
    }

    const isRefund = (hasCapturedOnlinePayment && refundAmount > 0) || Boolean(refundId);
    const cumulativeRefunded = roundCurrency(Number(order.refundAmount || 0) + (isRefund ? refundAmount : 0));
    const fullRefundCompleted = isRefund && cumulativeRefunded >= roundCurrency(Number(order.totalAmount));

    const nextOrderStatus =
      outcomeType === 'RETURNED'
        ? 'Returned'
        : outcomeType === 'DELIVERY_FAILED' || outcomeType === 'COD_REFUSED'
          ? 'Delivery Failed'
          : isPartialRefund
            ? order.orderStatus
            : 'Cancelled';

    const nextCodStatus =
      order.paymentMethod === 'COD'
        ? (outcomeType === 'COD_REFUSED' ? 'Failed' : 'Reversed')
        : order.codStatus;

    const updatedOrder = await Order.findByIdAndUpdate(
      order._id,
      {
        $set: {
          orderStatus: nextOrderStatus,
          ...(nextOrderStatus === 'Cancelled' ? { cancelledAt: order.cancelledAt || new Date(), cancelReason: reason } : {}),
          ...(outcomeType === 'RETURNED' ? { returnStatus: 'RETURNED', returnedAt: new Date() } : {}),
          ...(order.paymentMethod === 'COD' ? { codStatus: nextCodStatus } : {}),
          ...(isRefund
            ? {
                paymentStatus: fullRefundCompleted ? 'Refunded' : 'Partially Refunded',
                refundStatus: fullRefundCompleted ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
                refundId: refundId || order.refundId,
                refundAmount: cumulativeRefunded,
                refundedAt: new Date()
              }
            : {})
        }
      },
      { new: true, session }
    );

    if (order.paymentMethod === 'COD') {
      await CodCollection.findOneAndUpdate(
        { orderId: order._id },
        {
          $set: {
            collectionStatus: outcomeType === 'COD_REFUSED' ? 'Failed' : 'Reversed',
            failureReason: reason
          }
        },
        { session }
      );
    }

    if (paymentSnapshot && isRefund) {
      const updateOps: any = {
        $set: {
          paymentStatus: fullRefundCompleted ? 'Refunded' : 'Partially Refunded',
          refundStatus: fullRefundCompleted ? 'FULL' : 'PARTIAL',
          refundId: refundId || undefined,
          refundAmount: cumulativeRefunded,
          refundedAt: new Date(),
          ...(providerRefundResponse
            ? { providerPayload: { ...(paymentSnapshot.providerPayload || {}), refund: providerRefundResponse } }
            : {})
        }
      };
      if (refundId) {
        updateOps.$push = {
          partialRefunds: { refundId, amount: refundAmount, reason, createdAt: new Date() }
        };
      }
      await Payment.findByIdAndUpdate(paymentSnapshot._id, updateOps, { session });
    }

    const snap = order.feeConfigSnapshot || {};
    const applyCharge =
      outcomeType === 'RETURNED'
        ? Number(snap.returnFee || 0)
        : outcomeType === 'CANCELLED'
          ? Number(snap.cancellationFee || 0)
          : 0;

    const refundRatio = order.totalAmount > 0 ? Math.min(1, refundAmount / order.totalAmount) : 1;

    await reverseOrderFinancials({
      orderId: order._id,
      refundId: refundId || undefined,
      reason,
      isPartialRefund,
      refundRatio,
      applyCancellationOrReturnCharge: applyCharge,
      actorId,
      actorRole,
      session
    });

    const payoutHandling = await handlePayoutOnCancelOrRefund({
      orderId: order._id,
      reason,
      isPartialRefund,
      refundRatio,
      actorId,
      actorRole,
      session
    });

    if (isRefund) {
      await recordLedgerEntry({
        entryId: `ledger_refund_${order._id.toString()}_${refundId || cumulativeRefunded}`,
        orderId: order._id,
        paymentId: paymentSnapshot?._id,
        sellerId: order.sellerId,
        eventType: 'REFUND_PROCESSED',
        debitParty: 'RAZORPAY_ESCROW',
        creditParty: `CUSTOMER:${order.customerId.toString()}`,
        amount: refundAmount,
        referenceId: refundId || '',
        actorId,
        actorRole,
        note: `${isPartialRefund ? 'Partial' : 'Full'} refund processed (${outcomeType}): ${reason}`,
        session
      });
    } else if (outcomeType === 'COD_REFUSED') {
      await recordLedgerEntry({
        entryId: `ledger_cod_refused_${order._id.toString()}`,
        orderId: order._id,
        sellerId: order.sellerId,
        eventType: 'COD_REFUSED',
        debitParty: 'NONE',
        creditParty: 'NONE',
        amount: 0,
        actorId,
        actorRole,
        note: reason,
        session
      });
    }

    if (order.customerId) {
      await Notification.create(
        [
          {
            userId: order.customerId,
            title: isRefund ? (isPartialRefund ? '💰 Partial Refund Processed' : '💰 Order Cancelled & Refunded') : `❌ Order ${nextOrderStatus}`,
            message: isRefund
              ? `Order #${order._id.toString().slice(-6)}: ₹${refundAmount} refund initiated${refundId ? ` (Ref: ${refundId})` : ''}.`
              : `Order #${order._id.toString().slice(-6)} marked as ${nextOrderStatus}.`
          }
        ],
        { session: session || undefined }
      );
    }

    return {
      alreadyRefunded: false,
      isPartialRefund,
      order: updatedOrder,
      refundId: refundId || null,
      refundAmount: isRefund ? refundAmount : 0,
      payoutHandling
    };
  });
}
