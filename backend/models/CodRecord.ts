import mongoose from 'mongoose';

const codCollectionSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true, index: true },
  deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', index: true },
  fulfillmentMethod: { type: String, enum: ['DELIVERY', 'SELF_PICKUP'], required: true },
  expectedAmount: { type: Number, required: true },
  collectedAmount: { type: Number, default: 0 },
  collectionStatus: {
    type: String,
    enum: [
      'Pending Collection',
      'Collected',
      'Pending Remittance',
      'Remitted',
      'Reconciliation Pending',
      'Reconciled',
      'Failed',
      'Reversed'
    ],
    default: 'Pending Collection',
    index: true
  },
  collectedAt: { type: Date },
  collectionProof: { type: String, default: '' },
  remittanceId: { type: mongoose.Schema.Types.ObjectId, ref: 'CodRemittance', index: true },
  sellerCashConfirmedAt: { type: Date },
  sellerFeeSettlementStatus: {
    type: String,
    enum: ['Pending', 'Reconciled', 'Deducted', 'Waived'],
    default: 'Pending'
  },
  reconciliationMismatchAmount: { type: Number, default: 0 },
  reconciliationNote: { type: String, default: '' },
  reconciledBy: { type: String },
  reconciledAt: { type: Date },
  failureReason: { type: String, default: '' }
}, { timestamps: true });

const codRemittanceSchema = new mongoose.Schema({
  deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', required: true, index: true },
  orderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true }],
  expectedTotalAmount: { type: Number, required: true },
  remittedAmount: { type: Number, required: true },
  remittanceReference: { type: String, required: true, unique: true },
  proofNote: { type: String, default: '' },
  status: {
    type: String,
    enum: ['Remitted', 'Reconciliation Pending', 'Reconciled', 'Mismatch', 'Failed'],
    default: 'Reconciliation Pending',
    index: true
  },
  mismatchAmount: { type: Number, default: 0 },
  mismatchReason: { type: String, default: '' },
  verifiedBy: { type: String },
  verifiedAt: { type: Date }
}, { timestamps: true });

const CodCollectionModel = mongoose.model('CodCollection', codCollectionSchema);
const CodRemittanceModel = mongoose.model('CodRemittance', codRemittanceSchema);

export const CodCollection = (mongoose.models.CodCollection as typeof CodCollectionModel) || CodCollectionModel;
export const CodRemittance = (mongoose.models.CodRemittance as typeof CodRemittanceModel) || CodRemittanceModel;
