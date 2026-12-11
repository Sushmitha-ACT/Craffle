import express from 'express';
import { authMiddleware, AuthenticatedRequest } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Seller } from '../models/Seller.js';
import { Payout } from '../models/Payout.js';
import { WebhookEvent } from '../models/WebhookEvent.js';
import { calculateAuthoritativeOrderPricing, roundCurrency } from '../services/commissionService.js';
import { locationService } from '../services/locationService.js';
import {
  createRazorpayOrder,
  getProviderEligibilitySummary,
  getRazorpayKeyId,
  isRazorpayConfigured,
  isRazorpayRouteEnabled,
  isWebhookSecretConfigured,
  verifyCheckoutSignature,
  verifyWebhookSignature
} from '../services/razorpayService.js';
import {
  finalizeVerifiedPayment,
  handleFailedPayment,
  processOrderCancellationAndRefund
} from '../services/paymentLifecycleService.js';
import { runWithOptionalTransaction } from '../services/transactionHelper.js';

const router = express.Router();

// 1. Get Public Razorpay Configuration (Public Key only, NEVER Secret)
router.get('/api/payments/razorpay/config', (_req, res) => {
  res.json({
    keyId: isRazorpayConfigured() ? getRazorpayKeyId() : null,
    isLiveConfigured: isRazorpayConfigured(),
    providerEligibility: getProviderEligibilitySummary()
  });
});

// 1b. Authoritative Checkout Quote (Customer-facing breakdown: subtotal, deliveryFee, taxAmount, totalAmount)
router.post('/api/payments/quote', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const { items, fulfillmentMethod = 'DELIVERY', customerLocation } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Order items are required' });
    }
    const canonicalMethod: 'DELIVERY' | 'SELF_PICKUP' =
      String(fulfillmentMethod).toUpperCase() === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'DELIVERY';

    // Preliminary pricing to get sellerId
    const prelim = await calculateAuthoritativeOrderPricing(items, canonicalMethod, 0);
    let distanceKm = 0;
    if (canonicalMethod === 'DELIVERY' && customerLocation?.latitude && customerLocation?.longitude) {
      const seller: any = await Seller.findById(prelim.sellerId).lean();
      if (seller?.latitude && seller?.longitude) {
        const d = locationService.calculateDistance(
          Number(customerLocation.latitude),
          Number(customerLocation.longitude),
          parseFloat(seller.latitude),
          parseFloat(seller.longitude)
        );
        if (d !== undefined && Number.isFinite(d)) distanceKm = roundCurrency(d);
      }
    }

    const pricing = distanceKm > 0
      ? await calculateAuthoritativeOrderPricing(items, canonicalMethod, distanceKm)
      : prelim;

    res.json({
      productSubtotal: pricing.productSubtotal,
      deliveryCharge: pricing.deliveryCharge,
      taxAmount: pricing.taxAmount,
      totalAmount: pricing.totalAmount,
      distanceKm
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to compute checkout quote' });
  }
});

// 2. Create Razorpay Server-side Order using authoritative DB pricing & FeeConfig
router.post('/api/payments/razorpay/create-order', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    if (!isRazorpayConfigured()) {
      return res.status(503).json({
        error: 'Razorpay keys not configured on server. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env or choose Cash on Delivery.',
        isConfigured: false
      });
    }

    const {
      items,
      fulfillmentMethod = 'DELIVERY',
      address = '',
      phone = '',
      customerLocation,
      sellerLocation,
      distanceKm: clientDistanceKm
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Order items with productId and quantity are required' });
    }

    const canonicalMethod: 'DELIVERY' | 'SELF_PICKUP' =
      String(fulfillmentMethod).toUpperCase() === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'DELIVERY';

    const prelim = await calculateAuthoritativeOrderPricing(items, canonicalMethod, 0);
    const seller: any = await Seller.findById(prelim.sellerId).lean();
    if (!seller) {
      return res.status(404).json({ error: 'Seller not found' });
    }

    let computedDistanceKm = 0;
    if (canonicalMethod === 'DELIVERY') {
      if (customerLocation?.latitude && customerLocation?.longitude && seller.latitude && seller.longitude) {
        const d = locationService.calculateDistance(
          Number(customerLocation.latitude),
          Number(customerLocation.longitude),
          parseFloat(seller.latitude),
          parseFloat(seller.longitude)
        );
        if (d !== undefined && Number.isFinite(d)) computedDistanceKm = roundCurrency(d);
      } else if (typeof clientDistanceKm === 'number' && clientDistanceKm > 0) {
        computedDistanceKm = roundCurrency(clientDistanceKm);
      }
    }

    const pricing = computedDistanceKm > 0
      ? await calculateAuthoritativeOrderPricing(items, canonicalMethod, computedDistanceKm)
      : prelim;

    const amountInPaise = Math.round(pricing.totalAmount * 100);
    const sellerShareInPaise = Math.round(pricing.sellerEarnings * 100);

    const created = await runWithOptionalTransaction(async (session) => {
      const [newOrder] = await Order.create(
        [
          {
            customerId: req.user!.id,
            sellerId: pricing.sellerId,
            products: pricing.products.map((p) => ({
              productId: p.productId,
              quantity: p.quantity,
              price: p.price
            })),
            fulfillmentMethod: canonicalMethod,
            address: canonicalMethod === 'DELIVERY' ? address : 'Self Pickup',
            phone,
            customerLocation,
            sellerLocation:
              sellerLocation ||
              (seller.latitude && seller.longitude
                ? { latitude: parseFloat(seller.latitude), longitude: parseFloat(seller.longitude) }
                : undefined),
            distanceKm: computedDistanceKm,
            orderStatus: 'Pending',
            paymentMethod: 'RAZORPAY',
            paymentStatus: 'Pending',
            codStatus: 'NONE',
            settlementStatus: 'Not Eligible',
            productSubtotal: pricing.productSubtotal,
            deliveryCharge: pricing.deliveryCharge,
            taxAmount: pricing.taxAmount,
            commissionRate: 0,
            commissionAmount: 0,
            sellerServiceFee: pricing.sellerServiceFee,
            adminRevenueShare: pricing.adminRevenueShare,
            craffleRemainingRevenue: pricing.craffleRemainingRevenue,
            deliveryPartnerPayout: pricing.deliveryPartnerPayout,
            sellerEarnings: pricing.sellerEarnings,
            feeConfigSnapshot: pricing.feeConfigSnapshot,
            totalAmount: pricing.totalAmount
          }
        ],
        { session: session || undefined }
      );

      return newOrder;
    });

    const routeTransfer =
      isRazorpayRouteEnabled() &&
      seller.settlementEligible !== false &&
      seller.razorpayAccountId
        ? {
            accountId: seller.razorpayAccountId,
            amountInPaise: sellerShareInPaise,
            onHold: true
          }
        : undefined;

    let rzpOrder: any;
    try {
      rzpOrder = await createRazorpayOrder({
        amountInPaise,
        receipt: `rcpt_${created._id.toString().slice(-14)}`,
        notes: {
          craffleOrderId: created._id.toString(),
          sellerId: pricing.sellerId,
          customerId: req.user!.id,
          productCommissionRate: '0',
          sellerServiceFee: String(pricing.sellerServiceFee)
        },
        routeTransfer
      });
    } catch (rzpErr: any) {
      await Order.findByIdAndDelete(created._id).catch(() => {});
      throw rzpErr;
    }

    const routeTransferId = Array.isArray(rzpOrder?.transfers) ? rzpOrder.transfers[0]?.id : undefined;

    await runWithOptionalTransaction(async (session) => {
      await Order.findByIdAndUpdate(
        created._id,
        { $set: { razorpayOrderId: rzpOrder.id } },
        { session }
      );

      await Payment.create(
        [
          {
            orderId: created._id,
            customerId: req.user!.id,
            sellerId: pricing.sellerId,
            provider: 'razorpay',
            paymentMethod: 'razorpay',
            productSubtotal: pricing.productSubtotal,
            deliveryCharge: pricing.deliveryCharge,
            taxAmount: pricing.taxAmount,
            amount: pricing.totalAmount,
            currency: rzpOrder.currency || 'INR',
            paymentStatus: 'Pending',
            razorpayOrderId: rzpOrder.id,
            providerPayload: {
              razorpayOrder: rzpOrder,
              ...(routeTransferId ? { routeTransferId } : {})
            }
          }
        ],
        { session: session || undefined }
      );
    });

    res.json({
      orderId: rzpOrder.id,
      craffleOrderId: created._id.toString(),
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId: getRazorpayKeyId(),
      isConfigured: true,
      pricing: {
        productSubtotal: pricing.productSubtotal,
        deliveryCharge: pricing.deliveryCharge,
        taxAmount: pricing.taxAmount,
        totalAmount: pricing.totalAmount,
        commissionRate: 0,
        commissionAmount: 0,
        sellerServiceFee: pricing.sellerServiceFee,
        adminRevenueShare: pricing.adminRevenueShare,
        craffleRemainingRevenue: pricing.craffleRemainingRevenue,
        deliveryPartnerPayout: pricing.deliveryPartnerPayout,
        sellerEarnings: pricing.sellerEarnings
      }
    });
  } catch (error: any) {
    console.error('[Razorpay Create Order Error]:', error);
    const errMsg = error?.error?.description || error?.message || 'Failed to create Razorpay payment order';
    const statusCode =
      errMsg.includes('not found') ||
      errMsg.includes('Insufficient stock') ||
      errMsg.includes('Invalid') ||
      errMsg.includes('required') ||
      errMsg.includes('same seller') ||
      error?.statusCode === 400
        ? 400
        : 500;
    res.status(statusCode).json({ error: errMsg });
  }
});

// 3. Verify Razorpay Checkout Signature & Record Seller Service Fee + Admin Allocation Idempotently
router.post('/api/payments/razorpay/verify', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Missing payment signature verification parameters' });
    }

    if (!isRazorpayConfigured()) {
      return res.status(503).json({ error: 'Razorpay keys missing from server configuration' });
    }

    const orderDoc: any = await Order.findOne({ razorpayOrderId: razorpay_order_id }).lean();
    if (!orderDoc) {
      return res.status(404).json({ error: 'Order not found for Razorpay order ID' });
    }

    if (orderDoc.customerId?.toString() !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden: order belongs to another user' });
    }

    const isValid = verifyCheckoutSignature({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature
    });

    if (!isValid) {
      console.warn('[Razorpay Verify] Signature mismatch for payment:', razorpay_payment_id);
      return res.status(400).json({ error: 'Payment signature verification failed. Invalid transaction.' });
    }

    const result = await finalizeVerifiedPayment({
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
      source: 'checkout_verify'
    });

    res.json({
      success: true,
      alreadyCompleted: result.alreadyCompleted,
      message: 'Razorpay payment verified and marketplace ledger recorded (0% product commission)',
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      craffleOrderId: result.order._id.toString(),
      order: {
        id: result.order._id.toString(),
        total: result.order.totalAmount,
        productSubtotal: result.order.productSubtotal,
        deliveryCharge: result.order.deliveryCharge,
        taxAmount: result.order.taxAmount || 0,
        commissionRate: 0,
        commissionAmount: 0,
        sellerServiceFee: result.order.sellerServiceFee,
        sellerEarnings: result.order.sellerEarnings,
        fulfillmentMethod: result.order.fulfillmentMethod,
        status: result.order.orderStatus,
        paymentStatus: result.order.paymentStatus,
        paymentId: razorpay_payment_id
      }
    });
  } catch (error: any) {
    console.error('[Razorpay Verify Error]:', error);
    res.status(500).json({ error: error?.error?.description || error?.message || 'Payment verification failed' });
  }
});

// 4. Record Client-Observed Checkout Failure
router.post('/api/payments/razorpay/fail', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, code, reason } = req.body;
    if (!razorpay_order_id && !razorpay_payment_id) {
      return res.status(400).json({ error: 'razorpay_order_id or razorpay_payment_id is required' });
    }

    const orderDoc: any = await Order.findOne(
      razorpay_order_id ? { razorpayOrderId: razorpay_order_id } : { paymentId: razorpay_payment_id }
    ).lean();

    if (orderDoc && orderDoc.customerId?.toString() !== req.user!.id && req.user!.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const result = await handleFailedPayment({
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      code,
      reason: reason || 'Customer payment failed during checkout'
    });

    res.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Razorpay Fail Handler Error]:', error);
    res.status(500).json({ error: error.message || 'Failed to record payment failure' });
  }
});

// 5. Signed Razorpay Webhook Endpoint (HMAC-SHA256 verified over rawBody)
router.post('/api/webhooks/razorpay', async (req: any, res) => {
  try {
    if (!isWebhookSecretConfigured()) {
      console.error('[Razorpay Webhook] Rejected: RAZORPAY_WEBHOOK_SECRET is not configured');
      return res.status(503).json({ error: 'Razorpay webhook secret is not configured on server' });
    }

    const signature = String(req.headers['x-razorpay-signature'] || '');
    const rawBody: Buffer | string = req.rawBody || JSON.stringify(req.body || {});

    if (!verifyWebhookSignature(rawBody, signature)) {
      console.warn('[Razorpay Webhook] Invalid webhook signature rejected');
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    const payload = req.body || {};
    const eventType: string = payload.event || 'unknown';
    const paymentEntity = payload?.payload?.payment?.entity;
    const orderEntity = payload?.payload?.order?.entity;
    const refundEntity = payload?.payload?.refund?.entity;
    const transferEntity = payload?.payload?.transfer?.entity;

    const headerEventId = req.headers['x-razorpay-event-id'] ? String(req.headers['x-razorpay-event-id']) : '';
    const fallbackEventId = `${eventType}:${paymentEntity?.id || orderEntity?.id || refundEntity?.id || transferEntity?.id || ''}:${payload.created_at || ''}`;
    const eventId = headerEventId || fallbackEventId;

    try {
      await WebhookEvent.create({
        eventId,
        provider: 'razorpay',
        eventType,
        razorpayOrderId: paymentEntity?.order_id || orderEntity?.id,
        razorpayPaymentId: paymentEntity?.id || refundEntity?.payment_id,
        status: 'PROCESSED',
        payload
      });
    } catch (dupErr: any) {
      if (dupErr?.code === 11000) {
        return res.status(200).json({ received: true, duplicate: true, eventId });
      }
      throw dupErr;
    }

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const rzpOrderId = paymentEntity?.order_id || orderEntity?.id;
      const rzpPaymentId = paymentEntity?.id;
      if (rzpOrderId && rzpPaymentId) {
        await finalizeVerifiedPayment({
          razorpayOrderId: rzpOrderId,
          razorpayPaymentId: rzpPaymentId,
          source: 'webhook',
          providerPaymentData: paymentEntity,
          webhookEventId: eventId
        });
      }
    } else if (eventType === 'payment.failed') {
      await handleFailedPayment({
        razorpayOrderId: paymentEntity?.order_id,
        razorpayPaymentId: paymentEntity?.id,
        code: paymentEntity?.error_code,
        reason: paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed',
        providerPayload: paymentEntity,
        webhookEventId: eventId
      });
    } else if (eventType === 'refund.processed' || eventType === 'refund.created') {
      const rzpPaymentId = refundEntity?.payment_id || paymentEntity?.id;
      if (rzpPaymentId) {
        const orderDoc: any = await Order.findOne({ paymentId: rzpPaymentId }).lean();
        if (orderDoc) {
          await processOrderCancellationAndRefund({
            orderId: orderDoc._id.toString(),
            reason: refundEntity?.notes?.reason || 'Refund processed by Razorpay webhook',
            actorId: 'razorpay_webhook',
            actorRole: 'SYSTEM',
            externalRefundId: refundEntity?.id,
            externalRefundAmount: refundEntity?.amount ? refundEntity.amount / 100 : orderDoc.totalAmount,
            skipProviderRefundCall: true
          });
        }
      }
    } else if (eventType === 'transfer.settled' && transferEntity?.id) {
      const payout: any = await Payout.findOneAndUpdate(
        { razorpayTransferId: transferEntity.id },
        {
          $set: {
            status: 'Paid',
            settlementId: transferEntity.recipient_settlement_id || undefined,
            paidAt: new Date(),
            providerResponse: transferEntity
          },
          $push: {
            auditTrail: {
              action: 'WEBHOOK_TRANSFER_SETTLED',
              toStatus: 'Paid',
              actorId: 'razorpay_webhook',
              actorRole: 'SYSTEM',
              note: `Settlement webhook received (${transferEntity.recipient_settlement_id || transferEntity.id})`,
              timestamp: new Date()
            }
          }
        },
        { new: true }
      );
      if (payout?.orderId) {
        await Order.findByIdAndUpdate(payout.orderId, { $set: { settlementStatus: 'Paid' } });
      }
    } else if (eventType === 'transfer.failed' && transferEntity?.id) {
      const payout: any = await Payout.findOneAndUpdate(
        { razorpayTransferId: transferEntity.id },
        {
          $set: {
            status: 'Failed',
            failureReason: transferEntity?.error?.description || 'Transfer failed at Razorpay Route',
            providerResponse: transferEntity
          },
          $push: {
            auditTrail: {
              action: 'WEBHOOK_TRANSFER_FAILED',
              toStatus: 'Failed',
              actorId: 'razorpay_webhook',
              actorRole: 'SYSTEM',
              note: transferEntity?.error?.description || 'Transfer failed webhook received',
              timestamp: new Date()
            }
          }
        },
        { new: true }
      );
      if (payout?.orderId) {
        await Order.findByIdAndUpdate(payout.orderId, { $set: { settlementStatus: 'Failed' } });
      }
    } else if (eventType === 'transfer.reversed' && transferEntity?.id) {
      const payout: any = await Payout.findOneAndUpdate(
        { razorpayTransferId: transferEntity.id },
        {
          $set: {
            status: 'Reversed',
            reversedAt: new Date(),
            reversalReason: 'Reversed via Razorpay Route webhook',
            providerResponse: transferEntity
          },
          $push: {
            auditTrail: {
              action: 'WEBHOOK_TRANSFER_REVERSED',
              toStatus: 'Reversed',
              actorId: 'razorpay_webhook',
              actorRole: 'SYSTEM',
              note: 'Transfer reversed webhook received',
              timestamp: new Date()
            }
          }
        },
        { new: true }
      );
      if (payout?.orderId) {
        await Order.findByIdAndUpdate(payout.orderId, { $set: { settlementStatus: 'Reversed' } });
      }
    }

    res.status(200).json({ received: true, duplicate: false, eventId, eventType });
  } catch (error: any) {
    console.error('[Razorpay Webhook Error]:', error);
    res.status(500).json({ error: error.message || 'Webhook processing error' });
  }
});

export default router;
