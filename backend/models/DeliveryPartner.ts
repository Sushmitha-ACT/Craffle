import mongoose from 'mongoose';

const deliveryPartnerSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true, ref: 'User', index: true },
  fullName: { type: String, required: true },
  phone: { type: String, required: true },
  vehicleType: { type: String, enum: ['BIKE', 'SCOOTER', 'BICYCLE', 'CAR'], default: 'BIKE' },
  vehicleNumber: { type: String, default: '' },
  city: { type: String, default: 'Chennai' },
  aadhaarVerified: { type: Boolean, default: false },
  bankVerified: { type: Boolean, default: false },
  bankName: { type: String, default: '' },
  bankAccountMasked: { type: String, default: '' },
  ifsc: { type: String, default: '' },
  razorpayAccountId: { type: String, trim: true, index: true, sparse: true },
  razorpayAccountStatus: {
    type: String,
    enum: ['NOT_LINKED', 'PENDING', 'ACTIVE', 'SUSPENDED'],
    default: 'NOT_LINKED'
  },
  verificationStatus: {
    type: String,
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
    default: 'PENDING',
    index: true
  },
  isActive: { type: Boolean, default: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: { type: Date },
  rejectionReason: { type: String, default: '' }
}, { timestamps: true });

const DeliveryPartnerModel = mongoose.model('DeliveryPartner', deliveryPartnerSchema);
export const DeliveryPartner = (mongoose.models.DeliveryPartner as typeof DeliveryPartnerModel) || DeliveryPartnerModel;
