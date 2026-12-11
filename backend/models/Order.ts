import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'Seller', index: true },
  deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', index: true },
  products: [{
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    quantity: { type: Number, required: true },
    price: { type: Number, required: true }
  }],
  paymentId: { type: String },
  razorpayOrderId: { type: String, index: true, sparse: true },
  paymentMethod: { type: String, default: 'RAZORPAY' },
  paymentStatus: {
    type: String,
    enum: ['Pending', 'Completed', 'Failed', 'Refunded', 'Partially Refunded'],
    default: 'Pending',
    index: true
  },
  fulfillmentMethod: { type: String, enum: ['DELIVERY', 'SELF_PICKUP'], required: true },
  address: { type: String },
  phone: { type: String },
  customerLocation: {
    latitude: Number,
    longitude: Number
  },
  sellerLocation: {
    latitude: Number,
    longitude: Number
  },
  distanceKm: { type: Number, default: 0 },
  orderStatus: {
    type: String,
    enum: [
      'Pending',
      'Confirmed',
      'Preparing',
      'Ready for Pickup',
      'Picked Up',
      'Delivery Partner Assigned',
      'Out for Delivery',
      'Delivered',
      'Cancelled',
      'Returned',
      'Delivery Failed'
    ],
    default: 'Pending',
    index: true
  },
  productSubtotal: { type: Number, default: 0 },
  deliveryCharge: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  commissionRate: { type: Number, default: 0 },   // Enforced 0% product sales commission
  commissionAmount: { type: Number, default: 0 }, // Enforced ₹0 product sales commission
  sellerServiceFee: { type: Number, default: 0 },
  adminRevenueShare: { type: Number, default: 0 },
  craffleRemainingRevenue: { type: Number, default: 0 },
  deliveryPartnerPayout: { type: Number, default: 0 },
  sellerEarnings: { type: Number, default: 0 },
  feeConfigSnapshot: { type: mongoose.Schema.Types.Mixed },
  totalAmount: { type: Number, required: true },
  codStatus: {
    type: String,
    enum: [
      'NONE',
      'Pending Collection',
      'Collected',
      'Pending Remittance',
      'Remitted',
      'Reconciliation Pending',
      'Reconciled',
      'Failed',
      'Reversed'
    ],
    default: 'NONE',
    index: true
  },
  settlementStatus: {
    type: String,
    enum: ['Not Eligible', 'Settlement Pending', 'Processing', 'Paid', 'Failed', 'Reversed'],
    default: 'Not Eligible',
    index: true
  },
  refundStatus: { type: String, enum: ['NONE', 'REQUESTED', 'PARTIALLY_REFUNDED', 'REFUNDED'], default: 'NONE', index: true },
  refundId: { type: String },
  refundAmount: { type: Number, default: 0 },
  refundedAt: { type: Date },
  returnStatus: { type: String, enum: ['NONE', 'RETURNED'], default: 'NONE' },
  returnedAt: { type: Date },
  cancelledAt: { type: Date },
  cancelReason: { type: String },
  deliveryAssignedAt: { type: Date },
  deliveredAt: { type: Date },
  createdAt: { type: Date, default: Date.now, index: true }
});

orderSchema.index({ customerId: 1, createdAt: -1 });
orderSchema.index({ sellerId: 1, orderStatus: 1, createdAt: -1 });

const OrderModel = mongoose.model('Order', orderSchema);
export const Order = (mongoose.models.Order as typeof OrderModel) || OrderModel;
