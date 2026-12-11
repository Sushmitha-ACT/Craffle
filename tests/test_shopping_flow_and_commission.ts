import 'dotenv/config';

if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
  process.env.RAZORPAY_WEBHOOK_SECRET = 'craffle_test_webhook_secret_hmac_256';
}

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
import { Cart } from '../backend/models/Cart.js';
import { Order } from '../backend/models/Order.js';
import { Payment } from '../backend/models/Payment.js';
import { Commission, CommissionAudit, CommissionConfig } from '../backend/models/Commission.js';
import { Payout } from '../backend/models/Payout.js';
import { Notification } from '../backend/models/Notification.js';
import { WebhookEvent } from '../backend/models/WebhookEvent.js';

import cartRoutes from '../backend/routes/cart.routes.js';
import paymentRoutes from '../backend/routes/payment.routes.js';
import ordersRoutes from '../backend/routes/orders.routes.js';
import adminRoutes from '../backend/routes/admin.routes.js';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/craffle';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET!;

function signWebhook(bodyString: string): string {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(bodyString).digest('hex');
}

async function runTests() {
  console.log('\n=== RUNNING SHOPPING FLOW, CART, ORDERS, COMMISSION & SECURITY TESTS ===\n');

  await mongoose.connect(MONGODB_URI);

  const originalConfig = await CommissionConfig.findOne({ key: 'default' }).lean();
  const createdIds = {
    users: [] as mongoose.Types.ObjectId[],
    sellers: [] as mongoose.Types.ObjectId[],
    products: [] as mongoose.Types.ObjectId[],
    orders: [] as mongoose.Types.ObjectId[],
    webhookEvents: [] as string[]
  };

  // Build Express app with the exact production security headers, CORS, and routes
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (req.headers.origin) {
      const origin = String(req.headers.origin).replace(/\/$/, '');
      const allowed =
        origin === 'http://localhost:3000' ||
        /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(origin);
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        if (req.method === 'OPTIONS') return res.sendStatus(204);
      } else if (req.method === 'OPTIONS') {
        return res.status(403).json({ error: 'CORS origin not allowed' });
      }
    }
    next();
  });
  app.use(express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  }));
  app.use(cartRoutes);
  app.use(paymentRoutes);
  app.use(ordersRoutes);
  app.use(adminRoutes);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addressInfo = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addressInfo.port}`;

  try {
    const testSuffix = Date.now().toString();
    const customerUser: any = await User.create({
      name: `Flow Customer ${testSuffix}`,
      email: `flow_cust_${testSuffix}@craffle.test`,
      role: 'CUSTOMER'
    });
    const sellerUser: any = await User.create({
      name: `Flow Seller ${testSuffix}`,
      email: `flow_seller_${testSuffix}@craffle.test`,
      role: 'SELLER'
    });
    createdIds.users.push(customerUser._id, sellerUser._id);

    const testSeller: any = await Seller.create({
      userId: sellerUser._id,
      businessName: `Flow Kitchen ${testSuffix}`,
      governmentId: 'XXXX-XXXX-8888',
      governmentIdImage: 'TEST',
      address: 'Anna Nagar, Chennai',
      phone: '9888888888',
      bankDetails: '5678 | HDFC0001234',
      bankName: 'HDFC Bank',
      adminApprovalStatus: 'APPROVED',
      verificationStatus: 'Approved',
      isApproved: true
    });
    createdIds.sellers.push(testSeller._id);

    const testProduct: any = await Product.create({
      sellerId: testSeller._id,
      productName: `Handmade Laddu ${testSuffix}`,
      category: 'Food & Beverages',
      description: 'Fresh ghee laddu',
      price: 150,
      stock: 5,
      images: ['https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=400'],
      status: 'Available'
    });
    createdIds.products.push(testProduct._id);

    const customerToken = jwt.sign({ id: customerUser._id.toString(), role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '1h' });
    const sellerToken = jwt.sign({ id: sellerUser._id.toString(), role: 'SELLER' }, JWT_SECRET, { expiresIn: '1h' });
    const adminToken = jwt.sign({ id: 'admin', role: 'ADMIN' }, JWT_SECRET, { expiresIn: '1h' });

    await CommissionConfig.findOneAndUpdate(
      { key: 'default' },
      { $set: { commissionRate: 5 } },
      { upsert: true }
    );

    // ---------------------------------------------------------
    // CORS & Security Headers Check
    // ---------------------------------------------------------
    console.log('[Security] Testing CORS allowlist and security headers...');
    const badCors = await fetch(`${baseUrl}/api/cart`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil-attacker.example.com' }
    });
    assert.equal(badCors.status, 403, 'Disallowed CORS origin preflight must return 403');

    const goodCors = await fetch(`${baseUrl}/api/payments/razorpay/config`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://personally-cut-promotional-directories.trycloudflare.com' }
    });
    assert.equal(goodCors.status, 204, 'Cloudflare tunnel HTTPS origin preflight must succeed');

    const cfgRes = await fetch(`${baseUrl}/api/payments/razorpay/config`);
    assert.equal(cfgRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(cfgRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    console.log('✓ Security & CORS checks passed');

    // ---------------------------------------------------------
    // SCENARIO A: Add -> Cart -> Change Qty -> Checkout -> Pay -> My Orders + Dashboards
    // ---------------------------------------------------------
    console.log('\n[Scenario A] Add -> Cart -> Change Qty -> Checkout -> Test Payment -> My Orders...');
    const addRes1 = await fetch(`${baseUrl}/api/cart/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: testProduct._id.toString(), quantity: 1, fulfillmentMethod: 'DELIVERY' })
    });
    const cart1: any = await addRes1.json();
    assert.equal(addRes1.status, 200);
    assert.equal(cart1.items.length, 1);
    assert.equal(cart1.items[0].quantity, 1);
    assert.equal(cart1.productSubtotal, 150);
    assert.equal(cart1.deliveryCharge, 29);
    assert.equal(cart1.totalAmount, 179);

    // Ensure adding to cart created ZERO orders and ZERO payments
    assert.equal(await Order.countDocuments({ customerId: customerUser._id }), 0, 'Adding to cart must not create any Order');
    assert.equal(await Payment.countDocuments({ customerId: customerUser._id }), 0, 'Adding to cart must not create any Payment');

    // Adding same product again merges quantity rather than creating duplicate cart row
    const addResMerge = await fetch(`${baseUrl}/api/cart/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: testProduct._id.toString(), quantity: 1, fulfillmentMethod: 'DELIVERY' })
    });
    const cartMerged: any = await addResMerge.json();
    assert.equal(cartMerged.items.length, 1, 'Duplicate cart item must merge');
    assert.equal(cartMerged.items[0].quantity, 2);

    // Attempt exceeding stock (stock is 5) -> must fail 400
    const overStockRes = await fetch(`${baseUrl}/api/cart/item`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: testProduct._id.toString(), quantity: 6, fulfillmentMethod: 'DELIVERY' })
    });
    assert.equal(overStockRes.status, 400, 'Cart quantity exceeding stock must be rejected');

    // Update quantity to 3 (subtotal = 450, delivery = 29, total = 479, 5% comm = 22.5, seller = 427.5)
    const qtyRes = await fetch(`${baseUrl}/api/cart/item`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: testProduct._id.toString(), quantity: 3, fulfillmentMethod: 'DELIVERY' })
    });
    const cartUpdated: any = await qtyRes.json();
    assert.equal(qtyRes.status, 200);
    assert.equal(cartUpdated.items[0].quantity, 3);
    assert.equal(cartUpdated.productSubtotal, 450);
    assert.equal(cartUpdated.totalAmount, 479);

    // Create Razorpay order for cart checkout
    const rzpCreateA = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        items: [{ productId: testProduct._id.toString(), quantity: 3 }],
        fulfillmentMethod: 'DELIVERY',
        address: '12 Anna Nagar, Chennai',
        phone: '9888888888'
      })
    });
    const orderDataA: any = await rzpCreateA.json();
    assert.equal(rzpCreateA.status, 200);
    assert.equal(orderDataA.amount, 47900);
    assert.equal(orderDataA.pricing.commissionAmount, 22.5);
    assert.equal(orderDataA.pricing.sellerEarnings, 427.5);
    createdIds.orders.push(new mongoose.Types.ObjectId(orderDataA.craffleOrderId));

    // Simulate signed Razorpay payment.captured webhook
    const payIdA = `pay_flow_a_${testSuffix}`;
    const evtIdA = `evt_flow_a_${testSuffix}`;
    createdIds.webhookEvents.push(evtIdA);
    const payloadA = JSON.stringify({
      event: 'payment.captured',
      created_at: Math.floor(Date.now() / 1000),
      payload: {
        payment: {
          entity: {
            id: payIdA,
            order_id: orderDataA.orderId,
            amount: 47900,
            currency: 'INR',
            status: 'captured',
            method: 'upi'
          }
        }
      }
    });
    const whResA = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-event-id': evtIdA,
        'x-razorpay-signature': signWebhook(payloadA)
      },
      body: payloadA
    });
    assert.equal(whResA.status, 200);

    // Clear cart after cart checkout
    await fetch(`${baseUrl}/api/cart`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${customerToken}` }
    });

    // Check My Orders API returns image, subtotal, delivery, paymentStatus
    const myOrdersRes = await fetch(`${baseUrl}/api/orders/customer/${customerUser._id.toString()}`);
    const myOrders: any[] = await myOrdersRes.json();
    assert.equal(myOrdersRes.status, 200);
    assert.equal(myOrders.length, 1);
    assert.equal(myOrders[0].paymentStatus, 'Completed');
    assert.equal(myOrders[0].status, 'Confirmed');
    assert.ok(myOrders[0].items[0].image, 'Order item image must be populated from Product.images[0]');

    // Check Seller & Admin dashboards see the order
    const sellerOrdersRes = await fetch(`${baseUrl}/api/seller/orders/${testSeller._id.toString()}`);
    const sellerOrders: any[] = await sellerOrdersRes.json();
    assert.equal(sellerOrders.length, 1);
    assert.equal(sellerOrders[0].commissionAmount, 22.5);

    const adminOrdersRes = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const adminOrders: any[] = await adminOrdersRes.json();
    const matchedAdminOrder = adminOrders.find((o) => o.id === orderDataA.craffleOrderId);
    assert.ok(matchedAdminOrder, 'Admin orders must contain Scenario A order');
    assert.equal(matchedAdminOrder.commissionAmount, 22.5);
    console.log('✓ Scenario A Passed');

    // ---------------------------------------------------------
    // SCENARIO C & E: Add -> Cart -> Refresh -> Remove Item -> Empty Cart (Existing Orders Untouched)
    // ---------------------------------------------------------
    console.log('\n[Scenario C & E] Cart persistence across refresh + remove item -> empty cart...');
    await fetch(`${baseUrl}/api/cart/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: testProduct._id.toString(), quantity: 2, fulfillmentMethod: 'DELIVERY' })
    });

    // Simulate page refresh via GET /api/cart
    const refreshCartRes = await fetch(`${baseUrl}/api/cart`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    const refreshedCart: any = await refreshCartRes.json();
    assert.equal(refreshedCart.items.length, 1);
    assert.equal(refreshedCart.items[0].quantity, 2);

    // Remove item -> empty cart, existing order remains intact
    const delItemRes = await fetch(`${baseUrl}/api/cart/item/${testProduct._id.toString()}?fulfillmentMethod=DELIVERY`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    const emptiedCart: any = await delItemRes.json();
    assert.equal(emptiedCart.items.length, 0);
    assert.equal(await Order.countDocuments({ customerId: customerUser._id, paymentStatus: 'Completed' }), 1, 'Removing cart item must not affect existing orders');
    console.log('✓ Scenario C & E (Cart) Passed');

    // ---------------------------------------------------------
    // SCENARIO B & E: Buy Now -> Checkout (Preserves Saved Cart) -> Duplicate Webhook Guard
    // ---------------------------------------------------------
    console.log('\n[Scenario B & E] Buy Now preserves existing cart & prevents duplicate orders/commissions...');
    // Put 1 item into Cart first to verify Buy Now does NOT wipe Cart
    await fetch(`${baseUrl}/api/cart/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: testProduct._id.toString(), quantity: 1, fulfillmentMethod: 'DELIVERY' })
    });

    // Buy Now qty 2 directly -> Checkout
    const rzpCreateB = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        items: [{ productId: testProduct._id.toString(), quantity: 2 }],
        fulfillmentMethod: 'DELIVERY',
        address: '45 Besant Nagar, Chennai',
        phone: '9888888888'
      })
    });
    const orderDataB: any = await rzpCreateB.json();
    assert.equal(rzpCreateB.status, 200);
    assert.equal(orderDataB.amount, 32900); // 2 * 150 + 29
    createdIds.orders.push(new mongoose.Types.ObjectId(orderDataB.craffleOrderId));

    const payIdB = `pay_flow_b_${testSuffix}`;
    const evtIdB = `evt_flow_b_${testSuffix}`;
    createdIds.webhookEvents.push(evtIdB);
    const payloadB = JSON.stringify({
      event: 'payment.captured',
      created_at: Math.floor(Date.now() / 1000),
      payload: {
        payment: {
          entity: {
            id: payIdB,
            order_id: orderDataB.orderId,
            amount: 32900,
            currency: 'INR',
            status: 'captured',
            method: 'card'
          }
        }
      }
    });
    await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-event-id': evtIdB,
        'x-razorpay-signature': signWebhook(payloadB)
      },
      body: payloadB
    });

    // Calling /api/orders with craffleOrderId (simulating duplicate submit on refresh) must NOT create a duplicate
    const dupOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ craffleOrderId: orderDataB.craffleOrderId, razorpayOrderId: orderDataB.orderId })
    });
    assert.equal(dupOrderRes.status, 200);
    assert.equal(await Commission.countDocuments({ orderId: orderDataB.craffleOrderId }), 1);

    // Cart must STILL contain the 1 item added earlier
    const cartAfterBuyNow: any = await (await fetch(`${baseUrl}/api/cart`, { headers: { Authorization: `Bearer ${customerToken}` } })).json();
    assert.equal(cartAfterBuyNow.items.length, 1, 'Buy Now must not remove saved Cart items');
    console.log('✓ Scenario B & E Passed');

    // ---------------------------------------------------------
    // SCENARIO D: Buy Now -> Payment Failure -> No Commission, No Payout, Fulfillment Blocked
    // ---------------------------------------------------------
    console.log('\n[Scenario D] Buy Now -> Payment Failure -> Verify no commission, no payout, blocked fulfillment...');
    const rzpCreateD = await fetch(`${baseUrl}/api/payments/razorpay/create-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        items: [{ productId: testProduct._id.toString(), quantity: 1 }],
        fulfillmentMethod: 'SELF_PICKUP',
        phone: '9888888888'
      })
    });
    const orderDataD: any = await rzpCreateD.json();
    assert.equal(rzpCreateD.status, 200);
    createdIds.orders.push(new mongoose.Types.ObjectId(orderDataD.craffleOrderId));

    const failRes = await fetch(`${baseUrl}/api/payments/razorpay/fail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        razorpay_order_id: orderDataD.orderId,
        razorpay_payment_id: `pay_fail_${testSuffix}`,
        code: 'PAYMENT_FAILED',
        reason: 'Bank declined test payment'
      })
    });
    assert.equal(failRes.status, 200);

    const failedOrderDoc: any = await Order.findById(orderDataD.craffleOrderId).lean();
    assert.equal(failedOrderDoc.paymentStatus, 'Failed');
    assert.equal(failedOrderDoc.orderStatus, 'Cancelled');
    assert.equal(await Commission.countDocuments({ orderId: failedOrderDoc._id }), 0);
    assert.equal(await Payout.countDocuments({ orderId: failedOrderDoc._id }), 0);

    // Seller orders queue must NOT include failed order
    const sellerOrdersAfterFail: any[] = await (await fetch(`${baseUrl}/api/seller/orders/${testSeller._id.toString()}`)).json();
    assert.ok(!sellerOrdersAfterFail.some((o) => o.id === orderDataD.craffleOrderId), 'Seller queue must exclude failed payment orders');

    // Fulfillment attempt by seller must return 400
    const deliverFail = await fetch(`${baseUrl}/api/seller/orders/${orderDataD.craffleOrderId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ status: 'DELIVERED' })
    });
    assert.equal(deliverFail.status, 400);
    console.log('✓ Scenario D Passed');

    console.log('\n🎉 ALL SHOPPING FLOW, CART, ORDERS, COMMISSION & SECURITY TESTS PASSED!\n');
  } finally {
    await Promise.all([
      Cart.deleteMany({ customerId: { $in: createdIds.users } }),
      Order.deleteMany({ _id: { $in: createdIds.orders } }),
      Payment.deleteMany({ orderId: { $in: createdIds.orders } }),
      Commission.deleteMany({ orderId: { $in: createdIds.orders } }),
      Payout.deleteMany({ orderId: { $in: createdIds.orders } }),
      Product.deleteMany({ _id: { $in: createdIds.products } }),
      Seller.deleteMany({ _id: { $in: createdIds.sellers } }),
      Notification.deleteMany({ userId: { $in: createdIds.users } }),
      User.deleteMany({ _id: { $in: createdIds.users } }),
      WebhookEvent.deleteMany({ eventId: { $in: createdIds.webhookEvents } }),
      CommissionAudit.deleteMany({ entityId: { $in: createdIds.sellers.map((s) => s.toString()) } })
    ]);

    if (originalConfig) {
      await CommissionConfig.findOneAndUpdate(
        { key: 'default' },
        { $set: { commissionRate: originalConfig.commissionRate } },
        { upsert: true }
      );
    }

    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  }
}

runTests().catch((err) => {
  console.error('❌ Test Suite Failed:', err);
  process.exit(1);
});
