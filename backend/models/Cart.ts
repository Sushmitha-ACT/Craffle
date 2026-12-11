import mongoose from 'mongoose';

const cartItemSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'Product' },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller' },
  quantity: { type: Number, required: true, min: 1 },
  fulfillmentMethod: {
    type: String,
    enum: ['DELIVERY', 'SELF_PICKUP'],
    default: 'DELIVERY'
  }
}, { _id: false });

const cartSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true, ref: 'User', index: true },
  products: [cartItemSchema],
  totalAmount: { type: Number, default: 0 }
}, { timestamps: true });

const CartModel = mongoose.model('Cart', cartSchema);
export const Cart = (mongoose.models.Cart as typeof CartModel) || CartModel;
