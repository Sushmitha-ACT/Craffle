import crypto from 'crypto';
import Razorpay from 'razorpay';

function getKeyId(): string {
  return process.env.RAZORPAY_KEY_ID || '';
}

function getKeySecret(): string {
  return process.env.RAZORPAY_KEY_SECRET || '';
}

export function isRazorpayConfigured(): boolean {
  const keyId = getKeyId();
  const keySecret = getKeySecret();
  return Boolean(
    keyId &&
    keySecret &&
    !keyId.includes('placeholder') &&
    !keySecret.includes('placeholder')
  );
}

export function isWebhookSecretConfigured(): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  return Boolean(secret && !secret.includes('placeholder'));
}

export function isRazorpayRouteEnabled(): boolean {
  return isRazorpayConfigured() && process.env.RAZORPAY_ROUTE_ENABLED === 'true';
}

export function getRazorpayKeyId(): string {
  return getKeyId();
}

let clientInstance: Razorpay | null = null;
let initializedKeyId: string = '';

export function getRazorpayClient(): Razorpay | null {
  if (!isRazorpayConfigured()) return null;
  const keyId = getKeyId();
  const keySecret = getKeySecret();
  if (!clientInstance || initializedKeyId !== keyId) {
    try {
      clientInstance = new Razorpay({
        key_id: keyId,
        key_secret: keySecret
      });
      initializedKeyId = keyId;
      console.log('[Razorpay] Initialized official client with Key ID:', keyId.substring(0, 8) + '...');
    } catch (err) {
      console.warn('[Razorpay] Initialization warning:', err);
      return null;
    }
  }
  return clientInstance;
}

export function verifyCheckoutSignature(params: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): boolean {
  if (!isRazorpayConfigured()) return false;
  const generated = crypto
    .createHmac('sha256', getKeySecret())
    .update(`${params.razorpay_order_id}|${params.razorpay_payment_id}`)
    .digest('hex');

  const a = Buffer.from(generated, 'utf8');
  const b = Buffer.from(String(params.razorpay_signature || ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyWebhookSignature(rawBody: Buffer | string, signatureHeader: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || '';
  if (!isWebhookSecretConfigured() || !signatureHeader) return false;
  const generated = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(generated, 'utf8');
  const b = Buffer.from(String(signatureHeader), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function createRazorpayOrder(params: {
  amountInPaise: number;
  receipt: string;
  notes?: Record<string, string>;
  routeTransfer?: {
    accountId: string;
    amountInPaise: number;
    onHold?: boolean;
  };
}) {
  const client = getRazorpayClient();
  if (!client) {
    throw new Error('Razorpay client is not configured');
  }

  const payload: any = {
    amount: params.amountInPaise,
    currency: 'INR',
    receipt: params.receipt,
    payment_capture: true,
    notes: params.notes || {}
  };

  if (
    isRazorpayRouteEnabled() &&
    params.routeTransfer?.accountId &&
    /^acc_[A-Za-z0-9]{14}$/.test(params.routeTransfer.accountId) &&
    params.routeTransfer.amountInPaise > 0
  ) {
    payload.transfers = [
      {
        account: params.routeTransfer.accountId,
        amount: params.routeTransfer.amountInPaise,
        currency: 'INR',
        notes: params.notes || {},
        on_hold: params.routeTransfer.onHold === false ? 0 : 1
      }
    ];
  }

  return client.orders.create(payload);
}

export async function fetchRazorpayPayment(razorpayPaymentId: string) {
  const client = getRazorpayClient();
  if (!client) {
    throw new Error('Razorpay client is not configured');
  }
  return client.payments.fetch(razorpayPaymentId);
}

export async function createRouteTransferFromPayment(params: {
  razorpayPaymentId: string;
  razorpayAccountId: string;
  amountInPaise: number;
  notes?: Record<string, string>;
}) {
  const client = getRazorpayClient();
  if (!client) {
    throw new Error('Razorpay client is not configured');
  }
  return (client.payments as any).transfer(params.razorpayPaymentId, {
    transfers: [
      {
        account: params.razorpayAccountId,
        amount: params.amountInPaise,
        currency: 'INR',
        notes: params.notes || {},
        on_hold: 0
      }
    ]
  });
}

export async function releaseRouteTransferHold(transferId: string) {
  const client = getRazorpayClient();
  if (!client) {
    throw new Error('Razorpay client is not configured');
  }
  return client.transfers.edit(transferId, { on_hold: false } as any);
}

export async function reverseRouteTransfer(transferId: string, amountInPaise?: number) {
  const client = getRazorpayClient();
  if (!client) {
    throw new Error('Razorpay client is not configured');
  }
  return (client.transfers as any).reverse(
    transferId,
    amountInPaise ? { amount: amountInPaise } : {}
  );
}

export async function createRazorpayRefund(params: {
  razorpayPaymentId: string;
  amountInPaise?: number;
  notes?: Record<string, string>;
  reverseAll?: boolean;
}) {
  const client = getRazorpayClient();
  if (!client) {
    throw new Error('Razorpay client is not configured');
  }
  const payload: any = {
    speed: 'normal',
    notes: params.notes || {}
  };
  if (params.amountInPaise && params.amountInPaise > 0) {
    payload.amount = params.amountInPaise;
  }
  if (params.reverseAll) {
    payload.reverse_all = 1;
  }
  return client.payments.refund(params.razorpayPaymentId, payload);
}

export function getProviderEligibilitySummary() {
  const keyId = getKeyId();
  return {
    selectedProvider: 'razorpay_route',
    razorpayConfigured: isRazorpayConfigured(),
    razorpayMode: keyId.startsWith('rzp_live_') ? 'live' : keyId.startsWith('rzp_test_') ? 'test' : 'unconfigured',
    webhookSecretConfigured: isWebhookSecretConfigured(),
    routeEnabled: isRazorpayRouteEnabled()
  };
}
