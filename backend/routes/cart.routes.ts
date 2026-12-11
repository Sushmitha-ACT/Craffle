import express from 'express';
import mongoose from 'mongoose';
import { Cart } from '../models/Cart.js';
import { Product } from '../models/Product.js';
import { authMiddleware, AuthenticatedRequest } from '../middleware/auth.js';
import { computeDeliveryCharge, roundCurrency } from '../services/commissionService.js';

const router = express.Router();

async function buildHydratedCartResponse(customerId: string) {
  const cartDoc: any = await Cart.findOne({ customerId })
    .populate({
      path: 'products.productId',
      select: 'productName price stock images status sellerId pickupAvailable deliveryAvailable',
      populate: { path: 'sellerId', select: 'businessName' }
    })
    .lean();

  if (!cartDoc || !Array.isArray(cartDoc.products) || cartDoc.products.length === 0) {
    return {
      items: [],
      productSubtotal: 0,
      deliveryCharge: 0,
      totalAmount: 0
    };
  }

  let productSubtotal = 0;
  let hasDelivery = false;
  const items: any[] = [];
  const validProductsToKeep: any[] = [];

  for (const entry of cartDoc.products) {
    const prod: any = entry.productId;
    if (!prod || !prod._id) continue;

    const availableStock = Math.max(0, Number(prod.stock || 0));
    const safeQty = availableStock > 0 ? Math.min(Number(entry.quantity || 1), availableStock) : 0;
    if (safeQty <= 0) continue;

    const fulfillmentMethod: 'DELIVERY' | 'SELF_PICKUP' =
      entry.fulfillmentMethod === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'DELIVERY';
    if (fulfillmentMethod === 'DELIVERY') hasDelivery = true;

    const unitPrice = roundCurrency(Number(prod.price || 0));
    productSubtotal = roundCurrency(productSubtotal + unitPrice * safeQty);

    const sellerIdStr = prod.sellerId?._id?.toString() || prod.sellerId?.toString() || entry.sellerId?.toString() || '';
    const sellerName = prod.sellerId?.businessName || 'Local Creator';

    items.push({
      productId: prod._id.toString(),
      name: prod.productName,
      price: unitPrice,
      quantity: safeQty,
      image: Array.isArray(prod.images) ? prod.images[0] || '' : '',
      sellerId: sellerIdStr,
      sellerName,
      stock: availableStock,
      fulfillmentMethod
    });

    validProductsToKeep.push({
      productId: prod._id,
      sellerId: prod.sellerId?._id || prod.sellerId || entry.sellerId,
      quantity: safeQty,
      fulfillmentMethod
    });
  }

  const deliveryCharge = items.length > 0 && hasDelivery
    ? computeDeliveryCharge(productSubtotal, 'DELIVERY')
    : 0;
  const totalAmount = roundCurrency(productSubtotal + deliveryCharge);

  // Keep persisted cart synchronized with authoritative DB stock & subtotal
  await Cart.updateOne(
    { customerId },
    { $set: { products: validProductsToKeep, totalAmount: productSubtotal } }
  ).catch(() => {});

  return {
    items,
    productSubtotal,
    deliveryCharge,
    totalAmount
  };
}

// Get authenticated user's cart
router.get('/api/cart', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const data = await buildHydratedCartResponse(req.user!.id);
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch cart' });
  }
});

// Add item to cart (merges quantities; never creates an order or payment)
router.post('/api/cart/add', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const { productId, quantity = 1, fulfillmentMethod = 'DELIVERY' } = req.body;
    if (!productId || !mongoose.Types.ObjectId.isValid(String(productId))) {
      return res.status(400).json({ error: 'Valid productId is required' });
    }
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      return res.status(400).json({ error: 'Quantity must be a positive integer' });
    }

    const product: any = await Product.findById(productId).lean();
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    if (product.status === 'Out of Stock' || Number(product.stock || 0) <= 0) {
      return res.status(400).json({ error: 'This product is currently out of stock' });
    }

    const method: 'DELIVERY' | 'SELF_PICKUP' =
      String(fulfillmentMethod).toUpperCase() === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'DELIVERY';

    let cart: any = await Cart.findOne({ customerId: req.user!.id });
    if (!cart) {
      cart = new Cart({ customerId: req.user!.id, products: [], totalAmount: 0 });
    }

    const existingIdx = cart.products.findIndex(
      (p: any) => p.productId.toString() === String(productId) && p.fulfillmentMethod === method
    );

    const currentQty = existingIdx >= 0 ? Number(cart.products[existingIdx].quantity || 0) : 0;
    const nextQty = currentQty + qty;
    if (nextQty > Number(product.stock)) {
      return res.status(400).json({
        error: `Only ${product.stock} unit(s) available in stock`,
        maxStock: product.stock
      });
    }

    if (existingIdx >= 0) {
      cart.products[existingIdx].quantity = nextQty;
    } else {
      cart.products.push({
        productId: product._id,
        sellerId: product.sellerId,
        quantity: qty,
        fulfillmentMethod: method
      });
    }

    await cart.save();
    const hydrated = await buildHydratedCartResponse(req.user!.id);
    res.json(hydrated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to add item to cart' });
  }
});

// Update item quantity with stock validation
router.put('/api/cart/item', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const { productId, quantity, delta, fulfillmentMethod } = req.body;
    if (!productId || !mongoose.Types.ObjectId.isValid(String(productId))) {
      return res.status(400).json({ error: 'Valid productId is required' });
    }

    const cart: any = await Cart.findOne({ customerId: req.user!.id });
    if (!cart) {
      return res.json(await buildHydratedCartResponse(req.user!.id));
    }

    const idx = cart.products.findIndex((p: any) =>
      p.productId.toString() === String(productId) &&
      (!fulfillmentMethod || p.fulfillmentMethod === fulfillmentMethod)
    );

    if (idx < 0) {
      return res.status(404).json({ error: 'Item not found in cart' });
    }

    const targetQty =
      quantity !== undefined
        ? Number(quantity)
        : Number(cart.products[idx].quantity || 1) + Number(delta || 0);

    if (!Number.isInteger(targetQty)) {
      return res.status(400).json({ error: 'Quantity must be an integer' });
    }

    if (targetQty <= 0) {
      cart.products.splice(idx, 1);
    } else {
      const product: any = await Product.findById(productId).lean();
      if (!product) {
        cart.products.splice(idx, 1);
      } else if (targetQty > Number(product.stock || 0)) {
        return res.status(400).json({
          error: `Only ${product.stock} unit(s) available in stock`,
          maxStock: product.stock
        });
      } else {
        cart.products[idx].quantity = targetQty;
      }
    }

    await cart.save();
    const hydrated = await buildHydratedCartResponse(req.user!.id);
    res.json(hydrated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update cart item' });
  }
});

// Remove item from cart (never modifies existing orders)
router.delete('/api/cart/item/:productId', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const productId = req.params.productId;
    const fulfillmentMethod = req.query.fulfillmentMethod ? String(req.query.fulfillmentMethod) : undefined;

    const cart: any = await Cart.findOne({ customerId: req.user!.id });
    if (cart) {
      cart.products = cart.products.filter((p: any) => {
        const sameProd = p.productId.toString() === String(productId);
        const sameMethod = !fulfillmentMethod || p.fulfillmentMethod === fulfillmentMethod;
        return !(sameProd && sameMethod);
      });
      await cart.save();
    }

    const hydrated = await buildHydratedCartResponse(req.user!.id);
    res.json(hydrated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to remove item from cart' });
  }
});

// Clear cart
router.delete('/api/cart', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    await Cart.findOneAndUpdate(
      { customerId: req.user!.id },
      { $set: { products: [], totalAmount: 0 } },
      { upsert: true }
    );
    res.json({ items: [], productSubtotal: 0, deliveryCharge: 0, totalAmount: 0 });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to clear cart' });
  }
});

export default router;
