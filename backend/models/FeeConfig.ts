import mongoose from 'mongoose';

const feeConfigSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: 'default' },
  isConfigured: { type: Boolean, default: false },
  productSalesCommissionRate: { type: Number, default: 0, min: 0, max: 0 }, // Enforced 0% sales commission
  serviceFeeType: { type: String, enum: ['FIXED', 'PERCENTAGE'], default: 'FIXED' },
  serviceFeeValue: { type: Number, default: 0, min: 0 },
  feeCalculationBasis: { type: String, enum: ['PRODUCT_SUBTOTAL', 'PER_ORDER'], default: 'PER_ORDER' },
  applyToHomeDelivery: { type: Boolean, default: true },
  applyToSelfPickup: { type: Boolean, default: false },
  cancellationFee: { type: Number, default: 0, min: 0 },
  returnFee: { type: Number, default: 0, min: 0 },
  adminSharePercentage: { type: Number, default: 0, min: 0, max: 100 },
  deliveryPricingMode: { type: String, enum: ['FIXED', 'DISTANCE_BASED'], default: 'FIXED' },
  baseDeliveryFee: { type: Number, default: 29, min: 0 },
  perKmDeliveryFee: { type: Number, default: 0, min: 0 },
  freeDeliveryThreshold: { type: Number, default: 500, min: 0 },
  deliveryPartnerPayoutMode: { type: String, enum: ['FIXED', 'DISTANCE_BASED'], default: 'FIXED' },
  baseDeliveryPartnerPayout: { type: Number, default: 25, min: 0 },
  perKmDeliveryPartnerPayout: { type: Number, default: 0, min: 0 },
  taxRatePercentage: { type: Number, default: 0, min: 0, max: 100 },
  effectiveFrom: { type: Date, default: Date.now },
  updatedBy: { type: String, default: 'system' },
  updatedByEmail: { type: String, default: 'system@craffle.com' }
}, { timestamps: true });

const FeeConfigModel = mongoose.model('FeeConfig', feeConfigSchema);
export const FeeConfig = (mongoose.models.FeeConfig as typeof FeeConfigModel) || FeeConfigModel;
