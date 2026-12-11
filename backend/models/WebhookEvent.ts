import mongoose from 'mongoose';

const webhookEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true, unique: true },
  provider: { type: String, default: 'razorpay', index: true },
  eventType: { type: String, required: true, index: true },
  razorpayOrderId: { type: String, index: true },
  razorpayPaymentId: { type: String, index: true },
  status: { type: String, enum: ['PROCESSED', 'IGNORED', 'FAILED'], default: 'PROCESSED' },
  payload: { type: mongoose.Schema.Types.Mixed },
  processedAt: { type: Date, default: Date.now }
}, { timestamps: true });

const WebhookEventModel = mongoose.model('WebhookEvent', webhookEventSchema);
export const WebhookEvent = (mongoose.models.WebhookEvent as typeof WebhookEventModel) || WebhookEventModel;
