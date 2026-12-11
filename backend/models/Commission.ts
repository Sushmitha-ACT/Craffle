import mongoose from 'mongoose';

const commissionConfigSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'default' },
  commissionRate: { type: Number, required: true, default: 5, min: 0, max: 100 },
  updatedBy: { type: String, default: 'system' },
  updatedByEmail: { type: String, default: 'system@craffle.com' }
}, { timestamps: true });

const commissionAuditSchema = new mongoose.Schema({
  entityType: {
    type: String,
    enum: ['COMMISSION_CONFIG', 'ORDER_COMMISSION', 'PAYOUT', 'REFUND'],
    required: true,
    index: true
  },
  entityId: { type: String, index: true },
  action: { type: String, required: true },
  previousValue: { type: mongoose.Schema.Types.Mixed },
  newValue: { type: mongoose.Schema.Types.Mixed },
  actorId: { type: String },
  actorRole: { type: String },
  actorEmail: { type: String },
  reason: { type: String },
  metadata: { type: mongoose.Schema.Types.Mixed }
}, { timestamps: true });

commissionAuditSchema.index({ entityType: 1, createdAt: -1 });

const commissionSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, index: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  productSubtotal: { type: Number, required: true },
  deliveryCharge: { type: Number, required: true, default: 0 },
  totalAmount: { type: Number, required: true },
  commissionRate: { type: Number, required: true },
  commissionAmount: { type: Number, required: true },
  sellerShare: { type: Number, required: true },
  status: { type: String, enum: ['ACTIVE', 'REVERSED'], default: 'ACTIVE', index: true },
  reversedAt: { type: Date },
  reversalReason: { type: String },
  refundId: { type: String },
  idempotencyKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });

commissionSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
commissionSchema.index({ status: 1, createdAt: -1 });

const CommissionConfigModel = mongoose.model('CommissionConfig', commissionConfigSchema);
const CommissionAuditModel = mongoose.model('CommissionAudit', commissionAuditSchema);
const CommissionModel = mongoose.model('Commission', commissionSchema);

export const CommissionConfig = (mongoose.models.CommissionConfig as typeof CommissionConfigModel) || CommissionConfigModel;
export const CommissionAudit = (mongoose.models.CommissionAudit as typeof CommissionAuditModel) || CommissionAuditModel;
export const Commission = (mongoose.models.Commission as typeof CommissionModel) || CommissionModel;
