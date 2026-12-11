import mongoose from 'mongoose';

const payoutAuditEntrySchema = new mongoose.Schema({
  action: { type: String, required: true },
  fromStatus: { type: String },
  toStatus: { type: String },
  actorId: { type: String },
  actorRole: { type: String },
  note: { type: String },
  timestamp: { type: Date, default: Date.now }
}, { _id: false });

const payoutSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  serviceFeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'SellerServiceFee', index: true },
  commissionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Commission', index: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, index: true },
  productSubtotal: { type: Number, required: true },
  commissionRate: { type: Number, default: 0 },
  commissionAmount: { type: Number, default: 0 },
  serviceFeeDeducted: { type: Number, default: 0 },
  codSelfPickupFeeRecovered: { type: Number, default: 0 },
  refundAdjustment: { type: Number, default: 0 },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  status: {
    type: String,
    enum: ['Pending', 'Processing', 'Paid', 'Failed', 'Reversed'],
    default: 'Pending',
    index: true
  },
  provider: { type: String, enum: ['razorpay_route', 'manual_bank'], default: 'razorpay_route' },
  razorpayOrderId: { type: String, index: true },
  razorpayPaymentId: { type: String, index: true },
  razorpayTransferId: { type: String, unique: true, sparse: true },
  razorpayAccountId: { type: String },
  settlementId: { type: String },
  utr: { type: String },
  idempotencyKey: { type: String, required: true, unique: true },
  eligibleAt: { type: Date, default: Date.now },
  processedAt: { type: Date },
  paidAt: { type: Date },
  reversedAt: { type: Date },
  failureReason: { type: String },
  reversalReason: { type: String },
  providerResponse: { type: mongoose.Schema.Types.Mixed },
  auditTrail: [payoutAuditEntrySchema]
}, { timestamps: true });

payoutSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
payoutSchema.index({ status: 1, createdAt: -1 });

const PayoutModel = mongoose.model('Payout', payoutSchema);
export const Payout = (mongoose.models.Payout as typeof PayoutModel) || PayoutModel;
