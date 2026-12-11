import mongoose from 'mongoose';

const deliveryPayoutAuditSchema = new mongoose.Schema({
  action: { type: String, required: true },
  fromStatus: { type: String },
  toStatus: { type: String },
  actorId: { type: String },
  actorRole: { type: String },
  note: { type: String },
  timestamp: { type: Date, default: Date.now }
}, { _id: false });

const deliveryPartnerPayoutSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true, index: true },
  distanceKm: { type: Number, default: 0 },
  payoutMode: { type: String, enum: ['FIXED', 'DISTANCE_BASED'], default: 'FIXED' },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: 'INR' },
  status: {
    type: String,
    enum: ['Pending', 'Processing', 'Paid', 'Failed', 'Reversed'],
    default: 'Pending',
    index: true
  },
  provider: { type: String, enum: ['razorpay_route', 'manual_bank'], default: 'manual_bank' },
  razorpayAccountId: { type: String, default: '' },
  razorpayTransferId: { type: String, unique: true, sparse: true },
  utr: { type: String },
  idempotencyKey: { type: String, required: true, unique: true },
  eligibleAt: { type: Date, default: Date.now },
  processedAt: { type: Date },
  paidAt: { type: Date },
  reversedAt: { type: Date },
  failureReason: { type: String },
  reversalReason: { type: String },
  providerResponse: { type: mongoose.Schema.Types.Mixed },
  auditTrail: [deliveryPayoutAuditSchema]
}, { timestamps: true });

deliveryPartnerPayoutSchema.index({ deliveryPartnerId: 1, status: 1, createdAt: -1 });

const DeliveryPartnerPayoutModel = mongoose.model('DeliveryPartnerPayout', deliveryPartnerPayoutSchema);
export const DeliveryPartnerPayout = (mongoose.models.DeliveryPartnerPayout as typeof DeliveryPartnerPayoutModel) || DeliveryPartnerPayoutModel;
