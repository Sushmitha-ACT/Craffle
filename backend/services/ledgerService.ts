import mongoose from 'mongoose';
import { FinancialLedger } from '../models/FinancialLedger.js';

export async function recordLedgerEntry(params: {
  entryId: string;
  orderId?: mongoose.Types.ObjectId | string;
  paymentId?: mongoose.Types.ObjectId | string | null;
  sellerId?: mongoose.Types.ObjectId | string | null;
  deliveryPartnerId?: mongoose.Types.ObjectId | string | null;
  eventType: string;
  debitParty: string;
  creditParty: string;
  amount: number;
  referenceId?: string;
  actorId?: string;
  actorRole?: string;
  note?: string;
  metadata?: Record<string, any>;
  session?: mongoose.ClientSession | null;
}) {
  const existing = await FinancialLedger.findOne({ entryId: params.entryId }).session(params.session || null);
  if (existing) return existing;

  try {
    const createdDocs: any = await FinancialLedger.create(
      [
        {
          entryId: params.entryId,
          orderId: params.orderId || undefined,
          paymentId: params.paymentId || undefined,
          sellerId: params.sellerId || undefined,
          deliveryPartnerId: params.deliveryPartnerId || undefined,
          eventType: params.eventType as any,
          debitParty: params.debitParty,
          creditParty: params.creditParty,
          amount: params.amount,
          currency: 'INR',
          referenceId: params.referenceId || '',
          actorId: params.actorId || 'system',
          actorRole: params.actorRole || 'SYSTEM',
          note: params.note || '',
          metadata: params.metadata
        }
      ],
      { session: params.session || undefined }
    );
    return Array.isArray(createdDocs) ? createdDocs[0] : createdDocs;
  } catch (err: any) {
    if (err?.code === 11000) {
      return FinancialLedger.findOne({ entryId: params.entryId }).session(params.session || null);
    }
    throw err;
  }
}
