import mongoose from 'mongoose';

const partialRefundSchema = new mongoose.Schema({
  refundId: { type: String, required: true },
  amount: { type: Number, required: true },
  reason: { type: String },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const paymentSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'Order', index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'Seller', index: true },
  provider: { type: String, enum: ['razorpay', 'cod'], default: 'razorpay' },
  paymentMethod: { type: String, required: true },
  productSubtotal: { type: Number, default: 0 },
  deliveryCharge: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  paymentStatus: {
    type: String,
    enum: ['Pending', 'Completed', 'Failed', 'Partially Refunded', 'Refunded'],
    default: 'Pending',
    index: true
  },
  transactionId: { type: String },
  razorpayOrderId: { type: String, index: true, sparse: true },
  razorpayPaymentId: { type: String, unique: true, sparse: true },
  razorpaySignature: { type: String },
  webhookEventsProcessed: [{ type: String }],
  refundId: { type: String },
  refundAmount: { type: Number, default: 0 },
  refundStatus: { type: String, enum: ['NONE', 'PARTIAL', 'FULL'], default: 'NONE' },
  partialRefunds: [partialRefundSchema],
  refundedAt: { type: Date },
  failureCode: { type: String },
  failureReason: { type: String },
  providerPayload: { type: mongoose.Schema.Types.Mixed },
  verifiedAt: { type: Date }
}, { timestamps: true });

paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ sellerId: 1, paymentStatus: 1 });

const PaymentModel = mongoose.model('Payment', paymentSchema);
export const Payment = (mongoose.models.Payment as typeof PaymentModel) || PaymentModel;
