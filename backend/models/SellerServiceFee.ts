import mongoose from 'mongoose';

const sellerServiceFeeSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  fulfillmentMethod: { type: String, enum: ['DELIVERY', 'SELF_PICKUP'], required: true },
  paymentMode: { type: String, enum: ['ONLINE', 'COD'], required: true },
  productSubtotal: { type: Number, required: true },
  deliveryCharge: { type: Number, default: 0 },
  productCommissionRate: { type: Number, default: 0 },
  productCommissionAmount: { type: Number, default: 0 },
  feeType: { type: String, enum: ['FIXED', 'PERCENTAGE', 'NONE'], default: 'NONE' },
  feeValue: { type: Number, default: 0 },
  feeBasis: { type: String, enum: ['PRODUCT_SUBTOTAL', 'PER_ORDER'], default: 'PER_ORDER' },
  serviceFeeAmount: { type: Number, required: true, default: 0 },
  deliveryDeduction: { type: Number, default: 0 },
  refundAdjustment: { type: Number, default: 0 },
  cancellationOrReturnCharge: { type: Number, default: 0 },
  sellerNetEarnings: { type: Number, required: true },
  collectionMode: {
    type: String,
    enum: [
      'DEDUCTED_FROM_ONLINE_SETTLEMENT',
      'DEDUCTED_FROM_COD_REMITTANCE',
      'PAYABLE_BY_SELLER_TO_CRAFFLE',
      'RECOVERED_FROM_FUTURE_SETTLEMENT',
      'WAIVED_ON_CANCEL'
    ],
    default: 'DEDUCTED_FROM_ONLINE_SETTLEMENT'
  },
  status: {
    type: String,
    enum: ['RECORDED', 'PAYABLE_BY_SELLER', 'COLLECTED', 'ADJUSTED', 'REVERSED'],
    default: 'RECORDED',
    index: true
  },
  feeConfigSnapshot: { type: mongoose.Schema.Types.Mixed },
  reversedAt: { type: Date },
  reversalReason: { type: String },
  refundId: { type: String },
  idempotencyKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });

sellerServiceFeeSchema.index({ sellerId: 1, status: 1, createdAt: -1 });

const SellerServiceFeeModel = mongoose.model('SellerServiceFee', sellerServiceFeeSchema);
export const SellerServiceFee = (mongoose.models.SellerServiceFee as typeof SellerServiceFeeModel) || SellerServiceFeeModel;
