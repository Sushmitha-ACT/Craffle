import express from 'express';
import { DeliveryPartner } from '../models/DeliveryPartner.js';
import { DeliveryPartnerPayout } from '../models/DeliveryPartnerPayout.js';
import { CodCollection, CodRemittance } from '../models/CodRecord.js';
import { Order } from '../models/Order.js';
import { User } from '../models/User.js';
import { Notification } from '../models/Notification.js';
import { authMiddleware, AuthenticatedRequest } from '../middleware/auth.js';
import {
  recordCodDeliveryCollection,
  submitCodRemittance
} from '../services/codService.js';
import { createEligiblePayoutOnFulfillment } from '../services/payoutService.js';
import { processOrderCancellationAndRefund } from '../services/paymentLifecycleService.js';
import { roundCurrency } from '../services/commissionService.js';

const router = express.Router();

// Register or submit Delivery Partner onboarding profile
router.post('/api/delivery-partners/register', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const {
      fullName,
      phone,
      vehicleType = 'BIKE',
      vehicleNumber = '',
      city = 'Chennai',
      bankName = '',
      bankAccount = '',
      ifsc = '',
      razorpayAccountId = ''
    } = req.body;

    if (!fullName || !phone) {
      return res.status(400).json({ error: 'Full name and phone number are required' });
    }

    const user: any = await User.findById(req.user!.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const existing = await DeliveryPartner.findOne({ userId: user._id });
    if (existing && existing.verificationStatus === 'APPROVED') {
      return res.status(400).json({ error: 'Delivery partner account is already approved' });
    }
    if (existing && existing.verificationStatus === 'PENDING') {
      return res.status(400).json({ error: 'Delivery partner application is already pending review', deliveryPartner: existing });
    }
    if (existing && existing.verificationStatus === 'REJECTED') {
      await DeliveryPartner.deleteOne({ _id: existing._id });
    }

    const cleanBank = String(bankAccount || '').trim();
    const maskedBank = cleanBank ? `XXXX${cleanBank.slice(-4)} | ${ifsc || 'IFSC'}` : '';
    const cleanRzp = String(razorpayAccountId || '').trim();

    const partner = await DeliveryPartner.create({
      userId: user._id,
      fullName: String(fullName).trim(),
      phone: String(phone).trim(),
      vehicleType,
      vehicleNumber,
      city,
      bankName,
      bankAccountMasked: maskedBank,
      ifsc,
      bankVerified: Boolean(cleanBank && ifsc),
      razorpayAccountId: cleanRzp || undefined,
      razorpayAccountStatus: cleanRzp ? 'ACTIVE' : 'NOT_LINKED',
      verificationStatus: 'PENDING',
      isActive: true
    });

    await User.updateOne({ _id: user._id }, { $set: { role: 'DELIVERY_PARTNER' } });

    const admins = await User.find({ role: 'ADMIN' }).lean();
    for (const admin of admins) {
      await Notification.create({
        userId: admin._id,
        title: '🛵 New Delivery Partner Application',
        message: `${fullName} applied as a delivery partner in ${city}.`
      });
    }

    res.status(201).json({
      message: 'Delivery partner application submitted for admin verification',
      deliveryPartner: { ...partner.toObject(), id: partner._id.toString() }
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to register delivery partner' });
  }
});

// Get authenticated delivery partner profile & status
router.get('/api/delivery-partners/me', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const partner: any = await DeliveryPartner.findOne({ userId: req.user!.id }).lean();
    if (!partner) return res.status(404).json({ error: 'Delivery partner profile not found' });
    res.json({ ...partner, id: partner._id.toString() });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch delivery partner profile' });
  }
});

// Helper middleware to resolve approved delivery partner
async function requireApprovedDeliveryPartner(req: AuthenticatedRequest, res: any, next: any) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  const partner: any = await DeliveryPartner.findOne({ userId: req.user.id });
  if (!partner) return res.status(404).json({ error: 'Delivery partner profile not found' });
  if (partner.verificationStatus !== 'APPROVED') {
    return res.status(403).json({ error: `Delivery partner account is ${partner.verificationStatus}` });
  }
  (req as any).deliveryPartner = partner;
  next();
}

// Get assigned deliveries & COD collection statuses for this delivery partner
router.get('/api/delivery-partners/orders', authMiddleware, requireApprovedDeliveryPartner, async (req: AuthenticatedRequest, res) => {
  try {
    const partner = (req as any).deliveryPartner;
    const orders: any[] = await Order.find({
      deliveryPartnerId: partner._id,
      fulfillmentMethod: 'DELIVERY'
    })
      .populate('customerId', 'name phone')
      .populate('sellerId', 'businessName address phone')
      .sort({ createdAt: -1 })
      .lean();

    const orderIds = orders.map((o) => o._id);
    const [codRecords, dpPayouts] = await Promise.all([
      CodCollection.find({ orderId: { $in: orderIds } }).lean(),
      DeliveryPartnerPayout.find({ orderId: { $in: orderIds } }).lean()
    ]);

    const codMap = new Map(codRecords.map((c: any) => [c.orderId.toString(), c]));
    const payoutMap = new Map(dpPayouts.map((p: any) => [p.orderId.toString(), p]));

    res.json(
      orders.map((o: any) => {
        const oid = o._id.toString();
        const cod: any = codMap.get(oid);
        const dp: any = payoutMap.get(oid);
        return {
          id: oid,
          orderStatus: o.orderStatus,
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus,
          totalAmount: o.totalAmount,
          deliveryCharge: o.deliveryCharge,
          deliveryPartnerPayout: o.deliveryPartnerPayout,
          distanceKm: o.distanceKm || 0,
          address: o.address,
          phone: o.phone,
          customerName: o.customerId?.name || 'Customer',
          sellerName: o.sellerId?.businessName || 'Seller',
          sellerAddress: o.sellerId?.address || '',
          codStatus: cod?.collectionStatus || o.codStatus || 'NONE',
          collectedAmount: cod?.collectedAmount || 0,
          payoutStatus: dp?.status || 'Not Eligible',
          payoutUtr: dp?.utr || dp?.razorpayTransferId || '',
          createdAt: o.createdAt
        };
      })
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch assigned deliveries' });
  }
});

// Mark delivery Out for Delivery or Delivered (for prepaid online orders)
router.post('/api/delivery-partners/orders/:orderId/status', authMiddleware, requireApprovedDeliveryPartner, async (req: AuthenticatedRequest, res) => {
  try {
    const partner = (req as any).deliveryPartner;
    const { status, reason, collectedAmount, collectionProof } = req.body;
    const order: any = await Order.findById(req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.deliveryPartnerId?.toString() !== partner._id.toString()) {
      return res.status(403).json({ error: 'Forbidden: order is not assigned to you' });
    }
    if (order.fulfillmentMethod !== 'DELIVERY') {
      return res.status(400).json({ error: 'Self-pickup orders cannot be updated by delivery partners' });
    }

    if (status === 'DELIVERED') {
      if (order.paymentMethod === 'COD') {
        const result = await recordCodDeliveryCollection({
          orderId: order._id.toString(),
          deliveryPartnerId: partner._id.toString(),
          collectedAmount: Number(collectedAmount ?? order.totalAmount),
          collectionProof: collectionProof || 'COD cash collected on delivery',
          actorId: req.user!.id,
          actorRole: req.user!.role
        });
        return res.json({ message: 'COD collected and delivery completed; pending remittance to Craffle', ...result });
      }

      if (order.paymentStatus !== 'Completed') {
        return res.status(400).json({ error: 'Cannot complete prepaid delivery before payment verification' });
      }

      await Order.findByIdAndUpdate(order._id, {
        $set: { orderStatus: 'Delivered', deliveredAt: new Date() }
      });

      const payoutRes = await createEligiblePayoutOnFulfillment({
        orderId: order._id,
        actorId: req.user!.id,
        actorRole: req.user!.role
      });

      return res.json({ message: 'Order delivered; seller & delivery partner payouts evaluated', ...payoutRes });
    }

    if (status === 'OUT_FOR_DELIVERY') {
      const updated = await Order.findByIdAndUpdate(
        order._id,
        { $set: { orderStatus: 'Out for Delivery' } },
        { new: true }
      );
      return res.json({ message: 'Order marked Out for Delivery', order: updated });
    }

    if (status === 'DELIVERY_FAILED' || status === 'COD_REFUSED') {
      const result = await processOrderCancellationAndRefund({
        orderId: order._id.toString(),
        reason: reason || (status === 'COD_REFUSED' ? 'Customer refused COD delivery' : 'Delivery attempt failed'),
        outcomeType: status === 'COD_REFUSED' ? 'COD_REFUSED' : 'DELIVERY_FAILED',
        actorId: req.user!.id,
        actorRole: req.user!.role
      });
      return res.json({ message: `Order marked ${status}`, ...result });
    }

    res.status(400).json({ error: 'Unsupported delivery status transition' });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update delivery status' });
  }
});

// Submit COD cash remittance to Craffle
router.post('/api/delivery-partners/cod/remit', authMiddleware, requireApprovedDeliveryPartner, async (req: AuthenticatedRequest, res) => {
  try {
    const partner = (req as any).deliveryPartner;
    const { orderIds, remittedAmount, remittanceReference, proofNote } = req.body;
    const remittance = await submitCodRemittance({
      deliveryPartnerId: partner._id.toString(),
      orderIds,
      remittedAmount,
      remittanceReference,
      proofNote,
      actorId: req.user!.id,
      actorRole: req.user!.role
    });
    res.status(201).json({ message: 'COD remittance submitted for admin reconciliation', remittance });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to submit COD remittance' });
  }
});

// Get Delivery Partner Earnings, COD Cash Status & Payout Ledger
router.get('/api/delivery-partners/earnings', authMiddleware, requireApprovedDeliveryPartner, async (req: AuthenticatedRequest, res) => {
  try {
    const partner = (req as any).deliveryPartner;
    const [orders, codCollections, remittances, payouts] = await Promise.all([
      Order.find({ deliveryPartnerId: partner._id, fulfillmentMethod: 'DELIVERY' }).lean(),
      CodCollection.find({ deliveryPartnerId: partner._id }).lean(),
      CodRemittance.find({ deliveryPartnerId: partner._id }).sort({ createdAt: -1 }).lean(),
      DeliveryPartnerPayout.find({ deliveryPartnerId: partner._id }).sort({ createdAt: -1 }).lean()
    ]);

    const completedDeliveries = orders.filter((o: any) => o.orderStatus === 'Delivered');
    const codCashCollected = roundCurrency(
      codCollections.reduce((s: number, c: any) => s + Number(c.collectedAmount || 0), 0)
    );
    const cashRemittancePending = roundCurrency(
      codCollections
        .filter((c: any) => ['Collected', 'Pending Remittance'].includes(c.collectionStatus))
        .reduce((s: number, c: any) => s + Number(c.collectedAmount || 0), 0)
    );
    const verifiedRemittances = roundCurrency(
      remittances
        .filter((r: any) => r.status === 'Reconciled')
        .reduce((s: number, r: any) => s + Number(r.remittedAmount || 0), 0)
    );

    const sumPayouts = (st: string) =>
      roundCurrency(payouts.filter((p: any) => p.status === st).reduce((s: number, p: any) => s + Number(p.amount || 0), 0));

    res.json({
      partner: { ...partner.toObject(), id: partner._id.toString() },
      summary: {
        assignedDeliveries: orders.length,
        completedDeliveries: completedDeliveries.length,
        codCashCollected,
        cashRemittancePending,
        verifiedRemittances,
        totalDeliveryEarnings: roundCurrency(
          payouts.filter((p: any) => p.status !== 'Reversed').reduce((s: number, p: any) => s + Number(p.amount || 0), 0)
        ),
        pendingPayouts: sumPayouts('Pending'),
        processingPayouts: sumPayouts('Processing'),
        successfulPayouts: sumPayouts('Paid'),
        failedPayouts: sumPayouts('Failed'),
        reversedPayouts: sumPayouts('Reversed')
      },
      remittances: remittances.map((r: any) => ({ ...r, id: r._id.toString() })),
      payouts: payouts.map((p: any) => ({ ...p, id: p._id.toString() }))
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load delivery partner earnings' });
  }
});

export default router;
