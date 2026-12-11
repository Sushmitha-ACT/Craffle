/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  Truck, IndianRupee, CheckCircle2, Clock, RefreshCw, Banknote,
  AlertCircle, MapPin, Phone, PackageCheck, XCircle, Send
} from 'lucide-react';

interface DeliveryPartnerDashboardProps {
  user: any;
  deliveryPartner: any;
  token: string;
  onLogout: () => void;
  onPartnerUpdated?: (partner: any) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export default function DeliveryPartnerDashboard({
  user,
  deliveryPartner,
  token,
  onLogout,
  onPartnerUpdated,
  showToast
}: DeliveryPartnerDashboardProps) {
  const [partner, setPartner] = useState<any>(deliveryPartner);
  const [activeTab, setActiveTab] = useState<'deliveries' | 'remittance' | 'payouts'>('deliveries');
  const [orders, setOrders] = useState<any[]>([]);
  const [earningsData, setEarningsData] = useState<any>(null);
  const [selectedCodOrderIds, setSelectedCodOrderIds] = useState<string[]>([]);
  const [remitReference, setRemitReference] = useState('');
  const [remitProof, setRemitProof] = useState('');
  const [submittingRemit, setSubmittingRemit] = useState(false);
  const [loading, setLoading] = useState(false);

  const authHeaders = () => ({
    'Content-Type': 'application/json',
    ...(token || localStorage.getItem('craffle_token')
      ? { 'Authorization': `Bearer ${token || localStorage.getItem('craffle_token')}` }
      : {})
  });

  const loadPartnerProfile = async () => {
    try {
      const res = await fetch('/api/delivery-partners/me', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setPartner(data);
        onPartnerUpdated?.(data);
        return data;
      }
    } catch { }
    return null;
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const profile = await loadPartnerProfile();
      const current = profile || partner;
      if (current?.verificationStatus !== 'APPROVED') return;

      const [ordRes, earnRes] = await Promise.all([
        fetch('/api/delivery-partners/orders', { headers: authHeaders() }),
        fetch('/api/delivery-partners/earnings', { headers: authHeaders() })
      ]);
      if (ordRes.ok) setOrders(await ordRes.json());
      if (earnRes.ok) setEarningsData(await earnRes.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token]);

  const notify = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (showToast) showToast(msg, type);
    else alert(msg);
  };

  const handleStatusUpdate = async (order: any, nextStatus: 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'DELIVERY_FAILED' | 'COD_REFUSED') => {
    let payload: any = { status: nextStatus };
    if (nextStatus === 'DELIVERED' && order.paymentMethod === 'COD') {
      const entered = prompt(`Confirm cash collected from customer for Order #${order.id.slice(-8)} (Expected ₹${order.totalAmount}):`, String(order.totalAmount));
      if (entered === null) return;
      payload.collectedAmount = Number(entered);
      payload.collectionProof = `Cash collected ₹${entered} at doorstep`;
    } else if (nextStatus === 'DELIVERY_FAILED' || nextStatus === 'COD_REFUSED') {
      const reason = prompt(`Enter reason for ${nextStatus}:`, nextStatus === 'COD_REFUSED' ? 'Customer refused COD delivery' : 'Customer unreachable');
      if (reason === null) return;
      payload.reason = reason;
    }

    try {
      const res = await fetch(`/api/delivery-partners/orders/${order.id}/status`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update delivery status');
      notify(data.message || 'Delivery updated', 'success');
      loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    }
  };

  const pendingRemitOrders = orders.filter(
    (o) => o.paymentMethod === 'COD' && ['Collected', 'Pending Remittance'].includes(o.codStatus)
  );
  const selectedExpectedTotal = pendingRemitOrders
    .filter((o) => selectedCodOrderIds.includes(o.id))
    .reduce((sum, o) => sum + Number(o.collectedAmount || o.totalAmount || 0), 0);

  const handleSubmitRemittance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCodOrderIds.length === 0) {
      notify('Select at least one collected COD order to remit', 'error');
      return;
    }
    if (!remitReference.trim()) {
      notify('Enter a cash deposit / UPI remittance reference', 'error');
      return;
    }
    setSubmittingRemit(true);
    try {
      const res = await fetch('/api/delivery-partners/cod/remit', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          orderIds: selectedCodOrderIds,
          remittedAmount: selectedExpectedTotal,
          remittanceReference: remitReference.trim(),
          proofNote: remitProof.trim() || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to submit COD remittance');
      notify(data.message || 'COD remittance submitted for reconciliation', 'success');
      setSelectedCodOrderIds([]);
      setRemitReference('');
      setRemitProof('');
      loadData();
    } catch (err: any) {
      notify(err.message, 'error');
    } finally {
      setSubmittingRemit(false);
    }
  };

  // Pending / Rejected Approval Screen
  if (!partner || partner.verificationStatus !== 'APPROVED') {
    const isRejected = partner?.verificationStatus === 'REJECTED';
    return (
      <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center p-6 font-sans text-[var(--text)]">
        <div className="max-w-md w-full bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-8 shadow-sm text-center space-y-5">
          <div className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${isRejected ? 'bg-red-500/10 text-red-500' : 'bg-orange-500/10 text-[#FF6B35]'}`}>
            {isRejected ? <XCircle className="w-8 h-8" /> : <Truck className="w-8 h-8" />}
          </div>
          <h2 className="text-xl font-black">
            {isRejected ? 'Delivery Partner Application Rejected' : 'Delivery Partner Verification Pending'}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {isRejected
              ? (partner?.rejectionReason || 'Your application was not approved.')
              : 'Your delivery partner & payout account details are under review by Craffle Admin.'}
          </p>
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              onClick={loadPartnerProfile}
              className="w-full py-3 bg-[#FF6B35] hover:bg-orange-600 text-white font-bold rounded-xl text-sm"
            >
              Refresh Application Status
            </button>
            <button
              onClick={onLogout}
              className="w-full py-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-sm font-bold"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const summary = earningsData?.summary || {
    assignedDeliveries: 0,
    completedDeliveries: 0,
    codCashCollected: 0,
    cashRemittancePending: 0,
    verifiedRemittances: 0,
    totalDeliveryEarnings: 0,
    pendingPayouts: 0,
    successfulPayouts: 0,
    failedPayouts: 0
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] font-sans pb-16 text-[var(--text)]">
      {/* Header */}
      <header className="bg-[var(--panel)] border-b border-[var(--border)] sticky top-0 z-30 shadow-xs">
        <div className="max-w-[1440px] mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#FF6B35] rounded-2xl text-white">
              <Truck className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xl font-black font-serif flex items-center gap-2">
                Craffle <span className="px-2 py-0.5 bg-[#FF6B35] text-white text-[10px] rounded font-mono uppercase">Delivery Partner</span>
              </span>
              <p className="text-xs text-[var(--muted)] font-semibold">{partner.fullName} ({user?.email})</p>
            </div>
          </div>

          <nav className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('deliveries')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ${activeTab === 'deliveries' ? 'bg-[#FF6B35] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'}`}
            >
              Deliveries ({orders.length})
            </button>
            <button
              onClick={() => setActiveTab('remittance')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ${activeTab === 'remittance' ? 'bg-[#FF6B35] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'}`}
            >
              COD Remittance ({pendingRemitOrders.length})
            </button>
            <button
              onClick={() => setActiveTab('payouts')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold ${activeTab === 'payouts' ? 'bg-[#FF6B35] text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'}`}
            >
              Payouts Ledger
            </button>
            <button
              onClick={loadData}
              className="p-2 border border-[var(--border)] rounded-xl hover:bg-[var(--bg-secondary)]"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onLogout}
              className="px-4 py-2 border border-[var(--border)] rounded-xl text-xs sm:text-sm font-bold hover:bg-[var(--bg-secondary)]"
            >
              Exit
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-6 mt-8 space-y-8">
        {/* 9 REQUIRED DELIVERY PARTNER METRICS */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Assigned Deliveries</span>
            <p className="text-2xl font-black mt-1">{summary.assignedDeliveries}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Completed Deliveries</span>
            <p className="text-2xl font-black text-emerald-500 mt-1">{summary.completedDeliveries}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">COD Cash Collected</span>
            <p className="text-2xl font-black mt-1">₹{summary.codCashCollected}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Remittance Pending</span>
            <p className="text-2xl font-black text-amber-500 mt-1">₹{summary.cashRemittancePending}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Verified Remittances</span>
            <p className="text-2xl font-black text-emerald-500 mt-1">₹{summary.verifiedRemittances}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Total Delivery Earnings</span>
            <p className="text-2xl font-black text-[#FF6B35] mt-1">₹{summary.totalDeliveryEarnings}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Pending Payouts</span>
            <p className="text-2xl font-black text-amber-500 mt-1">₹{summary.pendingPayouts}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Successful Payouts</span>
            <p className="text-2xl font-black text-emerald-500 mt-1">₹{summary.successfulPayouts}</p>
          </div>
          <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl">
            <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Failed Payouts</span>
            <p className="text-2xl font-black text-red-500 mt-1">₹{summary.failedPayouts}</p>
          </div>
        </div>

        {/* TAB 1: ASSIGNED DELIVERIES */}
        {activeTab === 'deliveries' && (
          <div className="space-y-4">
            <h3 className="text-lg font-black">Assigned Home Deliveries</h3>
            {orders.length === 0 ? (
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-12 text-center text-sm text-[var(--muted)]">
                No home deliveries assigned to you yet. (Self-pickup orders never assign delivery partners.)
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {orders.map((o) => (
                  <div key={o.id} className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl p-6 space-y-4">
                    <div className="flex justify-between items-start border-b border-[var(--border)] pb-3">
                      <div>
                        <span className="font-mono font-black text-sm">Order #{o.id.slice(-8)}</span>
                        <div className="text-xs text-[var(--muted)]">{o.sellerName} → {o.customerName}</div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-orange-500/10 text-[#FF6B35] text-xs font-black">
                        {o.orderStatus}
                      </span>
                    </div>

                    <div className="text-xs space-y-1.5 text-[var(--text-secondary)]">
                      <p className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#FF6B35]" /> Drop: {o.address}</p>
                      <p className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-[var(--muted)]" /> Customer: {o.phone}</p>
                      <p className="font-bold text-[var(--text)]">
                        Payment: {o.paymentMethod} • Collect: ₹{o.paymentMethod === 'COD' ? o.totalAmount : 0} • Delivery Payout: ₹{o.deliveryPartnerPayout}
                      </p>
                      {o.paymentMethod === 'COD' && (
                        <p className="text-amber-500 font-bold">COD Status: {o.codStatus}</p>
                      )}
                      <p className="text-[var(--muted)]">Payout Status: {o.payoutStatus} {o.payoutUtr ? `(${o.payoutUtr})` : ''}</p>
                    </div>

                    {!['Delivered', 'Cancelled', 'Returned', 'Delivery Failed'].includes(o.orderStatus) && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
                        {o.orderStatus !== 'Out for Delivery' && (
                          <button
                            onClick={() => handleStatusUpdate(o, 'OUT_FOR_DELIVERY')}
                            className="px-3.5 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold"
                          >
                            Start Out for Delivery
                          </button>
                        )}
                        <button
                          onClick={() => handleStatusUpdate(o, 'DELIVERED')}
                          className="px-3.5 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold"
                        >
                          {o.paymentMethod === 'COD' ? `Mark Delivered & Collect ₹${o.totalAmount}` : 'Mark Delivered'}
                        </button>
                        <button
                          onClick={() => handleStatusUpdate(o, o.paymentMethod === 'COD' ? 'COD_REFUSED' : 'DELIVERY_FAILED')}
                          className="px-3.5 py-2 bg-red-500/10 text-red-500 rounded-xl text-xs font-bold"
                        >
                          {o.paymentMethod === 'COD' ? 'COD Refused' : 'Delivery Failed'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: COD REMITTANCE */}
        {activeTab === 'remittance' && (
          <div className="space-y-6">
            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-6 space-y-4">
              <h3 className="text-base font-black">Remit Collected COD Cash to Craffle</h3>
              {pendingRemitOrders.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">No COD collections awaiting remittance.</p>
              ) : (
                <form onSubmit={handleSubmitRemittance} className="space-y-4">
                  <div className="space-y-2">
                    {pendingRemitOrders.map((o) => {
                      const checked = selectedCodOrderIds.includes(o.id);
                      return (
                        <label key={o.id} className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] cursor-pointer text-xs">
                          <span className="flex items-center gap-2 font-bold">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedCodOrderIds([...selectedCodOrderIds, o.id]);
                                else setSelectedCodOrderIds(selectedCodOrderIds.filter((id) => id !== o.id));
                              }}
                            />
                            Order #{o.id.slice(-8)} ({o.sellerName})
                          </span>
                          <span className="font-black text-[#FF6B35]">₹{o.collectedAmount || o.totalAmount}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Remittance / UPI Deposit Reference"
                      value={remitReference}
                      onChange={(e) => setRemitReference(e.target.value)}
                      className="px-3 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-xs font-semibold"
                    />
                    <input
                      type="text"
                      placeholder="Optional deposit note"
                      value={remitProof}
                      onChange={(e) => setRemitProof(e.target.value)}
                      className="px-3 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingRemit || selectedExpectedTotal <= 0}
                    className="px-5 py-2.5 bg-[#FF6B35] text-white font-bold rounded-xl text-xs disabled:opacity-50"
                  >
                    {submittingRemit ? 'Submitting...' : `Submit Remittance (₹${selectedExpectedTotal})`}
                  </button>
                </form>
              )}
            </div>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-6 space-y-3">
              <h4 className="font-black text-sm">Your Submitted Remittances</h4>
              {(earningsData?.remittances || []).map((r: any) => (
                <div key={r.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] text-xs flex justify-between items-center">
                  <div>
                    <span className="font-mono font-bold">{r.remittanceReference}</span>
                    <span className="ml-2 text-[var(--muted)]">{(r.orderIds || []).length} order(s)</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-black">₹{r.remittedAmount}</span>
                    <span className="px-2 py-0.5 rounded bg-[var(--panel)] text-[10px] font-black uppercase">{r.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: PAYOUTS LEDGER */}
        {activeTab === 'payouts' && (
          <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-black">Delivery Partner Payout History</h3>
            {(earningsData?.payouts || []).length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No delivery payouts generated yet. Payouts unlock when home deliveries are completed and verified.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-semibold">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--muted)] uppercase">
                      <th className="py-2.5">ORDER</th>
                      <th>MODE</th>
                      <th>EARNED AMOUNT</th>
                      <th>STATUS</th>
                      <th>UTR / TRANSFER REF</th>
                      <th>DATE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {(earningsData?.payouts || []).map((p: any) => (
                      <tr key={p.id}>
                        <td className="py-3 font-mono font-bold">#{String(p.orderId).slice(-8)}</td>
                        <td>{p.payoutMode}</td>
                        <td className="font-black text-emerald-500">₹{p.amount}</td>
                        <td>
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[10px] font-black uppercase">{p.status}</span>
                        </td>
                        <td className="font-mono">{p.utr || p.razorpayTransferId || '—'}</td>
                        <td className="text-[var(--muted)]">{new Date(p.paidAt || p.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
