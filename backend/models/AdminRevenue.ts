import mongoose from 'mongoose';

const adminRevenueSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  serviceFeeId: { type: mongoose.Schema.Types.ObjectId, ref: 'SellerServiceFee', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, index: true },
  totalServiceFee: { type: Number, required: true, default: 0 },
  adminSharePercentage: { type: Number, required: true, default: 0 },
  adminShareAmount: { type: Number, required: true, default: 0 },
  craffleRemainingRevenue: { type: Number, required: true, default: 0 },
  status: {
    type: String,
    enum: ['PENDING_RECONCILIATION', 'RECONCILED', 'DISTRIBUTED', 'REVERSED'],
    default: 'PENDING_RECONCILIATION',
    index: true
  },
  reconciledAt: { type: Date },
  distributedAt: { type: Date },
  distributionReference: { type: String },
  reversedAt: { type: Date },
  reversalReason: { type: String },
  idempotencyKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });

adminRevenueSchema.index({ status: 1, createdAt: -1 });

const AdminRevenueModel = mongoose.model('AdminRevenue', adminRevenueSchema);
export const AdminRevenue = (mongoose.models.AdminRevenue as typeof AdminRevenueModel) || AdminRevenueModel;
