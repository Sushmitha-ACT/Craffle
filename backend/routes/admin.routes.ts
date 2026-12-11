import express from 'express';
import { User } from '../models/User.js';
import { Seller } from '../models/Seller.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { CommissionAudit } from '../models/Commission.js';
import { SellerServiceFee } from '../models/SellerServiceFee.js';
import { AdminRevenue } from '../models/AdminRevenue.js';
import { DeliveryPartner } from '../models/DeliveryPartner.js';
import { DeliveryPartnerPayout } from '../models/DeliveryPartnerPayout.js';
import { CodCollection, CodRemittance } from '../models/CodRecord.js';
import { FinancialLedger } from '../models/FinancialLedger.js';
import { Payout } from '../models/Payout.js';
import { authMiddleware, AuthenticatedRequest, requireAdmin } from '../middleware/auth.js';
import {
  getFeeConfig,
  roundCurrency,
  updateFeeConfig
} from '../services/commissionService.js';
import {
  assignDeliveryPartnerToOrder,
  reconcileCodRemittance,
  reconcileCodSelfPickupFee
} from '../services/codService.js';
import { getProviderEligibilitySummary } from '../services/razorpayService.js';
import {
  markDeliveryPayoutPaid,
  markPayoutManuallyPaid,
  processPayoutViaRazorpayRoute
} from '../services/payoutService.js';
import { processOrderCancellationAndRefund } from '../services/paymentLifecycleService.js';
import { recordLedgerEntry } from '../services/ledgerService.js';

const router = express.Router();

// Apply authentication and admin-role authorization to all /api/admin routes
router.use('/api/admin', authMiddleware, requireAdmin);

router.get('/api/admin/users', async (req, res) => {
  try {
    const users = await User.find().lean();
    res.json(users.map(u => ({ ...u, id: u._id.toString() })));
  } catch(e) {
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// Securely provision a new Admin (restricted to authenticated Admins only)
router.post('/api/admin/users/create-admin', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }

    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const { default: bcrypt } = await import('bcryptjs');
    const hashedPassword = bcrypt.hashSync(password, 10);

    const newAdmin = (await User.create({
      name,
      email: email.toLowerCase(),
      password: hashedPassword,
      role: 'ADMIN'
    })) as any;

    res.status(201).json({ 
      message: 'Admin account created successfully',
      user: { id: newAdmin._id.toString(), name: newAdmin.name, email: newAdmin.email, role: 'ADMIN' }
    });
  } catch(e) {
    res.status(500).json({ error: 'Failed to create admin account' });
  }
});

router.get('/api/admin/sellers', async (req, res) => {
  try {
    const { status } = req.query;
    const query: any = status && typeof status === 'string' ? { adminApprovalStatus: status } : {};
    const sellers = await Seller.find(query).populate('userId', 'name email').sort({ createdAt: -1 }).lean();
    res.json(sellers.map(s => ({ 
      ...s, 
      id: s._id.toString(),
      email: (s.userId as any)?.email || ''
    })));
  } catch(e) {
    res.status(500).json({ error: 'Failed to fetch sellers' });
  }
});

router.post('/api/admin/sellers/approve/:id', async (req, res) => {
  try {
    const adminId = (req as any).user?.id;
    const seller = await Seller.findByIdAndUpdate(
      req.params.id, 
      { 
        verificationStatus: 'Approved',
        adminApprovalStatus: 'APPROVED',
        isApproved: true,
        rejectionReason: '',
        reviewedBy: adminId === 'admin' ? undefined : adminId,
        reviewedAt: new Date()
      },
      { new: true }
    );
    if (!seller) return res.status(404).json({ error: 'Seller not found' });
    
    // Also ensure user role is confirmed as SELLER
    if (seller.userId) {
      await User.findByIdAndUpdate(seller.userId, { role: 'SELLER' });
    }

    res.json({ message: 'Seller approved successfully', seller: { ...seller.toObject(), id: seller._id.toString() } });
  } catch(e) {
    res.status(500).json({ error: 'Failed to approve seller' });
  }
});

router.post('/api/admin/sellers/reject/:id', async (req, res) => {
  try {
    const adminId = (req as any).user?.id;
    const { reason, comment } = req.body;
    const finalReason = reason || comment || 'Application rejected by administrator.';

    const seller = await Seller.findByIdAndUpdate(
      req.params.id, 
      { 
        verificationStatus: 'Rejected',
        adminApprovalStatus: 'REJECTED',
        isApproved: false,
        rejectionReason: finalReason,
        reviewedBy: adminId === 'admin' ? undefined : adminId,
        reviewedAt: new Date()
      },
      { new: true }
    );
    if (!seller) return res.status(404).json({ error: 'Seller not found' });
    res.json({ message: 'Seller rejected', seller: { ...seller.toObject(), id: seller._id.toString() } });
  } catch(e) {
    res.status(500).json({ error: 'Failed to reject seller' });
  }
});

router.get('/api/admin/stats', async (req, res) => {
  try {
    const { Product } = await import('../models/Product.js');

    const [
      customersCount,
      sellersCount,
      pendingSellersCount,
      deliveryPartnersCount,
      productsCount,
      orders,
      activeFees,
      adminRevs
    ] = await Promise.all([
      User.countDocuments({ role: 'CUSTOMER' }),
      Seller.countDocuments({ adminApprovalStatus: 'APPROVED' }),
      Seller.countDocuments({ adminApprovalStatus: 'PENDING' }),
      DeliveryPartner.countDocuments({ verificationStatus: 'APPROVED' }),
      Product.countDocuments(),
      Order.find({
        $or: [{ paymentMethod: 'COD' }, { paymentStatus: { $in: ['Completed', 'Refunded', 'Partially Refunded'] } }]
      }).lean(),
      SellerServiceFee.find({ status: { $ne: 'REVERSED' } }).lean(),
      AdminRevenue.find({ status: { $ne: 'REVERSED' } }).lean()
    ]);

    const platformRevenue = roundCurrency(
      activeFees.reduce((acc: number, f: any) => acc + (f.serviceFeeAmount || 0), 0)
    );
    const adminRevenueShare = roundCurrency(
      adminRevs.reduce((acc: number, r: any) => acc + (r.adminShareAmount || 0), 0)
    );

    res.json({
      customersCount,
      sellersCount,
      pendingSellersCount,
      deliveryPartnersCount,
      productsCount,
      ordersCount: orders.length,
      platformRevenue,
      adminRevenueShare,
      commissionRate: 0
    });
  } catch(e) {
    res.status(500).json({ error: 'Failed to fetch admin stats' });
  }
});

// GET all orders with 0% commission, Seller Service Fee, Admin Revenue, COD & Settlement audit details
router.get('/api/admin/orders', async (req, res) => {
  try {
    const [orders, serviceFees, adminRevenues, payouts, dpPayouts, payments] = await Promise.all([
      Order.find({
        $or: [
          { paymentMethod: 'COD' },
          { paymentMethod: { $exists: false } },
          { paymentStatus: { $in: ['Completed', 'Failed', 'Refunded', 'Partially Refunded'] } }
        ]
      })
        .populate('customerId', 'name email phone')
        .populate('sellerId', 'businessName name storeName phone razorpayAccountId settlementEligible')
        .populate('deliveryPartnerId', 'fullName phone vehicleNumber')
        .populate('products.productId', 'productName name')
        .sort({ createdAt: -1 })
        .lean(),
      SellerServiceFee.find({}).lean(),
      AdminRevenue.find({}).lean(),
      Payout.find({}).lean(),
      DeliveryPartnerPayout.find({}).lean(),
      Payment.find({}).lean()
    ]);

    const feeByOrder = new Map(serviceFees.map((f: any) => [f.orderId.toString(), f]));
    const revByOrder = new Map(adminRevenues.map((r: any) => [r.orderId.toString(), r]));
    const payoutByOrder = new Map(payouts.map((p: any) => [p.orderId.toString(), p]));
    const dpPayoutByOrder = new Map(dpPayouts.map((p: any) => [p.orderId.toString(), p]));
    const paymentByOrder = new Map(payments.map((p: any) => [p.orderId.toString(), p]));

    const mapped = orders.map((o: any) => {
      let status = 'CONFIRMED';
      if (o.orderStatus === 'Pending') status = 'PENDING';
      else if (o.orderStatus === 'Preparing') status = 'PREPARING';
      else if (o.orderStatus === 'Ready for Pickup') status = 'READY';
      else if (o.orderStatus === 'Delivery Partner Assigned') status = 'DELIVERY_ASSIGNED';
      else if (o.orderStatus === 'Out for Delivery') status = 'OUT_FOR_DELIVERY';
      else if (o.orderStatus === 'Delivered' || o.orderStatus === 'Picked Up') status = 'DELIVERED';
      else if (o.orderStatus === 'Returned') status = 'RETURNED';
      else if (o.orderStatus === 'Delivery Failed') status = 'DELIVERY_FAILED';
      else if (o.orderStatus === 'Cancelled') status = 'CANCELLED';

      const oid = o._id.toString();
      const fee: any = feeByOrder.get(oid);
      const rev: any = revByOrder.get(oid);
      const payout: any = payoutByOrder.get(oid);
      const dpPayout: any = dpPayoutByOrder.get(oid);
      const payment: any = paymentByOrder.get(oid);

      const customerName = o.customerId?.name || o.customerId?.email || 'Walk-in Customer';
      const sellerName = o.sellerId?.businessName || o.sellerId?.storeName || o.sellerId?.name || 'Local Kitchen';

      const productSubtotal = fee?.productSubtotal ?? o.productSubtotal ?? o.totalAmount ?? 0;
      const deliveryCharge = o.deliveryCharge ?? 0;
      const taxAmount = o.taxAmount ?? 0;
      const sellerServiceFee = fee?.serviceFeeAmount ?? o.sellerServiceFee ?? 0;
      const adminRevenueShare = rev?.adminShareAmount ?? o.adminRevenueShare ?? 0;
      const craffleRemainingRevenue = rev?.craffleRemainingRevenue ?? o.craffleRemainingRevenue ?? 0;
      const sellerEarnings = fee?.sellerNetEarnings ?? o.sellerEarnings ?? Math.max(0, productSubtotal - sellerServiceFee);

      return {
        id: oid,
        customerId: o.customerId?._id?.toString() || '',
        customerName,
        sellerId: o.sellerId?._id?.toString() || '',
        sellerName,
        sellerRazorpayAccountId: o.sellerId?.razorpayAccountId || '',
        sellerEligible: o.sellerId?.settlementEligible !== false,
        deliveryPartnerId: o.deliveryPartnerId?._id?.toString() || o.deliveryPartnerId?.toString() || '',
        deliveryPartnerName: o.deliveryPartnerId?.fullName || '',
        deliveryPartnerPhone: o.deliveryPartnerId?.phone || '',
        items: (o.products || []).map((p: any) => ({
          productId: p.productId?._id?.toString() || '',
          name: p.productId?.productName || p.productId?.name || 'Item',
          price: p.price || 0,
          quantity: p.quantity || 1
        })),
        productSubtotal,
        deliveryCharge,
        taxAmount,
        total: o.totalAmount || 0,
        commissionRate: 0,
        commissionAmount: 0,
        sellerServiceFee,
        serviceFeeStatus: fee?.status || 'NONE',
        serviceFeeCollectionMode: fee?.collectionMode || 'NONE',
        adminRevenueShare,
        craffleRemainingRevenue,
        deliveryPartnerPayout: o.deliveryPartnerPayout || 0,
        deliveryPayoutStatus: dpPayout?.status || (o.fulfillmentMethod === 'SELF_PICKUP' ? 'N/A' : 'Not Eligible'),
        sellerEarnings,
        commissionStatus: fee?.status || (o.paymentStatus === 'Completed' ? 'ACTIVE' : 'NONE'),
        paymentMethod: o.paymentMethod || 'RAZORPAY',
        paymentStatus: o.paymentStatus || payment?.paymentStatus || 'Pending',
        codStatus: o.codStatus || 'N/A',
        settlementStatus: o.settlementStatus || 'Not Eligible',
        razorpayPaymentId: payment?.razorpayPaymentId || o.paymentId || '',
        razorpayOrderId: payment?.razorpayOrderId || o.razorpayOrderId || '',
        refundStatus: o.refundStatus || 'NONE',
        refundId: o.refundId || payment?.refundId || '',
        refundAmount: o.refundAmount || payment?.refundAmount || 0,
        payoutId: payout?._id?.toString() || '',
        payoutStatus: payout?.status || o.settlementStatus || 'Not Eligible',
        payoutTransferId: payout?.razorpayTransferId || payout?.utr || '',
        payoutFailureReason: payout?.failureReason || '',
        status,
        orderStatus: o.orderStatus,
        returnStatus: o.returnStatus || 'NONE',
        fulfillmentMethod: o.fulfillmentMethod || 'DELIVERY',
        address: o.address || '',
        phone: o.phone || '',
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : new Date().toISOString()
      };
    });

    res.json(mapped);
  } catch (e) {
    res.status(500).json({ error: 'Failed to fetch admin orders' });
  }
});

// ==========================================
// ADMIN FEE CONFIG, FINANCE, DELIVERY, COD & REFUND ENDPOINTS
// ==========================================

router.get('/api/admin/fee-config', async (_req, res) => {
  try {
    const config = await getFeeConfig();
    res.json({
      config,
      providerEligibility: getProviderEligibilitySummary()
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch fee config' });
  }
});

router.put('/api/admin/fee-config', async (req: AuthenticatedRequest, res) => {
  try {
    const result = await updateFeeConfig({
      ...req.body,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorEmail: (req.user as any)?.email
    });

    res.json({
      message: 'Seller service fee & delivery configuration saved (Product sales commission remains 0%)',
      ...result
    });
  } catch (e: any) {
    const status = e.message?.includes('0%') || e.message?.includes('between') || e.message?.includes('must be') ? 400 : 500;
    res.status(status).json({ error: e.message || 'Failed to update fee config' });
  }
});

router.get('/api/admin/commission/config', async (_req, res) => {
  try {
    const config = await getFeeConfig();
    res.json({
      config: { ...config, commissionRate: 0 },
      providerEligibility: getProviderEligibilitySummary()
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch fee config' });
  }
});

router.put('/api/admin/commission/config', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.body.commissionRate !== undefined && Number(req.body.commissionRate) !== 0) {
      return res.status(400).json({
        error: 'Product sales commission is locked at 0% under Craffle business rules. Configure seller service fees via /api/admin/fee-config.'
      });
    }
    const result = await updateFeeConfig({
      ...req.body,
      productSalesCommissionRate: 0,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorEmail: (req.user as any)?.email
    });
    res.json({
      message: 'Fee configuration updated (0% product sales commission)',
      config: { ...result.config, commissionRate: 0 },
      previousConfig: result.previousConfig
    });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to update fee config' });
  }
});

async function buildAdminFinanceSummary() {
  const [
    config,
    serviceFees,
    adminRevs,
    payouts,
    dpPayouts,
    codCollections,
    codRemittances,
    orders
  ] = await Promise.all([
    getFeeConfig(),
    SellerServiceFee.find({}).lean(),
    AdminRevenue.find({}).lean(),
    Payout.find({}).lean(),
    DeliveryPartnerPayout.find({}).lean(),
    CodCollection.find({}).lean(),
    CodRemittance.find({}).lean(),
    Order.find({}).lean()
  ]);

  const paidOrCompletedOrders = orders.filter(
    (o: any) =>
      o.paymentStatus === 'Completed' &&
      o.orderStatus !== 'Cancelled' &&
      o.refundStatus !== 'REFUNDED'
  );

  const completedFulfilledOrders = paidOrCompletedOrders.filter(
    (o: any) => o.orderStatus === 'Delivered' || o.orderStatus === 'Picked Up'
  );

  const totalProductSales = roundCurrency(
    paidOrCompletedOrders.reduce((sum: number, o: any) => sum + (o.productSubtotal || o.totalAmount || 0), 0)
  );
  const totalCompletedSales = roundCurrency(
    completedFulfilledOrders.reduce((sum: number, o: any) => sum + (o.productSubtotal || o.totalAmount || 0), 0)
  );

  const nonReversedFees = serviceFees.filter((f: any) => f.status !== 'REVERSED');
  const reversedFees = serviceFees.filter((f: any) => f.status === 'REVERSED');

  const totalSellerServiceFees = roundCurrency(
    nonReversedFees.reduce((sum: number, f: any) => sum + (f.serviceFeeAmount || 0), 0)
  );
  const totalSellerEarnings = roundCurrency(
    nonReversedFees.reduce((sum: number, f: any) => sum + (f.sellerNetEarnings || 0), 0)
  );

  const activeAdminRevs = adminRevs.filter((r: any) => r.status !== 'REVERSED');
  const adminRevenueShare = roundCurrency(
    activeAdminRevs.reduce((sum: number, r: any) => sum + (r.adminShareAmount || 0), 0)
  );
  const crafflePlatformRevenue = roundCurrency(
    activeAdminRevs.reduce((sum: number, r: any) => sum + (r.craffleRemainingRevenue || 0), 0)
  );

  const totalDeliveryFeesCollected = roundCurrency(
    paidOrCompletedOrders
      .filter((o: any) => o.fulfillmentMethod === 'DELIVERY')
      .reduce((sum: number, o: any) => sum + (o.deliveryCharge || 0), 0)
  );

  const groupRows = (rows: any[], status: string) => {
    const matching = rows.filter((p: any) => p.status === status);
    return {
      count: matching.length,
      amount: roundCurrency(matching.reduce((s: number, p: any) => s + (p.amount || 0), 0))
    };
  };

  const pendingSeller = groupRows(payouts, 'Pending');
  const processingSeller = groupRows(payouts, 'Processing');
  const paidSeller = groupRows(payouts, 'Paid');
  const failedSeller = groupRows(payouts, 'Failed');
  const reversedSeller = groupRows(payouts, 'Reversed');

  const pendingDp = groupRows(dpPayouts, 'Pending');
  const processingDp = groupRows(dpPayouts, 'Processing');
  const paidDp = groupRows(dpPayouts, 'Paid');
  const failedDp = groupRows(dpPayouts, 'Failed');
  const reversedDp = groupRows(dpPayouts, 'Reversed');

  const codCollectedDocs = codCollections.filter((c: any) =>
    ['Collected', 'Pending Remittance', 'Remitted', 'Reconciliation Pending', 'Reconciled'].includes(c.collectionStatus)
  );
  const codRemittedDocs = codRemittances.filter((r: any) => ['Reconciled', 'Reconciliation Pending', 'Remitted'].includes(r.status));
  const codPendingRecDocs = codCollections.filter(
    (c: any) =>
      ['Pending Remittance', 'Remitted', 'Reconciliation Pending', 'Mismatch', 'Failed'].includes(c.collectionStatus) ||
      (c.fulfillmentMethod === 'SELF_PICKUP' && c.sellerFeeSettlementStatus === 'Pending' && c.collectionStatus === 'Collected')
  );
  const codMismatchDocs = codRemittances.filter((r: any) => r.status === 'Mismatch' || r.status === 'Failed');

  const refundedOrders = orders.filter((o: any) => ['REFUNDED', 'PARTIALLY_REFUNDED'].includes(o.refundStatus));
  const totalRefundedAmount = roundCurrency(
    refundedOrders.reduce((sum: number, o: any) => sum + (o.refundAmount || 0), 0)
  );
  const totalReversedFees = roundCurrency(
    reversedFees.reduce((sum: number, f: any) => sum + (f.serviceFeeAmount || 0), 0)
  );

  return {
    productSalesCommissionRate: 0,
    currentCommissionRate: 0,
    feeConfig: config,
    totalProductSales,
    totalCompletedSales,
    completedOrdersCount: completedFulfilledOrders.length,
    totalPlatformCommission: 0,
    totalSellerServiceFees,
    adminRevenueShare: {
      total: adminRevenueShare,
      pending: roundCurrency(
        activeAdminRevs.filter((r: any) => r.status === 'PENDING_RECONCILIATION').reduce((s: number, r: any) => s + (r.adminShareAmount || 0), 0)
      ),
      reconciled: roundCurrency(
        activeAdminRevs.filter((r: any) => r.status === 'RECONCILED').reduce((s: number, r: any) => s + (r.adminShareAmount || 0), 0)
      ),
      distributed: roundCurrency(
        activeAdminRevs.filter((r: any) => r.status === 'DISTRIBUTED').reduce((s: number, r: any) => s + (r.adminShareAmount || 0), 0)
      )
    },
    crafflePlatformRevenue,
    totalDeliveryFeesCollected,
    totalSellerEarnings,
    deliveryPartnerPayable: {
      count: pendingDp.count + processingDp.count,
      amount: roundCurrency(pendingDp.amount + processingDp.amount)
    },
    deliveryPartnerPayouts: {
      pending: pendingDp,
      processing: processingDp,
      paid: paidDp,
      failed: failedDp,
      reversed: reversedDp
    },
    sellerPayable: {
      count: pendingSeller.count + processingSeller.count,
      amount: roundCurrency(pendingSeller.amount + processingSeller.amount)
    },
    pendingPayouts: pendingSeller,
    processingPayouts: processingSeller,
    completedPayouts: paidSeller,
    failedPayouts: failedSeller,
    reversedPayouts: reversedSeller,
    codCollected: {
      count: codCollectedDocs.length,
      amount: roundCurrency(codCollectedDocs.reduce((s: number, c: any) => s + (c.collectedAmount || 0), 0))
    },
    codRemitted: {
      count: codRemittedDocs.length,
      amount: roundCurrency(codRemittedDocs.reduce((s: number, r: any) => s + (r.remittedAmount || 0), 0))
    },
    codReconciliationPending: {
      count: codPendingRecDocs.length,
      amount: roundCurrency(codPendingRecDocs.reduce((s: number, c: any) => s + (c.collectedAmount || c.expectedAmount || 0), 0)),
      mismatchCount: codMismatchDocs.length
    },
    refundsAndReversals: {
      refundCount: refundedOrders.length,
      totalRefundedAmount,
      reversedCommissionCount: reversedFees.length,
      totalReversedCommission: totalReversedFees,
      totalReversedFees
    },
    providerEligibility: getProviderEligibilitySummary()
  };
}

router.get('/api/admin/finance/summary', async (_req, res) => {
  try {
    const summary = await buildAdminFinanceSummary();
    res.json(summary);
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to compute finance summary' });
  }
});

router.get('/api/admin/commission/summary', async (_req, res) => {
  try {
    const summary = await buildAdminFinanceSummary();
    res.json(summary);
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to compute finance summary' });
  }
});

router.get('/api/admin/revenue', async (_req, res) => {
  try {
    const rows = await AdminRevenue.find({})
      .populate('sellerId', 'businessName')
      .populate('orderId', 'orderStatus paymentMethod paymentStatus productSubtotal createdAt')
      .sort({ createdAt: -1 })
      .lean();
    res.json(
      rows.map((r: any) => ({
        id: r._id.toString(),
        orderId: r.orderId?._id?.toString() || r.orderId?.toString(),
        orderStatus: r.orderId?.orderStatus || '',
        paymentMethod: r.orderId?.paymentMethod || r.paymentMode,
        sellerName: r.sellerId?.businessName || 'Seller',
        totalServiceFee: r.totalServiceFee,
        adminSharePercentage: r.adminSharePercentage,
        adminShareAmount: r.adminShareAmount,
        craffleRemainingRevenue: r.craffleRemainingRevenue,
        status: r.status,
        reconciledAt: r.reconciledAt,
        distributedAt: r.distributedAt,
        distributionReference: r.distributionReference || '',
        createdAt: r.createdAt
      }))
    );
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch admin revenue ledger' });
  }
});

router.post('/api/admin/revenue/distribute', async (req: AuthenticatedRequest, res) => {
  try {
    const { reference, revenueIds } = req.body;
    if (!reference || !String(reference).trim()) {
      return res.status(400).json({ error: 'Distribution / withdrawal reference is required' });
    }
    const query: any = { status: 'RECONCILED' };
    if (Array.isArray(revenueIds) && revenueIds.length > 0) {
      query._id = { $in: revenueIds };
    }
    const matching = await AdminRevenue.find(query).lean();
    if (matching.length === 0) {
      return res.status(400).json({ error: 'No reconciled admin revenue records available to distribute' });
    }
    const totalAmount = roundCurrency(matching.reduce((s: number, r: any) => s + (r.adminShareAmount || 0), 0));

    await AdminRevenue.updateMany(
      { _id: { $in: matching.map((m: any) => m._id) } },
      {
        $set: {
          status: 'DISTRIBUTED',
          distributedAt: new Date(),
          distributionReference: String(reference).trim()
        }
      }
    );

    await recordLedgerEntry({
      entryId: `ledger_admin_dist_${Date.now()}`,
      eventType: 'ADMIN_REVENUE_DISTRIBUTED',
      debitParty: 'CRAFFLE_ADMIN_ALLOCATION',
      creditParty: 'ADMIN_BANK_ACCOUNT',
      amount: totalAmount,
      referenceId: String(reference).trim(),
      actorId: req.user!.id,
      actorRole: req.user!.role,
      note: `Distributed ${matching.length} reconciled admin revenue share record(s)`
    });

    res.json({
      message: `Marked ${matching.length} reconciled admin revenue records (₹${totalAmount}) as distributed`,
      count: matching.length,
      amount: totalAmount,
      reference: String(reference).trim()
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to distribute admin revenue' });
  }
});

// Delivery Partner management & assignment
router.get('/api/admin/delivery-partners', async (_req, res) => {
  try {
    const partners = await DeliveryPartner.find({})
      .populate('userId', 'name email phone')
      .sort({ createdAt: -1 })
      .lean();
    res.json(
      partners.map((p: any) => ({
        ...p,
        id: p._id.toString(),
        email: p.userId?.email || ''
      }))
    );
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch delivery partners' });
  }
});

router.post('/api/admin/delivery-partners/:id/approve', async (req: AuthenticatedRequest, res) => {
  try {
    const partner = await DeliveryPartner.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          verificationStatus: 'APPROVED',
          isActive: true,
          rejectionReason: '',
          reviewedBy: req.user!.id,
          reviewedAt: new Date()
        }
      },
      { new: true }
    );
    if (!partner) return res.status(404).json({ error: 'Delivery partner not found' });
    if (partner.userId) {
      await User.findByIdAndUpdate(partner.userId, { role: 'DELIVERY_PARTNER' });
    }
    res.json({ message: 'Delivery partner approved', partner: { ...partner.toObject(), id: partner._id.toString() } });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to approve delivery partner' });
  }
});

router.post('/api/admin/delivery-partners/:id/reject', async (req: AuthenticatedRequest, res) => {
  try {
    const partner = await DeliveryPartner.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          verificationStatus: 'REJECTED',
          isActive: false,
          rejectionReason: req.body?.reason || 'Rejected by administrator',
          reviewedBy: req.user!.id,
          reviewedAt: new Date()
        }
      },
      { new: true }
    );
    if (!partner) return res.status(404).json({ error: 'Delivery partner not found' });
    res.json({ message: 'Delivery partner rejected', partner: { ...partner.toObject(), id: partner._id.toString() } });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to reject delivery partner' });
  }
});

router.post('/api/admin/orders/:orderId/assign-delivery', async (req: AuthenticatedRequest, res) => {
  try {
    const { deliveryPartnerId } = req.body;
    if (!deliveryPartnerId) {
      return res.status(400).json({ error: 'deliveryPartnerId is required' });
    }
    const order = await assignDeliveryPartnerToOrder({
      orderId: req.params.orderId,
      deliveryPartnerId,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({ message: 'Delivery partner assigned', order });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to assign delivery partner' });
  }
});

// Delivery Partner Payouts
router.get('/api/admin/delivery-payouts', async (_req, res) => {
  try {
    const payouts = await DeliveryPartnerPayout.find({})
      .populate('deliveryPartnerId', 'fullName phone vehicleNumber bankName accountNumber maskedAccountNumber ifscCode')
      .populate('orderId', 'orderStatus paymentMethod paymentStatus deliveryCharge codStatus createdAt')
      .sort({ createdAt: -1 })
      .lean();
    res.json(
      payouts.map((p: any) => ({
        id: p._id.toString(),
        orderId: p.orderId?._id?.toString() || p.orderId?.toString(),
        orderStatus: p.orderId?.orderStatus || '',
        paymentMethod: p.orderId?.paymentMethod || '',
        codStatus: p.orderId?.codStatus || '',
        deliveryPartnerId: p.deliveryPartnerId?._id?.toString() || p.deliveryPartnerId?.toString(),
        partnerName: p.deliveryPartnerId?.fullName || 'Partner',
        partnerPhone: p.deliveryPartnerId?.phone || '',
        bankSummary: p.deliveryPartnerId?.bankName
          ? `${p.deliveryPartnerId.bankName} ${p.deliveryPartnerId.maskedAccountNumber || ''}`
          : '',
        distanceKm: p.distanceKm || 0,
        payoutMode: p.payoutMode,
        amount: p.amount,
        status: p.status,
        provider: p.provider,
        utr: p.utr || '',
        failureReason: p.failureReason || '',
        paidAt: p.paidAt,
        createdAt: p.createdAt
      }))
    );
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch delivery partner payouts' });
  }
});

router.post('/api/admin/delivery-payouts/:id/mark-paid', async (req: AuthenticatedRequest, res) => {
  try {
    const { utr, note } = req.body;
    const payout = await markDeliveryPayoutPaid({
      deliveryPayoutId: req.params.id,
      utr,
      note,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({ message: 'Delivery partner payout marked Paid', payout });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to settle delivery payout' });
  }
});

// COD Remittances & Reconciliation
router.get('/api/admin/cod/remittances', async (_req, res) => {
  try {
    const [remittances, collections] = await Promise.all([
      CodRemittance.find({})
        .populate('deliveryPartnerId', 'fullName phone vehicleNumber')
        .sort({ createdAt: -1 })
        .lean(),
      CodCollection.find({})
        .populate('deliveryPartnerId', 'fullName phone')
        .populate('sellerId', 'businessName')
        .populate('orderId', 'orderStatus fulfillmentMethod sellerServiceFee totalAmount createdAt')
        .sort({ createdAt: -1 })
        .lean()
    ]);

    res.json({
      remittances: remittances.map((r: any) => ({
        id: r._id.toString(),
        deliveryPartnerId: r.deliveryPartnerId?._id?.toString() || '',
        partnerName: r.deliveryPartnerId?.fullName || 'Partner',
        orderIds: (r.orderIds || []).map((id: any) => id.toString()),
        expectedTotalAmount: r.expectedTotalAmount,
        remittedAmount: r.remittedAmount,
        mismatchAmount: r.mismatchAmount || 0,
        mismatchReason: r.mismatchReason || '',
        remittanceReference: r.remittanceReference,
        remittanceMode: r.remittanceMode,
        status: r.status,
        remittedAt: r.remittedAt,
        verifiedAt: r.verifiedAt
      })),
      collections: collections.map((c: any) => ({
        id: c._id.toString(),
        orderId: c.orderId?._id?.toString() || c.orderId?.toString(),
        orderStatus: c.orderId?.orderStatus || '',
        fulfillmentMethod: c.fulfillmentMethod,
        sellerName: c.sellerId?.businessName || 'Seller',
        partnerName: c.deliveryPartnerId?.fullName || '',
        expectedAmount: c.expectedAmount,
        collectedAmount: c.collectedAmount,
        sellerServiceFee: c.orderId?.sellerServiceFee || 0,
        collectionStatus: c.collectionStatus,
        sellerFeeSettlementStatus: c.sellerFeeSettlementStatus,
        collectionProof: c.collectionProof || '',
        collectedAt: c.collectedAt,
        reconciliationMismatchAmount: c.reconciliationMismatchAmount || 0,
        reconciliationNote: c.reconciliationNote || '',
        reconciledAt: c.reconciledAt
      }))
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch COD records' });
  }
});

router.post('/api/admin/cod/remittances/:id/reconcile', async (req: AuthenticatedRequest, res) => {
  try {
    const { approved = true, note } = req.body;
    const result = await reconcileCodRemittance({
      remittanceId: req.params.id,
      approved: Boolean(approved),
      note,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({
      message: result.reconciled
        ? 'COD remittance reconciled; seller & delivery payouts unlocked'
        : result.reason || 'COD remittance flagged',
      ...result
    });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to reconcile COD remittance' });
  }
});

router.post('/api/admin/cod/self-pickup/:orderId/reconcile', async (req: AuthenticatedRequest, res) => {
  try {
    const { reference } = req.body;
    const result = await reconcileCodSelfPickupFee({
      orderId: req.params.orderId,
      reference,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({ message: 'COD self-pickup service fee reconciled', ...result });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to reconcile COD self-pickup fee' });
  }
});

router.put('/api/admin/sellers/:sellerId/settlement-eligibility', async (req: AuthenticatedRequest, res) => {
  try {
    const { settlementEligible, payoutHoldReason } = req.body;
    const seller = await Seller.findByIdAndUpdate(
      req.params.sellerId,
      {
        $set: {
          settlementEligible: Boolean(settlementEligible),
          payoutHoldReason: settlementEligible ? '' : (payoutHoldReason || 'Held pending KYC / dispute review')
        }
      },
      { new: true }
    );
    if (!seller) return res.status(404).json({ error: 'Seller not found' });

    await recordLedgerEntry({
      entryId: `ledger_seller_elig_${seller._id.toString()}_${Date.now()}`,
      sellerId: seller._id,
      eventType: 'SELLER_SETTLEMENT_ELIGIBILITY_UPDATED',
      debitParty: 'SYSTEM',
      creditParty: `SELLER:${seller._id.toString()}`,
      amount: 0,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      note: seller.settlementEligible ? 'Seller settlement eligibility enabled' : `Hold: ${seller.payoutHoldReason}`
    });

    res.json({ message: 'Seller settlement eligibility updated', seller: { ...seller.toObject(), id: seller._id.toString() } });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to update seller settlement eligibility' });
  }
});

router.get('/api/admin/ledger', async (req, res) => {
  try {
    const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 100));
    const entries = await FinancialLedger.find({}).sort({ createdAt: -1 }).limit(limit).lean();
    res.json(entries.map((e: any) => ({ ...e, id: e._id.toString() })));
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch financial ledger' });
  }
});

router.get('/api/admin/commission/audit', async (req, res) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const logs = await CommissionAudit.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json(logs.map((l: any) => ({ ...l, id: l._id.toString() })));
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch audit trail' });
  }
});

router.get('/api/admin/payouts', async (_req, res) => {
  try {
    const payouts = await Payout.find({})
      .populate('sellerId', 'businessName bankName bankDetails razorpayAccountId razorpayAccountStatus settlementEligible payoutHoldReason')
      .populate('orderId', 'orderStatus paymentMethod paymentStatus totalAmount productSubtotal codStatus createdAt')
      .sort({ createdAt: -1 })
      .lean();

    res.json(
      payouts.map((p: any) => ({
        id: p._id.toString(),
        orderId: p.orderId?._id?.toString() || p.orderId?.toString(),
        orderStatus: p.orderId?.orderStatus,
        paymentMethod: p.orderId?.paymentMethod || 'RAZORPAY',
        paymentStatus: p.orderId?.paymentStatus,
        codStatus: p.orderId?.codStatus || '',
        sellerId: p.sellerId?._id?.toString() || p.sellerId?.toString(),
        sellerName: p.sellerId?.businessName || 'Seller',
        sellerEligible: p.sellerId?.settlementEligible !== false,
        sellerRazorpayAccountId: p.sellerId?.razorpayAccountId || p.razorpayAccountId || '',
        sellerBankInfo: p.sellerId?.bankName ? `${p.sellerId.bankName} (${p.sellerId.bankDetails || ''})` : p.sellerId?.bankDetails || '',
        productSubtotal: p.productSubtotal,
        commissionRate: 0,
        commissionAmount: 0,
        serviceFeeDeducted: p.serviceFeeDeducted || p.commissionAmount || 0,
        codSelfPickupFeeRecovered: p.codSelfPickupFeeRecovered || 0,
        refundAdjustment: p.refundAdjustment || 0,
        amount: p.amount,
        status: p.status,
        provider: p.provider,
        razorpayPaymentId: p.razorpayPaymentId || '',
        razorpayOrderId: p.razorpayOrderId || '',
        razorpayTransferId: p.razorpayTransferId || '',
        settlementId: p.settlementId || '',
        utr: p.utr || '',
        failureReason: p.failureReason || '',
        eligibleAt: p.eligibleAt,
        paidAt: p.paidAt,
        auditTrail: p.auditTrail || [],
        createdAt: p.createdAt
      }))
    );
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to fetch payouts' });
  }
});

router.post('/api/admin/payouts/:payoutId/process', async (req: AuthenticatedRequest, res) => {
  try {
    const result = await processPayoutViaRazorpayRoute(req.params.payoutId, {
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({ message: 'Payout processed via Razorpay Route', ...result });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to process payout via Razorpay Route' });
  }
});

router.post('/api/admin/payouts/:payoutId/mark-paid', async (req: AuthenticatedRequest, res) => {
  try {
    const { utr, note } = req.body;
    const payout = await markPayoutManuallyPaid({
      payoutId: req.params.payoutId,
      utr,
      note,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({ message: 'Payout marked Paid and seller notified', payout });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to mark payout as Paid' });
  }
});

router.post('/api/admin/payments/refund/:orderId', async (req: AuthenticatedRequest, res) => {
  try {
    const reason = req.body?.reason || 'Refund / adjustment initiated by administrator';
    const outcomeType = req.body?.outcomeType || 'CANCELLED';
    const requestedRefundAmount =
      req.body?.requestedRefundAmount !== undefined && req.body?.requestedRefundAmount !== ''
        ? Number(req.body.requestedRefundAmount)
        : undefined;

    const result = await processOrderCancellationAndRefund({
      orderId: req.params.orderId,
      reason,
      outcomeType,
      requestedRefundAmount,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.json({ message: 'Order refund / ledger reversal processed', ...result });
  } catch (e: any) {
    res.status(400).json({ error: e.message || 'Failed to process refund' });
  }
});

router.put('/api/admin/sellers/:sellerId/route-account', async (req: AuthenticatedRequest, res) => {
  try {
    const { razorpayAccountId, razorpayAccountStatus } = req.body;
    const cleanId = String(razorpayAccountId || '').trim();
    if (cleanId && !/^acc_[A-Za-z0-9]{14}$/.test(cleanId)) {
      return res.status(400).json({ error: 'Razorpay Route account ID must match format acc_XXXXXXXXXXXXXX (18 chars)' });
    }

    const seller = await Seller.findByIdAndUpdate(
      req.params.sellerId,
      {
        $set: {
          razorpayAccountId: cleanId,
          razorpayAccountStatus: cleanId ? (razorpayAccountStatus || 'ACTIVE') : 'NOT_LINKED'
        }
      },
      { new: true }
    );
    if (!seller) return res.status(404).json({ error: 'Seller not found' });

    await CommissionAudit.create({
      entityType: 'PAYOUT',
      entityId: seller._id.toString(),
      action: 'SELLER_ROUTE_ACCOUNT_UPDATED',
      newValue: { razorpayAccountId: cleanId, razorpayAccountStatus: seller.razorpayAccountStatus },
      actorId: req.user!.id,
      actorRole: req.user!.role,
      reason: 'Admin updated seller Razorpay Route linked account ID'
    });

    res.json({ message: 'Seller Razorpay Route account updated', seller: { ...seller.toObject(), id: seller._id.toString() } });
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Failed to update seller Route account' });
  }
});

// GET all support tickets for Helpdesk routing
router.get('/api/admin/tickets', async (req, res) => {
  try {
    const { SupportTicket } = await import('../models/SupportTicket.js');
    let tickets = await SupportTicket.find({}).sort({ createdAt: -1 }).lean();

    // If no tickets exist, seed initial sample tickets so Helpdesk is populated
    if (tickets.length === 0) {
      await SupportTicket.create([
        {
          senderId: 'demo-cust-1',
          senderName: 'Ananya Sharma',
          senderRole: 'CUSTOMER',
          subject: 'Late delivery query for order #1042',
          message: 'Hello Craffle team, my homemade ghee roast package has not arrived yet. Could you check the delivery status?',
          status: 'OPEN',
          replies: []
        },
        {
          senderId: 'demo-seller-1',
          senderName: "Priya's Organic Kitchen",
          senderRole: 'SELLER',
          subject: 'Question regarding weekly payout settlement',
          message: 'Hi Support, could you please verify when the net 90% payout for batch #89 is disbursed to our bank?',
          status: 'RESOLVED',
          replies: [
            {
              senderId: 'admin',
              senderName: 'Craffle Head Admin',
              senderRole: 'ADMIN',
              message: 'Hello Priya, settlements are processed every Tuesday morning directly to your verified IFSC account.',
              createdAt: new Date()
            }
          ]
        }
      ]);
      tickets = await SupportTicket.find({}).sort({ createdAt: -1 }).lean();
    }

    res.json(tickets.map((t: any) => ({
      id: t._id.toString(),
      senderId: t.senderId,
      senderName: t.senderName,
      senderRole: t.senderRole,
      subject: t.subject,
      message: t.message,
      status: t.status,
      replies: (t.replies || []).map((r: any) => ({
        id: r._id ? r._id.toString() : (r.id || ''),
        senderId: r.senderId,
        senderName: r.senderName,
        senderRole: r.senderRole,
        message: r.message,
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
      })),
      createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString()
    })));
  } catch (e) {
    res.status(500).json({ error: 'Failed to fetch admin tickets' });
  }
});

// Toggle status of a support ticket (OPEN / RESOLVED)
router.post('/api/admin/tickets/:id/status', async (req, res) => {
  try {
    const { SupportTicket } = await import('../models/SupportTicket.js');
    const { status } = req.body;
    const nextStatus = status === 'RESOLVED' ? 'RESOLVED' : 'OPEN';

    const ticket = await SupportTicket.findByIdAndUpdate(
      req.params.id,
      { status: nextStatus },
      { new: true }
    );

    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    res.json({
      message: 'Status updated',
      ticket: {
        ...ticket.toObject(),
        id: ticket._id.toString(),
        replies: (ticket.replies || []).map((r: any) => ({
          id: r._id.toString(),
          senderId: r.senderId,
          senderName: r.senderName,
          senderRole: r.senderRole,
          message: r.message,
          createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString()
        }))
      }
    });
  } catch (e) {
    res.status(500).json({ error: 'Failed to update ticket status' });
  }
});

export default router;
