import mongoose from 'mongoose';

const financialLedgerSchema = new mongoose.Schema({
  entryId: { type: String, required: true, unique: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', index: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', index: true },
  deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', index: true },
  eventType: {
    type: String,
    enum: [
      'CUSTOMER_PAYMENT_CAPTURED',
      'CUSTOMER_PAYMENT_FAILED',
      'SELLER_SERVICE_FEE_CHARGED',
      'ADMIN_REVENUE_ALLOCATED',
      'SELLER_SETTLEMENT_ELIGIBLE',
      'SELLER_SETTLEMENT_PROCESSING',
      'SELLER_SETTLEMENT_PAID',
      'SELLER_SETTLEMENT_FAILED',
      'SELLER_SETTLEMENT_REVERSED',
      'DELIVERY_PARTNER_PAYOUT_ELIGIBLE',
      'DELIVERY_PARTNER_PAYOUT_PROCESSING',
      'DELIVERY_PARTNER_PAYOUT_PAID',
      'DELIVERY_PARTNER_PAYOUT_FAILED',
      'DELIVERY_PARTNER_PAYOUT_REVERSED',
      'COD_COLLECTED',
      'COD_REMITTED',
      'COD_RECONCILED',
      'COD_MISMATCH',
      'COD_REFUSED',
      'COD_SELF_PICKUP_FEE_RECONCILED',
      'REFUND_PROCESSED',
      'SERVICE_FEE_REVERSED',
      'ADMIN_REVENUE_REVERSED',
      'ADMIN_REVENUE_DISTRIBUTED',
      'FEE_CONFIG_UPDATED'
    ],
    required: true,
    index: true
  },
  debitParty: { type: String, required: true },
  creditParty: { type: String, required: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'INR' },
  referenceId: { type: String, default: '' },
  actorId: { type: String, default: 'system' },
  actorRole: { type: String, default: 'SYSTEM' },
  note: { type: String, default: '' },
  metadata: { type: mongoose.Schema.Types.Mixed }
}, { timestamps: true });

financialLedgerSchema.index({ orderId: 1, createdAt: -1 });
financialLedgerSchema.index({ eventType: 1, createdAt: -1 });

const FinancialLedgerModel = mongoose.model('FinancialLedger', financialLedgerSchema);
export const FinancialLedger = (mongoose.models.FinancialLedger as typeof FinancialLedgerModel) || FinancialLedgerModel;
