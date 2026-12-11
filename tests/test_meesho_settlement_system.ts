import 'dotenv/config';

if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
  process.env.RAZORPAY_WEBHOOK_SECRET = 'craffle_test_webhook_secret_hmac_256';
}

import dns from 'node:dns';
try {
  const existing = dns.getServers();
  dns.setServers(['8.8.8.8', '1.1.1.1', ...existing.filter((s) => s !== '8.8.8.8' && s !== '1.1.1.1')]);
  if (dns.setDefaultResultOrder) dns.setDefaultResultOrder('ipv4first');
} catch {}

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';

import { JWT_SECRET } from '../backend/middleware/auth.js';
import { User } from '../backend/models/User.js';
import { Seller } from '../backend/models/Seller.js';
import { Product } from '../backend/models/Product.js';
import { Order } from '../backend/models/Order.js';
import { Payment } from '../backend/models/Payment.js';
import { Payout } from '../backend/models/Payout.js';
import { FeeConfig } from '../backend/models/FeeConfig.js';
import { SellerServiceFee } from '../backend/models/SellerServiceFee.js';
import { AdminRevenue } from '../backend/models/AdminRevenue.js';
import { DeliveryPartner } from '../backend/models/DeliveryPartner.js';
import { DeliveryPartnerPayout } from '../backend/models/DeliveryPartnerPayout.js';
import { CodCollection, CodRemittance } from '../backend/models/CodRecord.js';
import { FinancialLedger } from '../backend/models/FinancialLedger.js';
import { CommissionAudit } from '../backend/models/Commission.js';
import { WebhookEvent } from '../backend/models/WebhookEvent.js';

import paymentRoutes from '../backend/routes/payment.routes.js';
import ordersRoutes from '../backend/routes/orders.routes.js';
import adminRoutes from '../backend/routes/admin.routes.js';
import deliveryPartnerRoutes from '../backend/routes/deliveryPartner.routes.js';

import { createEligiblePayoutOnFulfillment } from '../backend/services/payoutService.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/craffle';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET!;
const RAZORPAY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';

function signWebhook(bodyString: string): string {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(bodyString).digest('hex');
}

function signCheckout(razorpayOrderId: string, razorpayPaymentId: string): string {
  return crypto
    .createHmac('sha256', RAZORPAY_SECRET)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
}

async function runTests() {
  console.log('\n=== CRAFFLE MEESHO-MODEL MARKETPLACE SETTLEMENT TESTS (20 SCENARIOS) ===\n');
  await mongoose.connect(MONGODB_URI);

  const originalFeeConfig = await FeeConfig.findOne({ key: 'default' }).lean();
  const createdIds = {
    users: [] as mongoose.Types.ObjectId[],
    sellers: [] as mongoose.Types.ObjectId[],
    partners: [] as mongoose.Types.ObjectId[],
    products: [] as mongoose.Types.ObjectId[],
    orders: [] as mongoose.Types.ObjectId[],
    webhookEvents: [] as string[],
    ledgerStartedAt: new Date()
  };

  const app = express();
  app.use(express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  }));
  app.use(paymentRoutes);
  app.use(ordersRoutes);
  app.use(adminRoutes);
  app.use(deliveryPartnerRoutes);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const suffix = Date.now().toString();

    const adminToken = jwt.sign({ id: 'admin', role: 'ADMIN' }, JWT_SECRET, { expiresIn: '1h' });
    const customerUser: any = await User.create({ name: `Meesho Cust ${suffix}`, email: `mcust_${suffix}@craffle.test`, role: 'CUSTOMER' });
    const sellerUser: any = await User.create({ name: `Meesho Seller ${suffix}`, email: `msell_${suffix}@craffle.test`, role: 'SELLER' });
    const dpUser: any = await User.create({ name: `Meesho DP ${suffix}`, email: `mdp_${suffix}@craffle.test`, role: 'DELIVERY_PARTNER' });
    createdIds.users.push(customerUser._id, sellerUser._id, dpUser._id);

    const customerToken = jwt.sign({ id: customerUser._id.toString(), role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '1h' });
    const sellerToken = jwt.sign({ id: sellerUser._id.toString(), role: 'SELLER' }, JWT_SECRET, { expiresIn: '1h' });
    const dpToken = jwt.sign({ id: dpUser._id.toString(), role: 'DELIVERY_PARTNER' }, JWT_SECRET, { expiresIn: '1h' });

    const sellerDoc: any = await Seller.create({
      userId: sellerUser._id,
      businessName: `Home Kitchen ${suffix}`,
      governmentId: 'XXXX-XXXX-8888',
      governmentIdImage: 'TEST',
      phone: '9876543210',
      address: 'T. Nagar, Chennai',
      adminApprovalStatus: 'APPROVED',
      verificationStatus: 'Approved',
      isApproved: true,
      settlementEligible: true,
      bankName: 'HDFC Bank',
      bankDetails: 'XXXX4432 | HDFC0000123'
    });
    createdIds.sellers.push(sellerDoc._id);

    const dpDoc: any = await DeliveryPartner.create({
      userId: dpUser._id,
      fullName: `Ravi Delivery ${suffix}`,
      phone: '9123456789',
      vehicleType: 'BIKE',
      vehicleNumber: 'TN09CR1122',
      city: 'Chennai',
      bankName: 'ICICI',
      bankAccountMasked: 'XXXX9981 | ICIC0000111',
      ifsc: 'ICIC0000111',
      bankVerified: true,
      verificationStatus: 'APPROVED',
      isActive: true
    });
    createdIds.partners.push(dpDoc._id);

    const productDoc: any = await Product.create({
      sellerId: sellerDoc._id,
      productName: `Ghee Mysore Pak ${suffix}`,
      description: 'Fresh traditional homemade sweet',
      price: 200,
      stock: 50,
      category: 'Sweets',
      images: ['https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=400'],
      status: 'Available',
      pickupAvailable: true,
      deliveryAvailable: true
    });
    createdIds.products.push(productDoc._id);

    // Configure Admin Fee Settings: 0% sales commission, ₹30 Fixed seller service fee, 20% Admin Share (= ₹6 Admin, ₹24 Craffle), ₹29 delivery fee (free >= 500), ₹25 DP payout
    const feeCfgRes = await fetch(`${baseUrl}/api/admin/fee-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productSalesCommissionRate: 0,
        serviceFeeType: 'FIXED',
        serviceFeeValue: 30,
        feeCalculationBasis: 'PER_ORDER',
        applyToHomeDelivery: true,
        applyToSelfPickup: true,
        cancellationFee: 0,
        returnFee: 0,
        adminSharePercentage: 20,
        deliveryPricingMode: 'FIXED',
        baseDeliveryFee: 29,
        freeDeliveryThreshold: 500,
        deliveryPartnerPayoutMode: 'FIXED',
        baseDeliveryPartnerPayout: 25,
        taxRatePercentage: 0,
        reason: 'Automated 20-case suite baseline config'
      })
    });
    assert.equal(feeCfgRes.status, 200);

    // Reject attempts to set non-zero product sales commission
    const badCommRes = await fetch(`${baseUrl}/api/admin/commission/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ commissionRate: 10 })
    });
    assert.equal(badCommRes.status, 400);
    console.log('[PASS 5] Zero product sales commission enforced (non-zero commission rejected)');

    // 1 + 6 + 7 + 8 + 9 + 11 + 12 + 20: Online payment with home delivery + calculations + DP payout + Route gate
    const quoteHdRes = await fetch(`${baseUrl}/api/payments/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ items: [{ productId: productDoc._id.toString(), quantity: 1 }], fulfillmentMethod: 'DELIVERY' })
    });
    const quoteHd = await quoteHdRes.json();
    assert.equal(quoteHd.productSubtotal, 200);
    assert.equal(quoteHd.deliveryCharge, 29);
    assert.equal(quoteHd.taxAmount, 0);
    assert.equal(quoteHd.totalAmount, 229);

    const co1Res = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        items: [{ productId: productDoc._id.toString(), quantity: 1 }],
        fulfillmentMethod: 'DELIVERY',
        address: 'Adyar, Chennai',
        phone: '9888877777'
      })
    });
    assert.equal(co1Res.status, 200, 'Live Razorpay Test order creation failed');
    const co1 = await co1Res.json();
    createdIds.orders.push(new mongoose.Types.ObjectId(co1.craffleOrderId));
    assert.equal(co1.amount, 22900); // 200 + 29 delivery, zero customer platform fee!

    const payId1 = `pay_test_hd_${suffix}`;
    const ver1Res = await fetch(`${baseUrl}/api/payments/razorpay/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        razorpay_order_id: co1.orderId,
        razorpay_payment_id: payId1,
        razorpay_signature: signCheckout(co1.orderId, payId1)
      })
    });
    assert.equal(ver1Res.status, 200);

    const ord1: any = await Order.findById(co1.craffleOrderId).lean();
    assert.equal(ord1.commissionRate, 0);
    assert.equal(ord1.commissionAmount, 0);
    assert.equal(ord1.sellerServiceFee, 30);
    assert.equal(ord1.adminRevenueShare, 6); // 20% of ₹30
    assert.equal(ord1.craffleRemainingRevenue, 24); // ₹30 - ₹6
    assert.equal(ord1.sellerEarnings, 170); // ₹200 - ₹30 (admin ₹6 is NOT deducted twice!)
    assert.equal(ord1.deliveryPartnerPayout, 25);
    console.log('[PASS 1, 6, 7, 8] Online payment Home Delivery: Subtotal ₹200, Delivery ₹29, Comm 0%, Fee ₹30, Admin Share ₹6, Craffle ₹24, Seller Net ₹170');

    // Assign delivery partner -> ensure NO delivery partner payout created before delivery!
    const assign1Res = await fetch(`${baseUrl}/api/admin/orders/${ord1._id.toString()}/assign-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ deliveryPartnerId: dpDoc._id.toString() })
    });
    assert.equal(assign1Res.status, 200);
    assert.equal(await DeliveryPartnerPayout.countDocuments({ orderId: ord1._id }), 0, 'DP payout must not exist on assignment alone');

    // Delivery partner completes delivery
    const dpDel1Res = await fetch(`${baseUrl}/api/delivery-partners/orders/${ord1._id.toString()}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dpToken}` },
      body: JSON.stringify({ status: 'DELIVERED' })
    });
    assert.equal(dpDel1Res.status, 200);

    const sellerPayout1: any = await Payout.findOne({ orderId: ord1._id }).lean();
    const dpPayout1: any = await DeliveryPartnerPayout.findOne({ orderId: ord1._id }).lean();
    assert.ok(sellerPayout1, 'Seller payout created upon fulfillment');
    assert.equal(sellerPayout1.amount, 170);
    assert.equal(sellerPayout1.status, 'Pending'); // Route not activated, must NOT pretend Paid!
    assert.ok(dpPayout1, 'Delivery Partner payout created upon completed home delivery');
    assert.equal(dpPayout1.amount, 25);
    assert.equal(dpPayout1.status, 'Pending');
    console.log('[PASS 9, 11] Delivery Partner payout (₹25) & eligible Seller settlement (₹170) created strictly on fulfillment');

    // Test 12: Duplicate transfer / payout creation prevention
    const dupPayoutRes = await createEligiblePayoutOnFulfillment({ orderId: ord1._id, actorId: 'test', actorRole: 'SYSTEM' });
    assert.equal(dupPayoutRes.created, false);
    assert.equal(await Payout.countDocuments({ orderId: ord1._id }), 1);
    assert.equal(await DeliveryPartnerPayout.countDocuments({ orderId: ord1._id }), 1);
    console.log('[PASS 12] Duplicate transfer / payout record prevention verified');

    // Test 20: Razorpay Route not activated check (must block & never fabricate Paid)
    const routeTryRes = await fetch(`${baseUrl}/api/admin/payouts/${sellerPayout1._id.toString()}/process`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(routeTryRes.status, 400);
    const routeTryData = await routeTryRes.json();
    assert.ok(routeTryData.error.toLowerCase().includes('route'), 'Must clearly report Razorpay Route activation requirement');
    const sellerPayout1After: any = await Payout.findById(sellerPayout1._id).lean();
    assert.notEqual(sellerPayout1After.status, 'Paid');
    console.log('[PASS 20] Razorpay Route not activated handled safely without fabricating Paid status');

    // 14: Duplicate webhook prevention (re-send payment.captured with same event id)
    const evtId = `evt_dup_${suffix}`;
    createdIds.webhookEvents.push(evtId);
    const hookBody = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: payId1, order_id: co1.orderId, status: 'captured', amount: 22900 } } }
    });
    const wh1 = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-event-id': evtId, 'x-razorpay-signature': signWebhook(hookBody) },
      body: hookBody
    });
    assert.equal(wh1.status, 200);
    const wh2 = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-event-id': evtId, 'x-razorpay-signature': signWebhook(hookBody) },
      body: hookBody
    });
    const wh2Json = await wh2.json();
    assert.equal(wh2Json.duplicate, true);
    assert.equal(await SellerServiceFee.countDocuments({ orderId: ord1._id }), 1);
    console.log('[PASS 14] Duplicate webhook prevention verified');

    // 13: Failed transfer webhook event handling
    const failEvtId = `evt_tr_fail_${suffix}`;
    createdIds.webhookEvents.push(failEvtId);
    const trFailId = `trf_fail_${suffix}`;
    await Payout.findByIdAndUpdate(sellerPayout1._id, { $set: { razorpayTransferId: trFailId, status: 'Processing' } });
    const trFailBody = JSON.stringify({
      event: 'transfer.failed',
      payload: { transfer: { entity: { id: trFailId, error: { description: 'Bank beneficiary validation failed' } } } }
    });
    const whFail = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-event-id': failEvtId, 'x-razorpay-signature': signWebhook(trFailBody) },
      body: trFailBody
    });
    assert.equal(whFail.status, 200);
    const failedPayoutDoc: any = await Payout.findById(sellerPayout1._id).lean();
    assert.equal(failedPayoutDoc.status, 'Failed');
    console.log('[PASS 13] Failed transfer status tracked cleanly via transfer.failed webhook');

    // 2 + 10: Online payment with Self-Pickup (₹0 delivery fee, ₹0 DP payout, cannot assign DP)
    const co2Res = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ items: [{ productId: productDoc._id.toString(), quantity: 2 }], fulfillmentMethod: 'SELF_PICKUP', phone: '9888877777' })
    });
    const co2 = await co2Res.json();
    createdIds.orders.push(new mongoose.Types.ObjectId(co2.craffleOrderId));
    assert.equal(co2.amount, 40000); // ₹400 exact, ₹0 delivery fee, ₹0 platform fee

    const payId2 = `pay_test_sp_${suffix}`;
    await fetch(`${baseUrl}/api/payments/razorpay/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ razorpay_order_id: co2.orderId, razorpay_payment_id: payId2, razorpay_signature: signCheckout(co2.orderId, payId2) })
    });

    // Reject delivery partner assignment to self-pickup
    const assignSpRes = await fetch(`${baseUrl}/api/admin/orders/${co2.craffleOrderId}/assign-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ deliveryPartnerId: dpDoc._id.toString() })
    });
    assert.equal(assignSpRes.status, 400);

    // Fulfill pickup -> verify 0 delivery partner payout created
    await fetch(`${baseUrl}/api/seller/orders/${co2.craffleOrderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ status: 'DELIVERED' })
    });
    const ord2: any = await Order.findById(co2.craffleOrderId).lean();
    assert.equal(ord2.deliveryCharge, 0);
    assert.equal(ord2.deliveryPartnerPayout, 0);
    assert.equal(ord2.orderStatus, 'Picked Up');
    assert.equal(await DeliveryPartnerPayout.countDocuments({ orderId: ord2._id }), 0);
    console.log('[PASS 2, 10] Online Self-Pickup: ₹0 delivery fee, ₹0 DP payout, zero DeliveryPartnerPayout records');

    // 3 + 15 + 16: COD Home Delivery -> Mismatch Remittance blocks payout -> Exact Remittance unlocks payouts!
    const codHdRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        products: [{ productId: productDoc._id.toString(), quantity: 1 }],
        fulfillmentMethod: 'DELIVERY',
        address: 'Velachery, Chennai',
        phone: '9777766666',
        paymentMethod: 'COD'
      })
    });
    assert.equal(codHdRes.status, 201);
    const codHdJson = await codHdRes.json();
    const codOrdId = codHdJson.order._id.toString();
    createdIds.orders.push(new mongoose.Types.ObjectId(codOrdId));
    assert.equal(codHdJson.order.totalAmount, 229);

    await fetch(`${baseUrl}/api/admin/orders/${codOrdId}/assign-delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ deliveryPartnerId: dpDoc._id.toString() })
    });

    // Partner collects cash
    await fetch(`${baseUrl}/api/delivery-partners/orders/${codOrdId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dpToken}` },
      body: JSON.stringify({ status: 'DELIVERED', collectedAmount: 229, collectionProof: 'Cash collected ₹229' })
    });
    assert.equal(await Payout.countDocuments({ orderId: codOrdId }), 0, 'Must NOT unlock seller payout before COD remittance reconciliation');

    // Test 16: Remit wrong amount (₹200 instead of ₹229) -> Admin reconcile flags mismatch & blocks payouts
    const badRemitRes = await fetch(`${baseUrl}/api/delivery-partners/cod/remit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dpToken}` },
      body: JSON.stringify({ orderIds: [codOrdId], remittedAmount: 200, remittanceReference: `REM_BAD_${suffix}` })
    });
    assert.equal(badRemitRes.status, 201);
    const badRemitJson = await badRemitRes.json();
    const badRecRes = await fetch(`${baseUrl}/api/admin/cod/remittances/${badRemitJson.remittance._id}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ approved: true })
    });
    const badRecJson = await badRecRes.json();
    assert.equal(badRecJson.reconciled, false);
    assert.equal(badRecJson.mismatch, true);
    assert.equal(await Payout.countDocuments({ orderId: codOrdId }), 0, 'COD mismatch must block seller payout');
    assert.equal(await DeliveryPartnerPayout.countDocuments({ orderId: codOrdId }), 0, 'COD mismatch must block delivery payout');
    console.log('[PASS 16] COD reconciliation mismatch detected & payouts blocked');

    // Reset CodCollection to Pending Remittance after mismatch fix and remit exact ₹229 (Test 15)
    await CodCollection.updateOne({ orderId: codOrdId }, { $set: { collectionStatus: 'Pending Remittance' } });
    const goodRemitRes = await fetch(`${baseUrl}/api/delivery-partners/cod/remit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dpToken}` },
      body: JSON.stringify({ orderIds: [codOrdId], remittedAmount: 229, remittanceReference: `REM_OK_${suffix}` })
    });
    const goodRemitJson = await goodRemitRes.json();
    const goodRecRes = await fetch(`${baseUrl}/api/admin/cod/remittances/${goodRemitJson.remittance._id}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ approved: true })
    });
    const goodRecJson = await goodRecRes.json();
    assert.equal(goodRecJson.reconciled, true);
    assert.equal(await Payout.countDocuments({ orderId: codOrdId }), 1, 'Matched COD reconciliation unlocks Seller Payout');
    assert.equal(await DeliveryPartnerPayout.countDocuments({ orderId: codOrdId }), 1, 'Matched COD reconciliation unlocks DP Payout');
    console.log('[PASS 3, 15] COD Home Delivery collection + exact remittance + admin reconciliation unlocked payouts');

    // 4: COD Self-Pickup -> Customer pays seller directly -> Service fee payable to Craffle -> Reconciled separately
    const codSpRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        products: [{ productId: productDoc._id.toString(), quantity: 1 }],
        fulfillmentMethod: 'SELF_PICKUP',
        phone: '9666655555',
        paymentMethod: 'COD'
      })
    });
    const codSpJson = await codSpRes.json();
    const codSpId = codSpJson.order._id.toString();
    createdIds.orders.push(new mongoose.Types.ObjectId(codSpId));
    assert.equal(codSpJson.order.deliveryCharge, 0);

    const spConfirmRes = await fetch(`${baseUrl}/api/seller/orders/${codSpId}/cod-confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ collectedAmount: 200, proof: 'Paid cash at seller pickup counter' })
    });
    assert.equal(spConfirmRes.status, 200);
    const spFeeDoc: any = await SellerServiceFee.findOne({ orderId: codSpId }).lean();
    assert.equal(spFeeDoc.status, 'PAYABLE_BY_SELLER');
    assert.equal(spFeeDoc.serviceFeeAmount, 30);

    const spReconcileRes = await fetch(`${baseUrl}/api/admin/cod/self-pickup/${codSpId}/reconcile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ reference: `SP_FEE_${suffix}` })
    });
    assert.equal(spReconcileRes.status, 200);
    const spFeeAfter: any = await SellerServiceFee.findOne({ orderId: codSpId }).lean();
    assert.equal(spFeeAfter.status, 'COLLECTED');
    console.log('[PASS 4] COD Self-Pickup direct seller cash confirmation + ₹30 Craffle fee receivable & reconciliation verified');

    // 18: Partial & Full Refunds on Paid Order #2 (co2) via signed Razorpay refund.processed webhooks
    const partEvtId = `evt_ref_part_${suffix}`;
    createdIds.webhookEvents.push(partEvtId);
    const partHookBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_part_${suffix}`,
            payment_id: payId2,
            amount: 20000, // ₹200 of ₹400 partial refund
            notes: { reason: '1 item missing - partial refund' }
          }
        }
      }
    });
    const partRefRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-event-id': partEvtId, 'x-razorpay-signature': signWebhook(partHookBody) },
      body: partHookBody
    });
    assert.equal(partRefRes.status, 200);
    const ord2Part: any = await Order.findById(ord2._id).lean();
    assert.equal(ord2Part.refundStatus, 'PARTIALLY_REFUNDED');
    assert.equal(ord2Part.refundAmount, 200);

    // Remaining ₹200 refund completes full refund and reverses Service Fee & Admin Revenue
    const fullEvtId = `evt_ref_full_${suffix}`;
    createdIds.webhookEvents.push(fullEvtId);
    const fullHookBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_full_${suffix}`,
            payment_id: payId2,
            amount: 20000, // remaining ₹200 -> ₹400 full refund
            notes: { reason: 'Remaining full refund' }
          }
        }
      }
    });
    const fullRefRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-event-id': fullEvtId, 'x-razorpay-signature': signWebhook(fullHookBody) },
      body: fullHookBody
    });
    assert.equal(fullRefRes.status, 200);
    const ord2Full: any = await Order.findById(ord2._id).lean();
    assert.equal(ord2Full.refundStatus, 'REFUNDED');
    const fee2Rev: any = await SellerServiceFee.findOne({ orderId: ord2._id }).lean();
    const rev2Rev: any = await AdminRevenue.findOne({ orderId: ord2._id }).lean();
    const pay2Rev: any = await Payout.findOne({ orderId: ord2._id }).lean();
    assert.equal(fee2Rev.status, 'REVERSED');
    assert.equal(rev2Rev.status, 'REVERSED');
    assert.equal(pay2Rev.status, 'Reversed');
    console.log('[PASS 18] Partial refund + remaining full refund reversed SellerServiceFee, AdminRevenue, and Seller Payout');

    // 17 + 19: Customer Cancellation & Ineligible Seller Hold
    const co3Res = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ items: [{ productId: productDoc._id.toString(), quantity: 1 }], fulfillmentMethod: 'DELIVERY', address: 'Anna Nagar', phone: '9555544444' })
    });
    const co3 = await co3Res.json();
    createdIds.orders.push(new mongoose.Types.ObjectId(co3.craffleOrderId));
    const payId3 = `pay_test_inelig_${suffix}`;
    await fetch(`${baseUrl}/api/payments/razorpay/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ razorpay_order_id: co3.orderId, razorpay_payment_id: payId3, razorpay_signature: signCheckout(co3.orderId, payId3) })
    });

    // Test 19: Hold seller settlement eligibility BEFORE fulfillment -> manual Paid must be rejected
    await fetch(`${baseUrl}/api/admin/sellers/${sellerDoc._id.toString()}/settlement-eligibility`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ settlementEligible: false, payoutHoldReason: 'KYC bank verification hold' })
    });
    await fetch(`${baseUrl}/api/seller/orders/${co3.craffleOrderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ status: 'DELIVERED' })
    });
    const heldPayout: any = await Payout.findOne({ orderId: co3.craffleOrderId }).lean();
    assert.equal(heldPayout.status, 'Pending');
    assert.ok(heldPayout.failureReason.includes('KYC bank verification hold'));
    const tryManualPayHeld = await fetch(`${baseUrl}/api/admin/payouts/${heldPayout._id.toString()}/mark-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ utr: 'UTR_SHOULD_BLOCK' })
    });
    assert.equal(tryManualPayHeld.status, 400);
    console.log('[PASS 19] Seller account ineligible for payout held cleanly & blocked from settlement');

    // Test 17: Customer cancellation on fresh COD order cancels without creating any payout
    const cancelCodRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        products: [{ productId: productDoc._id.toString(), quantity: 1 }],
        fulfillmentMethod: 'DELIVERY',
        address: 'Guindy',
        phone: '9444433333',
        paymentMethod: 'COD'
      })
    });
    const cancelCodJson = await cancelCodRes.json();
    const cancelId = cancelCodJson.order._id.toString();
    createdIds.orders.push(new mongoose.Types.ObjectId(cancelId));

    const custCancelRes = await fetch(`${baseUrl}/api/orders/${cancelId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ reason: 'Changed my mind' })
    });
    assert.equal(custCancelRes.status, 200);
    const cancelledOrd: any = await Order.findById(cancelId).lean();
    assert.equal(cancelledOrd.orderStatus, 'Cancelled');
    assert.equal(await Payout.countDocuments({ orderId: cancelId }), 0);
    assert.equal(await DeliveryPartnerPayout.countDocuments({ orderId: cancelId }), 0);
    console.log('[PASS 17] Customer cancellation leaves zero seller or delivery partner payouts');

    // Final Admin Finance Summary endpoint sanity check (13 KPIs)
    const finSumRes = await fetch(`${baseUrl}/api/admin/finance/summary`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(finSumRes.status, 200);
    const finSum = await finSumRes.json();
    assert.equal(finSum.productSalesCommissionRate, 0);
    assert.equal(finSum.totalPlatformCommission, 0);

    console.log('\n=== ALL 20 AUTOMATED MARKETPLACE SETTLEMENT TESTS PASSED! ===\n');
  } finally {
    // Cleanup all test artifacts & restore FeeConfig
    await Promise.all([
      Order.deleteMany({ _id: { $in: createdIds.orders } }),
      Payment.deleteMany({ orderId: { $in: createdIds.orders } }),
      Payout.deleteMany({ orderId: { $in: createdIds.orders } }),
      DeliveryPartnerPayout.deleteMany({ orderId: { $in: createdIds.orders } }),
      SellerServiceFee.deleteMany({ orderId: { $in: createdIds.orders } }),
      AdminRevenue.deleteMany({ orderId: { $in: createdIds.orders } }),
      CodCollection.deleteMany({ orderId: { $in: createdIds.orders } }),
      CodRemittance.deleteMany({ deliveryPartnerId: { $in: createdIds.partners } }),
      FinancialLedger.deleteMany({
        $or: [
          { orderId: { $in: createdIds.orders } },
          { sellerId: { $in: createdIds.sellers } },
          { deliveryPartnerId: { $in: createdIds.partners } },
          { createdAt: { $gte: createdIds.ledgerStartedAt }, eventType: 'FEE_CONFIG_UPDATED' }
        ]
      }),
      CommissionAudit.deleteMany({ createdAt: { $gte: createdIds.ledgerStartedAt } }),
      WebhookEvent.deleteMany({ eventId: { $in: createdIds.webhookEvents } }),
      Product.deleteMany({ _id: { $in: createdIds.products } }),
      DeliveryPartner.deleteMany({ _id: { $in: createdIds.partners } }),
      Seller.deleteMany({ _id: { $in: createdIds.sellers } }),
      User.deleteMany({ _id: { $in: createdIds.users } })
    ]);

    if (originalFeeConfig) {
      const { _id, __v, ...rest } = originalFeeConfig as any;
      await FeeConfig.findOneAndUpdate({ key: 'default' }, { $set: rest }, { upsert: true });
    } else {
      await FeeConfig.deleteOne({ key: 'default' });
    }

    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
