// @ts-nocheck
import express from 'express';
import { Order } from '../models/Order.js';
import { User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { Payment } from '../models/Payment.js';
import { SellerServiceFee } from '../models/SellerServiceFee.js';
import { Payout } from '../models/Payout.js';
import { Notification } from '../models/Notification.js';
import { locationService } from '../services/locationService.js';
import { sendEmail } from '../services/emailService.js';
import { Settings } from '../models/Settings.js';
import { Device } from '../models/Device.js';
import { authMiddleware, AuthenticatedRequest, requireApprovedSeller } from '../middleware/auth.js';
import {
  calculateAuthoritativeOrderPricing,
  getFeeConfig,
  roundCurrency
} from '../services/commissionService.js';
import { createEligiblePayoutOnFulfillment } from '../services/payoutService.js';
import { confirmCodSelfPickupCollection, initializeCodCollection } from '../services/codService.js';
import { processOrderCancellationAndRefund } from '../services/paymentLifecycleService.js';
import { runWithOptionalTransaction } from '../services/transactionHelper.js';

const router = express.Router();

// Create new COD / Self-Pickup order (Online Razorpay orders are created in /api/payments/razorpay/create-order)
router.post('/api/orders', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      products: rawProducts,
      items: rawItems,
      fulfillmentMethod,
      address,
      phone,
      customerLocation,
      sellerLocation,
      distanceKm: clientDistanceKm,
      paymentMethod,
      razorpayOrderId,
      craffleOrderId,
      sourcePage
    } = req.body;

    const products = Array.isArray(rawProducts) && rawProducts.length > 0 ? rawProducts : rawItems;

    // Idempotent guard if order was already created and verified via Razorpay checkout
    if (craffleOrderId || razorpayOrderId) {
      const existing = await Order.findOne(
        craffleOrderId ? { _id: craffleOrderId } : { razorpayOrderId }
      );
      if (existing) {
        return res.status(200).json({ message: 'Order already verified', order: existing });
      }
    }

    if (!products || !products.length || !fulfillmentMethod) {
      return res.status(400).json({ error: 'Missing required order details' });
    }

    const normalizedMethod: 'DELIVERY' | 'SELF_PICKUP' =
      String(fulfillmentMethod).toUpperCase() === 'SELF_PICKUP' ||
      String(fulfillmentMethod).toLowerCase() === 'pickup' ||
      String(fulfillmentMethod).toLowerCase() === 'self-pickup'
        ? 'SELF_PICKUP'
        : 'DELIVERY';

    const prelim = await calculateAuthoritativeOrderPricing(products, normalizedMethod, 0);
    const sellerObj: any = await Seller.findById(prelim.sellerId);

    let computedDistanceKm = 0;
    if (sellerObj && sellerObj.latitude && sellerObj.longitude && customerLocation?.latitude && customerLocation?.longitude) {
      const sLat = parseFloat(sellerObj.latitude);
      const sLng = parseFloat(sellerObj.longitude);
      const d = locationService.calculateDistance(
        customerLocation.latitude,
        customerLocation.longitude,
        sLat,
        sLng
      );
      if (d !== undefined && Number.isFinite(d)) {
        computedDistanceKm = roundCurrency(d);
      }
      if (normalizedMethod === 'SELF_PICKUP' && sourcePage !== 'nearby' && d !== undefined && d > 10) {
        return res.status(400).json({ error: 'Self pickup is only available within 10 km distance' });
      }
    } else if (normalizedMethod === 'DELIVERY' && typeof clientDistanceKm === 'number' && clientDistanceKm > 0) {
      computedDistanceKm = roundCurrency(clientDistanceKm);
    }

    const pricing = computedDistanceKm > 0
      ? await calculateAuthoritativeOrderPricing(products, normalizedMethod, computedDistanceKm)
      : prelim;

    const customerId = req.user!.id;
    const isCod = !paymentMethod || String(paymentMethod).toUpperCase() === 'COD';

    if (!isCod) {
      return res.status(400).json({
        error: 'Online orders must be created and verified through /api/payments/razorpay/create-order and /api/payments/razorpay/verify'
      });
    }

    const newOrder = await runWithOptionalTransaction(async (session) => {
      const [createdOrder] = await Order.create(
        [
          {
            customerId,
            sellerId: pricing.sellerId,
            products: pricing.products.map((p) => ({
              productId: p.productId,
              quantity: p.quantity,
              price: p.price
            })),
            paymentMethod: 'COD',
            paymentStatus: 'Pending',
            codStatus: 'Pending Collection',
            settlementStatus: 'Not Eligible',
            fulfillmentMethod: normalizedMethod,
            address: normalizedMethod === 'DELIVERY' ? address : 'Self Pickup',
            phone,
            customerLocation,
            sellerLocation:
              sellerLocation ||
              (sellerObj?.latitude && sellerObj?.longitude
                ? { latitude: parseFloat(sellerObj.latitude), longitude: parseFloat(sellerObj.longitude) }
                : undefined),
            distanceKm: computedDistanceKm,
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
            totalAmount: pricing.totalAmount,
            orderStatus: normalizedMethod === 'SELF_PICKUP' ? 'Pending' : 'Confirmed'
          }
        ],
        { session: session || undefined }
      );

      await Payment.create(
        [
          {
            orderId: createdOrder._id,
            customerId,
            sellerId: pricing.sellerId,
            provider: 'cod',
            paymentMethod: 'cod',
            productSubtotal: pricing.productSubtotal,
            deliveryCharge: pricing.deliveryCharge,
            taxAmount: pricing.taxAmount,
            amount: pricing.totalAmount,
            currency: 'INR',
            paymentStatus: 'Pending'
          }
        ],
        { session: session || undefined }
      );

      await initializeCodCollection({ order: createdOrder, session });

      return createdOrder;
    });

    if (sellerObj && sellerObj.userId) {
      const isPickup = normalizedMethod === 'SELF_PICKUP';
      await Notification.create({
        userId: sellerObj.userId,
        title: isPickup ? '📦 New COD Self Pickup Request' : '🛍️ New COD Delivery Order',
        message: `You have received a new COD ${isPickup ? 'pickup request' : 'order'} #${newOrder._id.toString().slice(-6)} (₹${newOrder.totalAmount}).`
      });
    }

    await Notification.create({
      userId: customerId,
      title: normalizedMethod === 'SELF_PICKUP' ? '📍 COD Pickup Request Sent!' : '✅ COD Order Placed Successfully!',
      message:
        normalizedMethod === 'SELF_PICKUP'
          ? `Your self-pickup request #${newOrder._id.toString().slice(-6)} has been sent to the seller.`
          : `Your COD order #${newOrder._id.toString().slice(-6)} (₹${newOrder.totalAmount} payable on delivery) has been confirmed.`
    });

    res.status(201).json({ message: 'Order placed successfully', order: newOrder });
  } catch (err: any) {
    const status =
      err?.message?.includes('not found') ||
      err?.message?.includes('Insufficient stock') ||
      err?.message?.includes('Invalid') ||
      err?.message?.includes('same seller')
        ? 400
        : 500;
    res.status(status).json({ error: 'Failed to place order: ' + err.message });
  }
});

// Get orders by customer
router.get('/api/orders/customer/:customerId', async (req, res) => {
  try {
    const orders = await Order.find({
      customerId: req.params.customerId as any,
      $or: [
        { paymentMethod: 'COD' },
        { paymentMethod: { $exists: false } },
        { paymentStatus: { $in: ['Completed', 'Failed', 'Refunded', 'Partially Refunded'] } }
      ]
    })
      .populate('sellerId', 'businessName address phone latitude longitude')
      .populate('products.productId', 'productName image images price')
      .sort({ createdAt: -1 })
      .lean();

    const mappedOrders = orders.map((o: any) => {
      const fulfillmentMethod =
        o.fulfillmentMethod && String(o.fulfillmentMethod).toUpperCase() === 'SELF_PICKUP'
          ? 'SELF_PICKUP'
          : 'DELIVERY';

      const sellerLocation =
        o.sellerLocation && o.sellerLocation.latitude
          ? o.sellerLocation
          : o.sellerId?.latitude && o.sellerId?.longitude
            ? {
                latitude: parseFloat(o.sellerId.latitude),
                longitude: parseFloat(o.sellerId.longitude)
              }
            : undefined;

      return {
        id: o._id.toString(),
        customerId: o.customerId?.toString(),
        sellerId: o.sellerId?._id?.toString() || o.sellerId?.toString(),
        sellerName: o.sellerId?.businessName || 'Craffle Creator',
        sellerAddress: o.sellerId?.address || '',
        sellerPhone: o.sellerId?.phone || '',
        sellerLocation,
        customerLocation: o.customerLocation,
        status: o.orderStatus || 'Pending',
        fulfillmentMethod,
        address: o.address || '',
        phone: o.phone || '',
        paymentId: o.paymentId || '',
        paymentMethod: o.paymentMethod || 'RAZORPAY',
        paymentStatus: o.paymentStatus || 'Pending',
        codStatus: o.codStatus || 'NONE',
        settlementStatus: o.settlementStatus || 'Not Eligible',
        refundStatus: o.refundStatus || 'NONE',
        refundId: o.refundId || '',
        refundAmount: o.refundAmount || 0,
        cancelReason: o.cancelReason || '',
        cancelledAt: o.cancelledAt,
        deliveredAt: o.deliveredAt,
        productSubtotal: o.productSubtotal || o.totalAmount,
        deliveryCharge: o.deliveryCharge || 0,
        taxAmount: o.taxAmount || 0,
        commissionRate: 0,
        commissionAmount: 0,
        sellerServiceFee: o.sellerServiceFee || 0,
        sellerEarnings: o.sellerEarnings || 0,
        distanceKm: o.distanceKm,
        items: (o.products || []).map((p: any) => ({
          productId: p.productId?._id?.toString() || p.productId?.toString(),
          name: p.productId?.productName || 'Homemade Creation',
          quantity: p.quantity,
          price: p.price,
          image: p.productId?.image || (Array.isArray(p.productId?.images) ? p.productId.images[0] : undefined)
        })),
        createdAt: o.createdAt,
        total: o.totalAmount
      };
    });

    res.json(mappedOrders);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch orders: ' + err.message });
  }
});

// Get single order by ID
router.get('/api/orders/:orderId', async (req, res) => {
  try {
    const o: any = await Order.findById(req.params.orderId as any)
      .populate('sellerId', 'businessName address phone latitude longitude')
      .populate('products.productId', 'productName image images price')
      .lean();

    if (!o) return res.status(404).json({ error: 'Order not found' });

    const fulfillmentMethod =
      o.fulfillmentMethod && String(o.fulfillmentMethod).toUpperCase() === 'SELF_PICKUP'
        ? 'SELF_PICKUP'
        : 'DELIVERY';

    const sellerLocation =
      o.sellerLocation && o.sellerLocation.latitude
        ? o.sellerLocation
        : o.sellerId?.latitude && o.sellerId?.longitude
          ? {
              latitude: parseFloat(o.sellerId.latitude),
              longitude: parseFloat(o.sellerId.longitude)
            }
          : undefined;

    res.json({
      id: o._id.toString(),
      customerId: o.customerId?.toString(),
      sellerId: o.sellerId?._id?.toString() || o.sellerId?.toString(),
      sellerName: o.sellerId?.businessName || 'Craffle Creator',
      sellerAddress: o.sellerId?.address || '',
      sellerPhone: o.sellerId?.phone || '',
      sellerLocation,
      customerLocation: o.customerLocation,
      status: o.orderStatus || 'Pending',
      fulfillmentMethod,
      address: o.address || '',
      phone: o.phone || '',
      paymentId: o.paymentId || '',
      paymentMethod: o.paymentMethod || 'RAZORPAY',
      paymentStatus: o.paymentStatus || 'Pending',
      codStatus: o.codStatus || 'NONE',
      settlementStatus: o.settlementStatus || 'Not Eligible',
      refundStatus: o.refundStatus || 'NONE',
      refundId: o.refundId || '',
      refundAmount: o.refundAmount || 0,
      cancelReason: o.cancelReason || '',
      cancelledAt: o.cancelledAt,
      deliveredAt: o.deliveredAt,
      productSubtotal: o.productSubtotal || o.totalAmount,
      deliveryCharge: o.deliveryCharge || 0,
      taxAmount: o.taxAmount || 0,
      commissionRate: 0,
      commissionAmount: 0,
      sellerServiceFee: o.sellerServiceFee || 0,
      sellerEarnings: o.sellerEarnings || 0,
      distanceKm: o.distanceKm,
      items: (o.products || []).map((p: any) => ({
        productId: p.productId?._id?.toString() || p.productId?.toString(),
        name: p.productId?.productName || 'Homemade Creation',
        quantity: p.quantity,
        price: p.price,
        image: p.productId?.image || (Array.isArray(p.productId?.images) ? p.productId.images[0] : undefined)
      })),
      createdAt: o.createdAt,
      total: o.totalAmount
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch order: ' + err.message });
  }
});

// Cancel order (reverses service fees, voids/reverses payouts, refunds online payment)
router.post('/api/orders/:orderId/cancel', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const order: any = await Order.findById(req.params.orderId).lean();
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const isCustomer = order.customerId?.toString() === req.user!.id;
    const isAdmin = req.user!.role === 'ADMIN';
    let isSellerOwner = false;
    if (req.user!.role === 'SELLER') {
      const seller = await Seller.findOne({ userId: req.user!.id }).lean();
      isSellerOwner = seller?._id?.toString() === order.sellerId?.toString();
    }

    if (!isCustomer && !isAdmin && !isSellerOwner) {
      return res.status(403).json({ error: 'Forbidden: you cannot cancel this order' });
    }

    if ((order.orderStatus === 'Delivered' || order.orderStatus === 'Picked Up') && !isAdmin) {
      return res.status(400).json({ error: 'Delivered orders cannot be cancelled directly; request an admin refund or return.' });
    }

    const reason = req.body?.reason || (isSellerOwner ? 'Cancelled by seller' : 'Cancelled by customer');
    const result = await processOrderCancellationAndRefund({
      orderId: order._id.toString(),
      reason,
      outcomeType: 'CANCELLED',
      actorId: req.user!.id,
      actorRole: req.user!.role
    });

    res.json({
      message: result.refundId
        ? 'Order cancelled, refund initiated, and fees reversed'
        : 'Order cancelled successfully',
      ...result
    });
  } catch (err: any) {
    console.error('[Cancel Order Error]:', err);
    res.status(500).json({ error: err.message || 'Failed to cancel order' });
  }
});

// Seller Stats (0% product sales commission + Seller Service Fees + Settlements)
router.get('/api/seller/stats/:sellerId', async (req, res) => {
  try {
    const sellerId = req.params.sellerId;
    const [orders, serviceFees, payouts, sellerDoc, feeConfig] = await Promise.all([
      Order.find({
        sellerId: sellerId as any,
        $or: [{ paymentMethod: 'COD' }, { paymentStatus: { $in: ['Completed', 'Partially Refunded', 'Refunded'] } }]
      }).lean(),
      SellerServiceFee.find({ sellerId: sellerId as any }).lean(),
      Payout.find({ sellerId: sellerId as any }).lean(),
      Seller.findById(sellerId).select('serviceFeeBalanceDue settlementEligible razorpayAccountId razorpayAccountStatus').lean(),
      getFeeConfig()
    ]);

    const completedOrders = orders.filter(
      (o: any) => o.orderStatus === 'Delivered' || o.orderStatus === 'Picked Up'
    );

    const activeFees = serviceFees.filter((f: any) => f.status !== 'REVERSED');
    const reversedFees = serviceFees.filter((f: any) => f.status === 'REVERSED');

    const revenue = roundCurrency(
      activeFees.reduce((sum: number, f: any) => sum + Number(f.productSubtotal || 0), 0)
    );
    const serviceFeeDeducted = roundCurrency(
      activeFees.reduce((sum: number, f: any) => sum + Number(f.serviceFeeAmount || 0), 0)
    );
    const deliveryDeductions = roundCurrency(
      activeFees.reduce((sum: number, f: any) => sum + Number(f.deliveryDeduction || 0), 0)
    );
    const refundAdjustments = roundCurrency(
      serviceFees.reduce((sum: number, f: any) => sum + Number(f.refundAdjustment || 0), 0)
    );
    const netEarnings = roundCurrency(
      activeFees.reduce((sum: number, f: any) => sum + Number(f.sellerNetEarnings || 0), 0)
    );

    const sumPayoutsByStatus = (status: string) =>
      roundCurrency(
        payouts.filter((p: any) => p.status === status).reduce((s: number, p: any) => s + Number(p.amount || 0), 0)
      );

    res.json({
      totalOrders: orders.length,
      completedOrders: completedOrders.length,
      revenue,
      productSalesCommissionRate: 0,
      productSalesCommissionAmount: 0,
      commissionDeducted: 0,
      serviceFeeDeducted,
      deliveryDeductions,
      refundAdjustments,
      netEarnings,
      pendingPayoutAmount: sumPayoutsByStatus('Pending'),
      processingPayoutAmount: sumPayoutsByStatus('Processing'),
      paidPayoutAmount: sumPayoutsByStatus('Paid'),
      failedPayoutAmount: sumPayoutsByStatus('Failed'),
      reversedPayoutAmount: sumPayoutsByStatus('Reversed'),
      reversedServiceFeeAmount: roundCurrency(
        reversedFees.reduce((s: number, f: any) => s + Number(f.serviceFeeAmount || 0), 0)
      ),
      codSelfPickupFeeDue: roundCurrency(Number((sellerDoc as any)?.serviceFeeBalanceDue || 0)),
      feeConfig: {
        isConfigured: Boolean(feeConfig.isConfigured),
        serviceFeeType: feeConfig.serviceFeeType,
        serviceFeeValue: feeConfig.serviceFeeValue,
        applyToHomeDelivery: feeConfig.applyToHomeDelivery,
        applyToSelfPickup: feeConfig.applyToSelfPickup
      }
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch seller stats' });
  }
});

// Seller Payouts & Service Fee Breakdown (Seller owner or Admin only)
router.get('/api/seller/payouts/:sellerId', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const sellerId = req.params.sellerId;
    if (req.user!.role !== 'ADMIN') {
      const seller = await Seller.findOne({ userId: req.user!.id }).lean();
      if (!seller || seller._id.toString() !== sellerId) {
        return res.status(403).json({ error: 'Forbidden: cannot access another seller settlement ledger' });
      }
    }

    const [payouts, serviceFees, sellerDoc] = await Promise.all([
      Payout.find({ sellerId: sellerId as any })
        .populate('orderId', 'orderStatus paymentStatus paymentMethod codStatus totalAmount productSubtotal deliveryCharge createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      SellerServiceFee.find({ sellerId: sellerId as any })
        .populate('orderId', 'orderStatus paymentStatus paymentMethod codStatus totalAmount createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      Seller.findById(sellerId)
        .select('razorpayAccountId razorpayAccountStatus settlementEligible payoutHoldReason serviceFeeBalanceDue bankName bankDetails')
        .lean()
    ]);

    res.json({
      seller: sellerDoc,
      payouts: payouts.map((p: any) => ({
        id: p._id.toString(),
        orderId: p.orderId?._id?.toString() || p.orderId?.toString(),
        orderStatus: p.orderId?.orderStatus,
        paymentMethod: p.orderId?.paymentMethod,
        codStatus: p.orderId?.codStatus,
        productSubtotal: p.productSubtotal,
        productCommissionRate: 0,
        productCommissionAmount: 0,
        serviceFeeDeducted: p.serviceFeeDeducted || 0,
        codSelfPickupFeeRecovered: p.codSelfPickupFeeRecovered || 0,
        refundAdjustment: p.refundAdjustment || 0,
        amount: p.amount,
        status: p.status,
        provider: p.provider,
        razorpayPaymentId: p.razorpayPaymentId || '',
        razorpayTransferId: p.razorpayTransferId || '',
        settlementId: p.settlementId || '',
        utr: p.utr || '',
        failureReason: p.failureReason || '',
        reversalReason: p.reversalReason || '',
        eligibleAt: p.eligibleAt,
        paidAt: p.paidAt,
        createdAt: p.createdAt
      })),
      serviceFees: serviceFees.map((f: any) => ({
        id: f._id.toString(),
        orderId: f.orderId?._id?.toString() || f.orderId?.toString(),
        orderStatus: f.orderId?.orderStatus,
        paymentStatus: f.orderId?.paymentStatus,
        paymentMethod: f.paymentMode,
        fulfillmentMethod: f.fulfillmentMethod,
        productSubtotal: f.productSubtotal,
        deliveryCharge: f.deliveryCharge,
        productCommissionRate: 0,
        productCommissionAmount: 0,
        feeType: f.feeType,
        feeValue: f.feeValue,
        serviceFeeAmount: f.serviceFeeAmount,
        deliveryDeduction: f.deliveryDeduction || 0,
        refundAdjustment: f.refundAdjustment || 0,
        sellerNetEarnings: f.sellerNetEarnings,
        collectionMode: f.collectionMode,
        status: f.status,
        reversalReason: f.reversalReason || '',
        reversedAt: f.reversedAt,
        createdAt: f.createdAt
      }))
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch seller settlements: ' + err.message });
  }
});

// Seller confirms COD Self-Pickup cash collection directly from customer
router.post('/api/seller/orders/:orderId/cod-confirm', authMiddleware, requireApprovedSeller, async (req: AuthenticatedRequest, res) => {
  try {
    const authedSeller = (req as any).seller;
    const { collectedAmount, proof } = req.body;
    const result = await confirmCodSelfPickupCollection({
      orderId: req.params.orderId,
      sellerId: authedSeller._id.toString(),
      collectedAmount,
      proof,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({
      message: 'COD self-pickup cash confirmed; applicable Craffle service fee recorded',
      ...result
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to confirm COD self-pickup collection' });
  }
});

// Get orders for a specific seller
router.get('/api/seller/orders/:sellerId', async (req, res) => {
  try {
    const orders = await Order.find({
      sellerId: req.params.sellerId as any,
      $or: [
        { paymentMethod: 'COD' },
        { paymentMethod: { $exists: false } },
        { paymentStatus: { $in: ['Completed', 'Partially Refunded', 'Refunded'] } }
      ]
    })
      .populate('customerId', 'name phone')
      .populate('products.productId', 'productName')
      .sort({ createdAt: -1 })
      .lean();

    const orderIds = orders.map((o: any) => o._id);
    const payouts = await Payout.find({ orderId: { $in: orderIds } }).lean();
    const payoutByOrder = new Map(payouts.map((p: any) => [p.orderId.toString(), p]));

    const mapped = orders.map((o: any) => {
      let status = 'PENDING';
      if (o.orderStatus === 'Confirmed') status = 'PENDING';
      else if (o.orderStatus === 'Preparing') status = 'PREPARING';
      else if (o.orderStatus === 'Ready for Pickup') status = 'READY_FOR_PICKUP';
      else if (o.orderStatus === 'Out for Delivery' || o.orderStatus === 'Delivery Partner Assigned') status = 'OUT_FOR_DELIVERY';
      else if (o.orderStatus === 'Delivered' || o.orderStatus === 'Picked Up') status = 'DELIVERED';
      else if (['Cancelled', 'Returned', 'Delivery Failed'].includes(o.orderStatus)) status = 'CANCELLED';

      const payout: any = payoutByOrder.get(o._id.toString());

      return {
        id: o._id.toString(),
        customerName: o.customerId?.name || 'Customer',
        phone: o.phone || o.customerId?.phone || '',
        address: o.address || '',
        items: o.products.map((p: any) => ({
          name: p.productId?.productName || 'Homemade Creation',
          quantity: p.quantity,
          price: p.price
        })),
        total: o.totalAmount,
        productSubtotal: o.productSubtotal || o.totalAmount,
        deliveryCharge: o.deliveryCharge || 0,
        commissionRate: 0,
        commissionAmount: 0,
        sellerServiceFee: o.sellerServiceFee || 0,
        sellerEarnings: o.sellerEarnings || 0,
        paymentMethod: o.paymentMethod || 'RAZORPAY',
        paymentStatus: o.paymentStatus || 'Pending',
        codStatus: o.codStatus || 'NONE',
        refundStatus: o.refundStatus || 'NONE',
        payoutStatus: payout?.status || o.settlementStatus || 'Not Eligible',
        payoutTransferId: payout?.razorpayTransferId || payout?.utr || '',
        status,
        orderStatus: o.orderStatus,
        fulfillmentMethod: o.fulfillmentMethod,
        createdAt: o.createdAt
      };
    });

    res.json(mapped);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch seller orders' });
  }
});

// Update order status (Seller workflow)
router.post('/api/seller/orders/:orderId/status', authMiddleware, requireApprovedSeller, async (req: AuthenticatedRequest, res) => {
  try {
    const { status, reason } = req.body;
    const existingOrder: any = await Order.findById(req.params.orderId);
    if (!existingOrder) return res.status(404).json({ error: 'Order not found' });

    const authedSeller = (req as any).seller;
    if (req.user!.role !== 'ADMIN' && authedSeller?._id?.toString() !== existingOrder.sellerId?.toString()) {
      return res.status(403).json({ error: 'Forbidden: you do not own this order' });
    }

    if (['Cancelled', 'Returned', 'Delivery Failed'].includes(existingOrder.orderStatus) || existingOrder.refundStatus === 'REFUNDED') {
      return res.status(400).json({ error: 'Cannot update status of a cancelled, returned, or refunded order' });
    }

    if (existingOrder.paymentMethod !== 'COD' && existingOrder.paymentStatus !== 'Completed') {
      return res.status(400).json({ error: 'Cannot fulfill an unpaid online order before payment verification' });
    }

    let orderStatus = 'Pending';
    if (status === 'PREPARING') orderStatus = 'Preparing';
    else if (status === 'READY_FOR_PICKUP') orderStatus = 'Ready for Pickup';
    else if (status === 'OUT_FOR_DELIVERY') orderStatus = 'Out for Delivery';
    else if (status === 'DELIVERED') orderStatus = existingOrder.fulfillmentMethod === 'SELF_PICKUP' ? 'Picked Up' : 'Delivered';
    else if (status === 'PICKED_UP') orderStatus = 'Picked Up';
    else if (status === 'REJECTED') orderStatus = 'Cancelled';

    if (status === 'REJECTED') {
      const cancelResult = await processOrderCancellationAndRefund({
        orderId: existingOrder._id.toString(),
        reason: reason || 'Rejected by seller',
        outcomeType: 'CANCELLED',
        actorId: req.user!.id,
        actorRole: req.user!.role
      });
      return res.json({
        message: 'Order rejected and refund/reversal processed',
        orderStatus: 'Cancelled',
        ...cancelResult
      });
    }

    const isFulfilled = orderStatus === 'Delivered' || orderStatus === 'Picked Up';

    // COD Self-Pickup: Seller confirms pickup & cash collection -> marks Picked Up & records fee payable to Craffle
    if (isFulfilled && existingOrder.paymentMethod === 'COD' && existingOrder.fulfillmentMethod === 'SELF_PICKUP') {
      const spResult = await confirmCodSelfPickupCollection({
        orderId: existingOrder._id.toString(),
        sellerId: existingOrder.sellerId.toString(),
        actorId: req.user!.id,
        actorRole: req.user!.role
      });
      return res.json({
        message: 'COD self-pickup completed; applicable seller service fee recorded',
        orderStatus: 'Picked Up',
        ...spResult
      });
    }

    // COD Home Delivery cannot become Delivered/settled by seller bypassing COD collection & remittance
    if (isFulfilled && existingOrder.paymentMethod === 'COD' && existingOrder.fulfillmentMethod === 'DELIVERY' && existingOrder.codStatus !== 'Reconciled') {
      const updated = await Order.findByIdAndUpdate(
        existingOrder._id,
        { $set: { orderStatus: 'Delivered', deliveredAt: new Date() } },
        { new: true }
      );
      return res.json({
        message: 'Order marked Delivered; COD collection & remittance reconciliation required before settlement',
        orderStatus: updated?.orderStatus,
        payout: null
      });
    }

    const order: any = await Order.findByIdAndUpdate(
      existingOrder._id,
      {
        $set: {
          orderStatus,
          ...(isFulfilled ? { deliveredAt: new Date() } : {})
        }
      },
      { new: true }
    );

    let payoutResult: any = null;
    if (isFulfilled && order.paymentMethod !== 'COD' && order.paymentStatus === 'Completed') {
      payoutResult = await createEligiblePayoutOnFulfillment({
        orderId: order._id,
        actorId: req.user!.id,
        actorRole: req.user!.role
      });
    }

    if (order.customerId) {
      const customer = await User.findById(order.customerId);
      const isApprove = order.fulfillmentMethod === 'SELF_PICKUP' && status === 'PREPARING';

      const title = isApprove
        ? '✅ Pickup Request Approved!'
        : order.fulfillmentMethod === 'SELF_PICKUP' && orderStatus === 'Ready for Pickup'
          ? '📦 Ready for Pickup!'
          : `🔄 Order Status Updated`;

      const message = isApprove
        ? `Great news! Your pickup request #${order._id.toString().slice(-6)} has been approved by the seller.`
        : `Your order #${order._id.toString().slice(-6)} is now: ${orderStatus}.`;

      const settings = await Settings.findOne({ userId: order.customerId });
      const emailEnabled = settings ? settings.emailAlerts : false;

      await Notification.create({
        userId: order.customerId,
        title,
        message
      });

      if (isApprove && customer && customer.email && emailEnabled) {
        await sendEmail(
          customer.email,
          'Pickup Request Approved! ✅',
          `<p>Hi ${customer.name},</p><p>Your self-pickup request for order <b>#${order._id.toString().slice(-6)}</b> has been approved.</p>`
        );
      }
    }

    res.json({
      message: 'Order status updated successfully',
      orderStatus,
      payout: payoutResult?.payout || null
    });
  } catch (err: any) {
    console.error('[Seller Order Status Error]:', err);
    res.status(500).json({ error: err.message || 'Failed to update order status' });
  }
});

export default router;
