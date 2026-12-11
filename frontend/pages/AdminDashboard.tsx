/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ShoppingBag, ShieldCheck, Users, Clipboard, Star, 
  Settings, Check, X, RefreshCw, Eye, AlertCircle, 
  MessageSquare, DollarSign, ArrowRight, CornerDownRight, CheckCircle2,
  Percent, RotateCcw, Send, History, Truck, Banknote
} from 'lucide-react';
import { User, Seller, Product, SupportTicket, Order } from '@shared/types';

interface AdminDashboardProps {
  user: any;
  token: string;
  onLogout: () => void;
}

export default function AdminDashboard({ user, token, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<'sellers' | 'users' | 'tickets' | 'ledger'>('sellers');
  const [sellerStatusFilter, setSellerStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');

  // Stats Card
  const [stats, setStats] = useState({
    customersCount: 0,
    sellersCount: 0,
    pendingSellersCount: 0,
    productsCount: 0,
    ordersCount: 0,
    platformRevenue: 0,
    commissionRate: 0
  });

  // Commission & Payout Dashboard State
  const [ledgerSubTab, setLedgerSubTab] = useState<'orders' | 'payouts' | 'delivery' | 'cod' | 'revenue' | 'audit'>('orders');
  const [commissionSummary, setCommissionSummary] = useState<any>(null);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [financialLedger, setFinancialLedger] = useState<any[]>([]);
  const [adminRevenues, setAdminRevenues] = useState<any[]>([]);
  const [deliveryPartners, setDeliveryPartners] = useState<any[]>([]);
  const [deliveryPayouts, setDeliveryPayouts] = useState<any[]>([]);
  const [codData, setCodData] = useState<{ remittances: any[]; collections: any[] }>({ remittances: [], collections: [] });

  // Editable Meesho-Model Fee Configuration state
  const [feeForm, setFeeForm] = useState({
    serviceFeeType: 'FIXED' as 'FIXED' | 'PERCENTAGE',
    serviceFeeValue: '30',
    feeCalculationBasis: 'PER_ORDER' as 'PRODUCT_SUBTOTAL' | 'PER_ORDER',
    applyToHomeDelivery: true,
    applyToSelfPickup: true,
    cancellationFee: '0',
    returnFee: '0',
    adminSharePercentage: '20',
    deliveryPricingMode: 'FIXED' as 'FIXED' | 'DISTANCE_BASED',
    baseDeliveryFee: '29',
    perKmDeliveryFee: '0',
    freeDeliveryThreshold: '500',
    deliveryPartnerPayoutMode: 'FIXED' as 'FIXED' | 'DISTANCE_BASED',
    baseDeliveryPartnerPayout: '25',
    perKmDeliveryPartnerPayout: '0',
    taxRatePercentage: '0',
    effectiveFrom: ''
  });
  const [commissionReasonInput, setCommissionReasonInput] = useState('');
  const [savingCommissionRate, setSavingCommissionRate] = useState(false);
  const [commissionMessage, setCommissionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<any>(null);
  const [distributionRef, setDistributionRef] = useState('');

  // Database lists
  const [users, setUsers] = useState<User[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [orders, setOrders] = useState<any[]>([]);

  const [loading, setLoading] = useState(false);

  // Selected Detail States
  const [selectedSeller, setSelectedSeller] = useState<Seller | null>(null);
  const [rejectionComment, setRejectionComment] = useState('');
  const [showRejectionForm, setShowRejectionForm] = useState(false);

  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [adminReplyText, setAdminReplyText] = useState('');

  // Add Admin State
  const [showAddAdmin, setShowAddAdmin] = useState(false);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');

  // Fetch full system statistics
  const fetchAdminStats = async () => {
    try {
      const res = await fetch('/api/admin/stats', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch Users
  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/admin/users', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch Sellers
  const fetchSellers = async () => {
    try {
      const res = await fetch('/api/admin/sellers', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setSellers(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch Tickets
  const fetchTickets = async () => {
    try {
      const res = await fetch('/api/admin/tickets', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setTickets(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch Orders
  const fetchOrders = async () => {
    try {
      const res = await fetch('/api/admin/orders', {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setOrders(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Fetch Finance Summary, Fee Config, Payouts, Delivery, COD, Revenue & Ledger
  const fetchCommissionData = async () => {
    try {
      const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
      const [sumRes, payRes, audRes, revRes, dpRes, dpPayRes, codRes, ledRes] = await Promise.all([
        fetch('/api/admin/finance/summary', { headers }),
        fetch('/api/admin/payouts', { headers }),
        fetch('/api/admin/commission/audit?limit=50', { headers }),
        fetch('/api/admin/revenue', { headers }),
        fetch('/api/admin/delivery-partners', { headers }),
        fetch('/api/admin/delivery-payouts', { headers }),
        fetch('/api/admin/cod/remittances', { headers }),
        fetch('/api/admin/ledger?limit=80', { headers })
      ]);
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        setCommissionSummary(sumData);
        const cfg = sumData.feeConfig;
        if (cfg) {
          setFeeForm({
            serviceFeeType: cfg.serviceFeeType || 'FIXED',
            serviceFeeValue: String(cfg.serviceFeeValue ?? 0),
            feeCalculationBasis: cfg.feeCalculationBasis || 'PER_ORDER',
            applyToHomeDelivery: cfg.applyToHomeDelivery !== false,
            applyToSelfPickup: Boolean(cfg.applyToSelfPickup),
            cancellationFee: String(cfg.cancellationFee ?? 0),
            returnFee: String(cfg.returnFee ?? 0),
            adminSharePercentage: String(cfg.adminSharePercentage ?? 0),
            deliveryPricingMode: cfg.deliveryPricingMode || 'FIXED',
            baseDeliveryFee: String(cfg.baseDeliveryFee ?? 29),
            perKmDeliveryFee: String(cfg.perKmDeliveryFee ?? 0),
            freeDeliveryThreshold: String(cfg.freeDeliveryThreshold ?? 500),
            deliveryPartnerPayoutMode: cfg.deliveryPartnerPayoutMode || 'FIXED',
            baseDeliveryPartnerPayout: String(cfg.baseDeliveryPartnerPayout ?? 25),
            perKmDeliveryPartnerPayout: String(cfg.perKmDeliveryPartnerPayout ?? 0),
            taxRatePercentage: String(cfg.taxRatePercentage ?? 0),
            effectiveFrom: cfg.effectiveFrom ? new Date(cfg.effectiveFrom).toISOString().slice(0, 16) : ''
          });
        }
      }
      if (payRes.ok) setPayouts(await payRes.json());
      if (audRes.ok) setAuditLogs(await audRes.json());
      if (revRes.ok) setAdminRevenues(await revRes.json());
      if (dpRes.ok) setDeliveryPartners(await dpRes.json());
      if (dpPayRes.ok) setDeliveryPayouts(await dpPayRes.json());
      if (codRes.ok) setCodData(await codRes.json());
      if (ledRes.ok) setFinancialLedger(await ledRes.json());
    } catch (err) {
      console.error(err);
    }
  };

  const loadAllData = () => {
    setLoading(true);
    Promise.all([
      fetchAdminStats(),
      fetchUsers(),
      fetchSellers(),
      fetchTickets(),
      fetchOrders(),
      fetchCommissionData()
    ]).finally(() => setLoading(false));
  };

  const handleSaveFeeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCommissionRate(true);
    setCommissionMessage(null);
    try {
      const res = await fetch('/api/admin/fee-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          productSalesCommissionRate: 0,
          serviceFeeType: feeForm.serviceFeeType,
          serviceFeeValue: Number(feeForm.serviceFeeValue),
          feeCalculationBasis: feeForm.feeCalculationBasis,
          applyToHomeDelivery: feeForm.applyToHomeDelivery,
          applyToSelfPickup: feeForm.applyToSelfPickup,
          cancellationFee: Number(feeForm.cancellationFee),
          returnFee: Number(feeForm.returnFee),
          adminSharePercentage: Number(feeForm.adminSharePercentage),
          deliveryPricingMode: feeForm.deliveryPricingMode,
          baseDeliveryFee: Number(feeForm.baseDeliveryFee),
          perKmDeliveryFee: Number(feeForm.perKmDeliveryFee),
          freeDeliveryThreshold: Number(feeForm.freeDeliveryThreshold),
          deliveryPartnerPayoutMode: feeForm.deliveryPartnerPayoutMode,
          baseDeliveryPartnerPayout: Number(feeForm.baseDeliveryPartnerPayout),
          perKmDeliveryPartnerPayout: Number(feeForm.perKmDeliveryPartnerPayout),
          taxRatePercentage: Number(feeForm.taxRatePercentage),
          effectiveFrom: feeForm.effectiveFrom ? new Date(feeForm.effectiveFrom).toISOString() : undefined,
          reason: commissionReasonInput.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update fee config');
      setCommissionMessage({ type: 'success', text: data.message || 'Fee configuration saved' });
      setCommissionReasonInput('');
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    } finally {
      setSavingCommissionRate(false);
    }
  };

  const handleApprovePartner = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/delivery-partners/${id}/approve`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCommissionMessage({ type: 'success', text: data.message });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleRejectPartner = async (id: string) => {
    const reason = prompt('Reason for rejection:', 'Verification incomplete');
    if (reason === null) return;
    try {
      const res = await fetch(`/api/admin/delivery-partners/${id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ reason })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCommissionMessage({ type: 'success', text: data.message });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleAssignDeliveryPartner = async (orderId: string, deliveryPartnerId: string) => {
    if (!deliveryPartnerId) return;
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/assign-delivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ deliveryPartnerId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to assign partner');
      setCommissionMessage({ type: 'success', text: 'Delivery partner assigned' });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleMarkDeliveryPayoutPaid = async (dpPayoutId: string) => {
    const utr = prompt('Enter bank UTR reference for delivery partner payout:');
    if (!utr || !utr.trim()) return;
    try {
      const res = await fetch(`/api/admin/delivery-payouts/${dpPayoutId}/mark-paid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ utr: utr.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCommissionMessage({ type: 'success', text: data.message });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleReconcileCodRemittance = async (id: string, approved: boolean) => {
    const note = approved ? 'Verified matched remittance' : (prompt('Rejection / mismatch note:') || 'Flagged by admin');
    try {
      const res = await fetch(`/api/admin/cod/remittances/${id}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ approved, note })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCommissionMessage({ type: data.reconciled ? 'success' : 'error', text: data.message });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleReconcileCodSelfPickup = async (orderId: string) => {
    const reference = prompt('Enter service fee collection / deduction reference:');
    if (!reference || !reference.trim()) return;
    try {
      const res = await fetch(`/api/admin/cod/self-pickup/${orderId}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ reference: reference.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCommissionMessage({ type: 'success', text: data.message });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleDistributeAdminRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!distributionRef.trim()) return;
    try {
      const res = await fetch('/api/admin/revenue/distribute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ reference: distributionRef.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setCommissionMessage({ type: 'success', text: data.message });
      setDistributionRef('');
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleProcessPayoutRoute = async (payoutId: string) => {
    setCommissionMessage(null);
    try {
      const res = await fetch(`/api/admin/payouts/${payoutId}/process`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Route payout failed');
      setCommissionMessage({ type: 'success', text: data.message || 'Payout processed via Razorpay Route' });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
      loadAllData();
    }
  };

  const handleMarkPayoutManualPaid = async (payoutId: string) => {
    const utr = prompt('Enter verified bank UTR / settlement reference number:');
    if (!utr || !utr.trim()) return;
    setCommissionMessage(null);
    try {
      const res = await fetch(`/api/admin/payouts/${payoutId}/mark-paid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ utr: utr.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to mark payout as Paid');
      setCommissionMessage({ type: 'success', text: data.message || 'Payout settled and seller notified' });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  const handleRefundOrder = async (orderId: string) => {
    const reason = prompt('Enter refund / cancellation reason:', 'Admin initiated refund');
    if (reason === null) return;
    setCommissionMessage(null);
    try {
      const res = await fetch(`/api/admin/payments/refund/${orderId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ reason })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refund failed');
      setCommissionMessage({ type: 'success', text: data.message || 'Refund processed and commission reversed' });
      loadAllData();
    } catch (err: any) {
      setCommissionMessage({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    loadAllData();
  }, [token]);

  // Handle Seller Verification Approval
  const handleApproveSeller = async (id: string) => {
    if (!confirm('Are you sure you want to approve and onboard this seller?')) return;

    try {
      const res = await fetch(`/api/admin/sellers/approve/${id}`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      });

      if (res.ok) {
        setSelectedSeller(null);
        loadAllData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Handle Seller Verification Rejection
  const handleRejectSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeller || !rejectionComment) return;

    try {
      const res = await fetch(`/api/admin/sellers/reject/${selectedSeller.id}`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ comment: rejectionComment })
      });

      if (res.ok) {
        setSelectedSeller(null);
        setRejectionComment('');
        setShowRejectionForm(false);
        loadAllData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Handle toggle user status (Verification / Ban)
  const handleToggleUserVerify = async (userId: string, isVerified: boolean) => {
    try {
      const res = await fetch(`/api/admin/users/toggle-verify/${userId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isVerified: !isVerified })
      });

      if (res.ok) {
        fetchUsers();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Handle Add New Admin
  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/admin/users/create-admin', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          name: newAdminName,
          email: newAdminEmail,
          password: newAdminPassword
        })
      });
      if (res.ok) {
        setShowAddAdmin(false);
        setNewAdminName('');
        setNewAdminEmail('');
        setNewAdminPassword('');
        fetchUsers();
      } else {
        const data = await res.json();
        alert(data.error || 'Failed to add admin');
      }
    } catch (err) {
      console.error(err);
      alert('Network error while adding admin');
    }
  };

  // Handle Support Ticket Response
  const handleTicketReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !adminReplyText) return;

    try {
      const res = await fetch(`/api/support/tickets/${selectedTicket.id}/reply`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          senderId: user.id || 'admin',
          senderName: user.name || 'Craffle Head Admin',
          senderRole: 'ADMIN',
          message: adminReplyText
        })
      });

      if (res.ok) {
        const data = await res.json();
        setSelectedTicket(data.ticket);
        setAdminReplyText('');
        fetchTickets();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Handle ticket resolution toggle
  const handleResolveTicket = async (ticketId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'OPEN' ? 'RESOLVED' : 'OPEN';
    try {
      const res = await fetch(`/api/admin/tickets/${ticketId}/status`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ status: nextStatus })
      });

      if (res.ok) {
        const data = await res.json();
        if (selectedTicket?.id === ticketId) {
          setSelectedTicket(data.ticket);
        }
        fetchTickets();
      }
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] font-sans pb-24 text-[var(--text)]">
      {/* Admin Navbar */}
      <header className="bg-[var(--panel)] text-[var(--text)] border-b border-[var(--border)] sticky top-0 z-30 shadow-xs">
        <div className="w-full max-w-[1680px] mx-auto px-6 lg:px-12 h-20 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 bg-[#FF6B35] rounded-2xl text-white shadow-sm shadow-orange-500/20">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xl sm:text-2xl font-black font-serif flex items-center gap-2 text-[var(--text)] tracking-tight">
                Craffle <span className="px-2 py-0.5 bg-[#FF6B35] text-[10px] sm:text-[11px] rounded-md font-mono font-black tracking-widest text-white uppercase">Control Panel</span>
              </span>
              <p className="text-xs text-[var(--muted)] font-semibold mt-0.5">{user.email} (Super Admin)</p>
            </div>
          </div>

          <nav className="flex items-center gap-2 sm:gap-3">
            <button 
              onClick={() => setActiveTab('sellers')}
              className={`px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all ${activeTab === 'sellers' ? 'bg-[#FF6B35] text-white shadow-sm shadow-orange-500/30' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--border)]'}`}
            >
              Verify Cooks ({stats.pendingSellersCount})
            </button>
            <button 
              onClick={() => setActiveTab('users')}
              className={`px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all ${activeTab === 'users' ? 'bg-[#FF6B35] text-white shadow-sm shadow-orange-500/30' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--border)]'}`}
            >
              User Registry
            </button>
            <button 
              onClick={() => setActiveTab('tickets')}
              className={`px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all ${activeTab === 'tickets' ? 'bg-[#FF6B35] text-white shadow-sm shadow-orange-500/30' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--border)]'}`}
            >
              Helpdesk Routing
              {tickets.filter(t => t.status === 'OPEN').length > 0 && (
                <span className="ml-2 px-2 py-0.5 bg-red-500 text-[10px] text-white rounded-full font-black">
                  {tickets.filter(t => t.status === 'OPEN').length}
                </span>
              )}
            </button>
            <button 
              onClick={() => setActiveTab('ledger')}
              className={`px-4 py-2 sm:px-5 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all ${activeTab === 'ledger' ? 'bg-[#FF6B35] text-white shadow-sm shadow-orange-500/30' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--border)]'}`}
            >
              Split Ledger
            </button>
            <button 
              onClick={onLogout}
              className="px-4 py-2 border border-[var(--border)] hover:bg-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)] font-bold text-xs sm:text-sm rounded-xl transition-colors ml-1"
            >
              Exit
            </button>
          </nav>
        </div>
      </header>

      {/* Main Container */}
      <main className="w-full max-w-[1680px] mx-auto px-6 lg:px-12 mt-8 space-y-8">
        
        {/* TOP METRICS GRIDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
          <div className="bg-[var(--panel)] p-7 lg:p-8 border border-[var(--border)] rounded-3xl shadow-sm hover:shadow-md transition-shadow flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs sm:text-sm font-bold text-[var(--muted)] uppercase tracking-wider block">Verified Sellers</span>
              <h3 className="text-3xl sm:text-4xl font-black text-[var(--text)]">{stats.sellersCount}</h3>
            </div>
            <div className="p-3.5 sm:p-4 bg-[var(--bg-secondary)] rounded-2xl text-[var(--text-secondary)] border border-[var(--border)]">
              <Users className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
          </div>

          <div className="bg-[var(--panel)] p-7 lg:p-8 border border-[var(--border)] rounded-3xl shadow-sm hover:shadow-md transition-shadow flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs sm:text-sm font-bold text-[var(--muted)] uppercase tracking-wider block">Verification Pending</span>
              <h3 className="text-3xl sm:text-4xl font-black text-[#FF6B35]">{stats.pendingSellersCount}</h3>
            </div>
            <div className="p-3.5 sm:p-4 bg-amber-500/10 rounded-2xl text-amber-500 border border-amber-500/20 animate-pulse">
              <AlertCircle className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
          </div>

          <div className="bg-[var(--panel)] p-7 lg:p-8 border border-[var(--border)] rounded-3xl shadow-sm hover:shadow-md transition-shadow flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs sm:text-sm font-bold text-[var(--muted)] uppercase tracking-wider block">Total Items Listed</span>
              <h3 className="text-3xl sm:text-4xl font-black text-[var(--text)]">{stats.productsCount}</h3>
            </div>
            <div className="p-3.5 sm:p-4 bg-blue-500/10 rounded-2xl text-blue-500 border border-blue-500/20">
              <Clipboard className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
          </div>

          <div className="bg-[var(--panel)] p-7 lg:p-8 border border-[var(--border)] rounded-3xl shadow-sm hover:shadow-md transition-shadow flex items-center justify-between">
            <div className="space-y-1">
              <span className="text-xs sm:text-sm font-bold text-[var(--muted)] uppercase tracking-wider block">Platform Commission Cut</span>
              <h3 className="text-3xl sm:text-4xl font-black text-[var(--text)]">₹{stats.platformRevenue}</h3>
            </div>
            <div className="p-3.5 sm:p-4 bg-emerald-500/10 rounded-2xl text-emerald-500 border border-emerald-500/20">
              <DollarSign className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
          </div>
        </div>

        {/* TAB 1: PENDING SELLER ONBOARDING VERIFICATION */}
        {activeTab === 'sellers' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-[var(--border)]">
              <div>
                <h3 className="text-xl sm:text-2xl font-black text-[var(--text)]">Seller Onboarding & Review</h3>
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">Manual administrative approval and verification pipeline</p>
              </div>

              {/* Status Filter Badges */}
              <div className="flex items-center gap-2 bg-[var(--bg-secondary)] border border-[var(--border)] p-1.5 rounded-2xl text-xs sm:text-sm font-semibold">
                {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map(tab => (
                  <button
                    key={tab}
                    onClick={() => setSellerStatusFilter(tab)}
                    className={`px-4 py-2 rounded-xl transition-all ${
                      sellerStatusFilter === tab 
                        ? 'bg-[var(--panel)] text-[var(--text)] shadow-sm font-black' 
                        : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
                    }`}
                  >
                    {tab === 'PENDING' ? 'Pending' : tab === 'APPROVED' ? 'Approved' : tab === 'REJECTED' ? 'Rejected' : 'All'}
                    <span className="ml-1.5 text-xs opacity-75">
                      ({tab === 'ALL' ? sellers.length : sellers.filter(s => s.adminApprovalStatus === tab).length})
                    </span>
                  </button>
                ))}
                <button onClick={loadAllData} className="p-2 text-[var(--text-secondary)] hover:text-[var(--text)] rounded-xl hover:bg-[var(--panel)] transition-all ml-1" title="Refresh">
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {loading ? (
              <div className="flex justify-center items-center py-28">
                <div className="w-12 h-12 border-4 border-[var(--border)] border-t-[#FF6B35] rounded-full animate-spin" />
              </div>
            ) : sellers.filter(s => sellerStatusFilter === 'ALL' || s.adminApprovalStatus === sellerStatusFilter).length === 0 ? (
              <div className="bg-[var(--panel)] p-16 sm:p-24 border border-[var(--border)] text-center rounded-3xl space-y-4 shadow-xs">
                <div className="w-20 h-20 bg-orange-500/10 border border-orange-500/20 text-[#FF6B35] rounded-3xl flex items-center justify-center mx-auto shadow-inner">
                  <ShieldCheck className="w-10 h-10" />
                </div>
                <h4 className="font-black text-xl sm:text-2xl text-[var(--text)]">No seller applications in {sellerStatusFilter.toLowerCase()} status</h4>
                <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                  All registered seller applications under this filter have been processed and synchronized.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-8">
                {sellers.filter(s => sellerStatusFilter === 'ALL' || s.adminApprovalStatus === sellerStatusFilter).map((s) => (
                  <div key={s.id} className="bg-[var(--panel)] rounded-3xl border border-[var(--border)] shadow-sm hover:shadow-md transition-all p-7 space-y-5">
                    <div className="flex justify-between items-start gap-4">
                      <div>
                        <span className="text-[10px] sm:text-xs font-bold text-[var(--muted)] uppercase tracking-wider block mb-1">APPLICATION ID: #{s.id}</span>
                        <h4 className="font-black text-[var(--text)] text-lg sm:text-xl">{s.name || s.businessName}</h4>
                        <p className="text-sm text-[#FF6B35] font-extrabold mt-0.5">{s.category}</p>
                      </div>
                      <span className={`px-3 py-1 rounded-xl text-xs font-black border uppercase tracking-wider ${
                        s.adminApprovalStatus === 'APPROVED' ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' :
                        s.adminApprovalStatus === 'REJECTED' ? 'bg-red-500/10 text-red-500 border-red-500/20' :
                        'bg-amber-500/10 text-amber-500 border-amber-500/20'
                      }`}>
                        {s.adminApprovalStatus || 'PENDING'}
                      </span>
                    </div>

                    <div className="text-xs sm:text-sm font-semibold space-y-2 bg-[var(--bg-secondary)] p-4 sm:p-5 rounded-2xl text-[var(--text-secondary)] leading-relaxed border border-[var(--border)]">
                      <p><strong className="text-[var(--muted)]">Registered Email:</strong> {s.email || (s.userId as any)?.email || 'N/A'}</p>
                      <p><strong className="text-[var(--muted)]">Contact Phone:</strong> {s.phone || 'N/A'}</p>
                      <p><strong className="text-[var(--muted)]">Kitchen Address:</strong> {s.address}</p>
                      <p><strong className="text-[var(--muted)]">Aadhaar (ID):</strong> {s.governmentId || 'Provided for review'}</p>
                      <p className="flex flex-col">
                        <span><strong className="text-[var(--muted)]">Bank Settlement Details:</strong></span>
                        <span className="pl-3 font-normal mt-0.5 text-[var(--text)]">
                          Bank: {s.bankName || 'Provided'} | A/C: {s.bankDetails || 'Submitted for review'}
                        </span>
                      </p>
                      {s.rejectionReason && (
                        <p className="mt-2 pt-2 border-t border-[var(--border)] text-red-500">
                          <strong>Rejection Reason:</strong> {s.rejectionReason}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-xs sm:text-sm text-[var(--muted)] font-medium">
                        Submitted: {s.submittedAt || s.createdAt ? new Date(s.submittedAt || s.createdAt).toLocaleDateString() : 'Recent'}
                      </span>

                      <div className="flex items-center gap-2.5">
                        {s.adminApprovalStatus !== 'APPROVED' && (
                          <button 
                            onClick={() => handleApproveSeller(s.id)}
                            className="px-4 py-2 sm:px-5 sm:py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold text-xs sm:text-sm flex items-center gap-1.5 shadow-sm transition-all"
                            title="Approve Application"
                          >
                            <Check className="w-4 h-4" /> Approve
                          </button>
                        )}
                        {s.adminApprovalStatus !== 'REJECTED' && (
                          <button 
                            onClick={() => { setSelectedSeller(s); setShowRejectionForm(true); }}
                            className="px-4 py-2 sm:px-5 sm:py-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/20 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-all"
                            title="Reject Application"
                          >
                            <X className="w-4 h-4" /> Reject
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: USER ACCOUNT REGISTRY DATABASE */}
        {activeTab === 'users' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-2 border-b border-[var(--border)]">
              <div>
                <h3 className="text-xl sm:text-2xl font-black text-[var(--text)]">System User & Auth Registry</h3>
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">Manage customer profiles, seller accounts, and administrator provisioning</p>
              </div>
              <button 
                onClick={() => setShowAddAdmin(!showAddAdmin)}
                className="px-5 py-2.5 bg-[#FF6B35] text-white rounded-xl text-sm font-bold hover:bg-orange-600 transition-colors shadow-sm"
              >
                {showAddAdmin ? 'Cancel' : '+ Add New Admin'}
              </button>
            </div>

            <AnimatePresence>
              {showAddAdmin && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="bg-[var(--panel)] border border-[var(--border)] rounded-2xl overflow-hidden shadow-sm p-6"
                >
                  <form onSubmit={handleAddAdmin} className="flex flex-wrap items-end gap-5">
                    <div className="space-y-2 flex-1 min-w-[220px]">
                      <label className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider">Admin Name</label>
                      <input 
                        type="text" required value={newAdminName} onChange={(e) => setNewAdminName(e.target.value)}
                        placeholder="Super Admin Name"
                        className="w-full px-4 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl text-sm font-medium outline-none focus:border-[#FF6B35]"
                      />
                    </div>
                    <div className="space-y-2 flex-1 min-w-[220px]">
                      <label className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider">Admin Email</label>
                      <input 
                        type="email" required value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)}
                        placeholder="admin@craffle.com"
                        className="w-full px-4 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl text-sm font-medium outline-none focus:border-[#FF6B35]"
                      />
                    </div>
                    <div className="space-y-2 flex-1 min-w-[220px]">
                      <label className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider">Initial Password</label>
                      <input 
                        type="password" required value={newAdminPassword} onChange={(e) => setNewAdminPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 py-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl text-sm font-medium outline-none focus:border-[#FF6B35]"
                      />
                    </div>
                    <button type="submit" className="px-6 py-2.5 bg-[#FF6B35] hover:bg-[#e65a2a] text-white font-bold rounded-xl text-sm h-fit shadow-sm">
                      Create Admin
                    </button>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl overflow-hidden shadow-xs p-6">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm font-semibold leading-relaxed">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase tracking-wider">
                      <th className="py-3 px-3">ID</th>
                      <th className="px-3">NAME</th>
                      <th className="px-3">EMAIL</th>
                      <th className="px-3">ROLE TYPE</th>
                      <th className="px-3">EMAIL VERIFICATION</th>
                      <th className="px-3">CREATED DATE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-[var(--bg-secondary)] transition-colors">
                        <td className="py-4 px-3 text-[var(--muted)] font-mono font-bold text-xs">#{u.id}</td>
                        <td className="px-3 font-bold text-[var(--text)]">{u.name}</td>
                        <td className="px-3 text-[var(--text-secondary)] font-medium">{u.email}</td>
                        <td className="px-3">
                          <span className={`px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider ${u.role === 'ADMIN' ? 'bg-purple-500/10 text-purple-400' : u.role === 'SELLER' ? 'bg-orange-500/10 text-[#FF6B35]' : 'bg-[var(--border)] text-[var(--text)]'}`}>
                            {u.role}
                          </span>
                        </td>
                        <td className="px-3">
                          <button 
                            onClick={() => handleToggleUserVerify(u.id, u.isVerified)}
                            className={`px-3 py-1 rounded-lg font-bold text-xs uppercase tracking-wider transition-colors ${u.isVerified ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 hover:bg-red-500/10 hover:text-red-500' : 'bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-emerald-500/10 hover:text-emerald-500'}`}
                          >
                            {u.isVerified ? 'Verified ✓' : 'Unverified ✗'}
                          </button>
                        </td>
                        <td className="px-3 text-[var(--muted)] font-medium">{new Date(u.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: HELPDESK TICKETS ROUTING ROOM */}
        {activeTab === 'tickets' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-xl sm:text-2xl font-black text-[var(--text)]">Support Helpdesk & Complaints Desk</h3>
              <p className="text-sm text-[var(--text-secondary)] mt-0.5">Customer feedback, seller complaints, and conflict mediation room</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
              {/* Left Column: Tickets List */}
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl shadow-xs p-6 space-y-4">
                <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider block">Inbox Tickets</span>
                
                {tickets.length === 0 ? (
                  <p className="text-center py-16 text-sm text-[var(--muted)]">No support tickets.</p>
                ) : (
                  <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                    {tickets.map((t) => (
                      <div 
                        key={t.id} 
                        onClick={() => { setSelectedTicket(t); setAdminReplyText(''); }}
                        className={`p-4 border rounded-2xl cursor-pointer text-sm transition-all ${selectedTicket?.id === t.id ? 'border-[#FF6B35] bg-orange-500/10 shadow-xs' : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]'}`}
                      >
                        <div className="flex justify-between items-center mb-1.5">
                          <strong className="text-[var(--text)] font-bold truncate block max-w-[160px]">{t.subject}</strong>
                          <span className={`px-2 py-0.5 rounded-md font-bold uppercase text-[9px] ${t.status === 'OPEN' ? 'bg-orange-500/10 text-[#FF6B35] border border-orange-500/20' : 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'}`}>
                            {t.status}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">From: {t.senderName} ({t.senderRole})</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Right Column: Active Selected Conversation Thread */}
              <div className="md:col-span-2 bg-[var(--panel)] border border-[var(--border)] rounded-3xl shadow-xs p-7 flex flex-col justify-between min-h-[420px]">
                {selectedTicket ? (
                  <div className="space-y-5 flex-1 flex flex-col justify-between">
                    <div>
                      {/* Ticket Header Controls */}
                      <div className="flex justify-between items-center border-b border-[var(--border)] pb-4">
                        <div>
                          <span className="text-xs font-bold text-[#FF6B35] block">TICKET #{selectedTicket.id}</span>
                          <h4 className="font-black text-[var(--text)] text-base sm:text-lg">{selectedTicket.subject}</h4>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5">Sender: {selectedTicket.senderName} | Role: {selectedTicket.senderRole}</p>
                        </div>
                        <button 
                          onClick={() => handleResolveTicket(selectedTicket.id, selectedTicket.status)}
                          className={`px-4 py-2 rounded-xl font-bold text-xs sm:text-sm transition-all ${selectedTicket.status === 'OPEN' ? 'bg-emerald-500 text-white hover:bg-emerald-600 shadow-sm' : 'bg-[#FF6B35] text-white hover:bg-orange-600 shadow-sm'}`}
                        >
                          {selectedTicket.status === 'OPEN' ? 'Mark Resolved ✓' : 'Re-open Ticket'}
                        </button>
                      </div>

                      {/* Main Message */}
                      <div className="py-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                        <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider block mb-1.5">Opening Query</span>
                        <p className="bg-[var(--bg-secondary)] p-4 rounded-2xl border border-[var(--border)] text-[var(--text)]">{selectedTicket.message}</p>
                      </div>

                      {/* Conversation thread details */}
                      <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                        {selectedTicket.replies.map((rep) => (
                          <div key={rep.id} className={`p-3.5 rounded-2xl text-sm leading-relaxed max-w-[85%] ${rep.senderRole === 'ADMIN' ? 'bg-orange-500/10 text-[var(--text)] ml-auto border border-orange-500/20' : 'bg-[var(--bg-secondary)] text-[var(--text)] mr-auto border border-[var(--border)]'}`}>
                            <div className="flex justify-between items-center mb-1 text-xs font-bold text-[var(--muted)]">
                              <span>{rep.senderName}</span>
                              <span>{new Date(rep.createdAt).toLocaleTimeString()}</span>
                            </div>
                            <p>{rep.message}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Reply Form */}
                    <form onSubmit={handleTicketReplySubmit} className="flex gap-3 pt-4 border-t border-[var(--border)]">
                      <input 
                        type="text" required placeholder="Write official admin response..."
                        value={adminReplyText} onChange={(e) => setAdminReplyText(e.target.value)}
                        className="flex-1 px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl text-sm outline-none focus:bg-[var(--panel)] focus:ring-2 focus:ring-orange-500/20 focus:border-[#FF6B35]"
                      />
                      <button type="submit" className="px-6 py-3 bg-[#FF6B35] hover:bg-[#e65a2a] text-white font-bold rounded-xl text-sm transition-all shadow-sm">
                        Send Reply
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center text-[var(--muted)] py-20 space-y-3">
                    <MessageSquare className="w-12 h-12 text-[var(--muted)]" />
                    <p className="font-bold text-base text-[var(--text)]">No Helpdesk ticket selected</p>
                    <p className="text-xs sm:text-sm text-[var(--muted)] max-w-sm">Select any ticket from the left panel inbox to open replies routing channels.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: COMMISSION, PAYOUTS & SPLIT LEDGER */}
        {activeTab === 'ledger' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="text-xl sm:text-2xl font-black text-[var(--text)]">Commission & Seller Payout Dashboard</h3>
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                  Verified order commissions (product subtotal excluding delivery), Razorpay Route payouts, refunds, and audit logs
                </p>
              </div>
              <button
                onClick={loadAllData}
                className="px-4 py-2 bg-[var(--panel)] border border-[var(--border)] rounded-xl text-xs font-bold flex items-center gap-2 hover:bg-[var(--bg-secondary)]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Ledger
              </button>
            </div>

            {commissionMessage && (
              <div className={`p-4 rounded-2xl border text-xs sm:text-sm font-semibold flex items-center justify-between ${
                commissionMessage.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500'
                  : 'bg-red-500/10 border-red-500/20 text-red-500'
              }`}>
                <span>{commissionMessage.text}</span>
                <button onClick={() => setCommissionMessage(null)} className="ml-4 font-bold">Dismiss</button>
              </div>
            )}

            {/* 13 MEESHO-MODEL FINANCIAL KPI CARDS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Total Product Sales</span>
                  <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-500 text-[10px] font-black rounded-full">0% Comm.</span>
                </div>
                <h4 className="text-2xl font-black text-[var(--text)] mt-1">₹{commissionSummary?.totalProductSales ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">Delivered subtotal: ₹{commissionSummary?.totalCompletedSales ?? 0}</p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Total Seller Service Fees</span>
                <h4 className="text-2xl font-black text-amber-500 mt-1">₹{commissionSummary?.totalSellerServiceFees ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">Sales Commission: 0% (Never deducted)</p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Admin Revenue Share</span>
                <h4 className="text-2xl font-black text-[#FF6B35] mt-1">₹{commissionSummary?.adminRevenueShare?.total ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  Reconciled: ₹{commissionSummary?.adminRevenueShare?.reconciled ?? 0} • Dist: ₹{commissionSummary?.adminRevenueShare?.distributed ?? 0}
                </p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Craffle Platform Revenue</span>
                <h4 className="text-2xl font-black text-emerald-500 mt-1">₹{commissionSummary?.crafflePlatformRevenue ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">Remaining platform share after admin allocation</p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Delivery Fees Collected</span>
                <h4 className="text-2xl font-black text-[var(--text)] mt-1">₹{commissionSummary?.totalDeliveryFeesCollected ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">Home delivery only (Self-pickup ₹0)</p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Delivery Partner Payable / Paid</span>
                <h4 className="text-2xl font-black text-blue-500 mt-1">₹{commissionSummary?.deliveryPartnerPayable?.amount ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  Paid: ₹{commissionSummary?.deliveryPartnerPayouts?.paid?.amount ?? 0} ({commissionSummary?.deliveryPartnerPayouts?.paid?.count ?? 0})
                </p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Seller Payable / Paid</span>
                <h4 className="text-2xl font-black text-[#FF6B35] mt-1">₹{commissionSummary?.sellerPayable?.amount ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  Paid: ₹{commissionSummary?.completedPayouts?.amount ?? 0} ({commissionSummary?.completedPayouts?.count ?? 0})
                </p>
              </div>

              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">COD Collection & Remittance</span>
                <h4 className="text-2xl font-black text-[var(--text)] mt-1">₹{commissionSummary?.codCollected?.amount ?? 0}</h4>
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  Remitted: ₹{commissionSummary?.codRemitted?.amount ?? 0} • Pending Rec: ₹{commissionSummary?.codReconciliationPending?.amount ?? 0}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">COD Reconciliation Pending</span>
                  <p className="text-lg font-black text-amber-500">
                    ₹{commissionSummary?.codReconciliationPending?.amount ?? 0} ({commissionSummary?.codReconciliationPending?.count ?? 0} order(s))
                  </p>
                </div>
                <span className="text-xs font-bold text-red-500">
                  Mismatch Flags: {commissionSummary?.codReconciliationPending?.mismatchCount ?? 0}
                </span>
              </div>
              <div className="bg-[var(--panel)] p-5 border border-[var(--border)] rounded-2xl shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">Refunds & Reversals</span>
                  <p className="text-lg font-black text-red-500">
                    ₹{commissionSummary?.refundsAndReversals?.totalRefundedAmount ?? 0} ({commissionSummary?.refundsAndReversals?.refundCount ?? 0} refund(s))
                  </p>
                </div>
                <span className="text-xs font-bold text-[var(--muted)]">
                  Reversed Fees: ₹{commissionSummary?.refundsAndReversals?.totalReversedFees ?? 0}
                </span>
              </div>
            </div>

            {/* ADMIN FEE CONFIGURATION PANEL (0% SALES COMMISSION + SERVICE FEES) */}
            <form onSubmit={handleSaveFeeConfig} className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-6 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Percent className="w-4 h-4 text-[#FF6B35]" />
                    <h4 className="font-black text-base text-[var(--text)]">Seller Service Fee & Delivery Configuration</h4>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 text-[11px] font-black">
                      Product Sales Commission: 0% (Permanent)
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    Snapshots save with every order so future config updates never modify existing orders. Admin revenue share is an internal allocation from Craffle&apos;s earned service fee.
                  </p>
                </div>
                {commissionSummary?.providerEligibility && (
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border)]">
                      Razorpay: {commissionSummary.providerEligibility.razorpayMode}
                    </span>
                    <span className={`px-2.5 py-0.5 rounded-full border ${
                      commissionSummary.providerEligibility.routeEnabled
                        ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                        : 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                    }`}>
                      {commissionSummary.providerEligibility.routeEnabled ? 'Route Active' : 'Route Not Activated (Provider Activation Required)'}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Service Fee Type</label>
                  <select
                    value={feeForm.serviceFeeType}
                    onChange={(e) => setFeeForm({ ...feeForm, serviceFeeType: e.target.value as any })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  >
                    <option value="FIXED">Fixed (₹)</option>
                    <option value="PERCENTAGE">Percentage (%)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Fee Amount / Rate</label>
                  <input
                    type="number" min="0" step="0.01" required
                    value={feeForm.serviceFeeValue}
                    onChange={(e) => setFeeForm({ ...feeForm, serviceFeeValue: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Fee Basis</label>
                  <select
                    value={feeForm.feeCalculationBasis}
                    onChange={(e) => setFeeForm({ ...feeForm, feeCalculationBasis: e.target.value as any })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  >
                    <option value="PER_ORDER">Per Order</option>
                    <option value="PRODUCT_SUBTOTAL">Product Subtotal</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Admin Share (%)</label>
                  <input
                    type="number" min="0" max="100" step="0.1" required
                    value={feeForm.adminSharePercentage}
                    onChange={(e) => setFeeForm({ ...feeForm, adminSharePercentage: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Cancellation Fee (₹)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={feeForm.cancellationFee}
                    onChange={(e) => setFeeForm({ ...feeForm, cancellationFee: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Return Fee (₹)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={feeForm.returnFee}
                    onChange={(e) => setFeeForm({ ...feeForm, returnFee: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Delivery Pricing</label>
                  <select
                    value={feeForm.deliveryPricingMode}
                    onChange={(e) => setFeeForm({ ...feeForm, deliveryPricingMode: e.target.value as any })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  >
                    <option value="FIXED">Fixed</option>
                    <option value="DISTANCE_BASED">Distance-Based</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Base Delivery (₹)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={feeForm.baseDeliveryFee}
                    onChange={(e) => setFeeForm({ ...feeForm, baseDeliveryFee: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Free Delivery Min (₹)</label>
                  <input
                    type="number" min="0" step="1"
                    value={feeForm.freeDeliveryThreshold}
                    onChange={(e) => setFeeForm({ ...feeForm, freeDeliveryThreshold: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Partner Payout Mode</label>
                  <select
                    value={feeForm.deliveryPartnerPayoutMode}
                    onChange={(e) => setFeeForm({ ...feeForm, deliveryPartnerPayoutMode: e.target.value as any })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  >
                    <option value="FIXED">Fixed</option>
                    <option value="DISTANCE_BASED">Distance-Based</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Base Partner Pay (₹)</label>
                  <input
                    type="number" min="0" step="0.01"
                    value={feeForm.baseDeliveryPartnerPayout}
                    onChange={(e) => setFeeForm({ ...feeForm, baseDeliveryPartnerPayout: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--muted)] uppercase block mb-1">Effective Date</label>
                  <input
                    type="datetime-local"
                    value={feeForm.effectiveFrom}
                    onChange={(e) => setFeeForm({ ...feeForm, effectiveFrom: e.target.value })}
                    className="w-full px-2 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl font-bold text-[11px]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border)]">
                <div className="flex flex-wrap items-center gap-5 text-xs font-bold">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={feeForm.applyToHomeDelivery}
                      onChange={(e) => setFeeForm({ ...feeForm, applyToHomeDelivery: e.target.checked })}
                    />
                    Apply Fee to Home Delivery
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={feeForm.applyToSelfPickup}
                      onChange={(e) => setFeeForm({ ...feeForm, applyToSelfPickup: e.target.checked })}
                    />
                    Apply Fee to Self-Pickup
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    placeholder="Audit reason (optional)"
                    value={commissionReasonInput}
                    onChange={(e) => setCommissionReasonInput(e.target.value)}
                    className="w-56 px-3 py-2 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingCommissionRate}
                    className="px-5 py-2 bg-[#FF6B35] hover:bg-orange-600 text-white font-bold text-xs rounded-xl transition-all disabled:opacity-50"
                  >
                    {savingCommissionRate ? 'Saving...' : 'Save Fee Config'}
                  </button>
                </div>
              </div>
            </form>

            {/* SUB-TABS */}
            <div className="flex flex-wrap items-center gap-1.5 bg-[var(--bg-secondary)] border border-[var(--border)] p-1.5 rounded-2xl w-fit text-xs sm:text-sm font-bold">
              <button
                onClick={() => setLedgerSubTab('orders')}
                className={`px-3.5 py-2 rounded-xl transition-all ${ledgerSubTab === 'orders' ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs' : 'text-[var(--text-secondary)]'}`}
              >
                Orders & Splits ({orders.length})
              </button>
              <button
                onClick={() => setLedgerSubTab('payouts')}
                className={`px-3.5 py-2 rounded-xl transition-all ${ledgerSubTab === 'payouts' ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs' : 'text-[var(--text-secondary)]'}`}
              >
                Seller Payouts ({payouts.length})
              </button>
              <button
                onClick={() => setLedgerSubTab('delivery')}
                className={`px-3.5 py-2 rounded-xl transition-all ${ledgerSubTab === 'delivery' ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs' : 'text-[var(--text-secondary)]'}`}
              >
                Delivery Partners ({deliveryPartners.length}) & Payouts ({deliveryPayouts.length})
              </button>
              <button
                onClick={() => setLedgerSubTab('cod')}
                className={`px-3.5 py-2 rounded-xl transition-all ${ledgerSubTab === 'cod' ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs' : 'text-[var(--text-secondary)]'}`}
              >
                COD Reconciliation ({codData.remittances.length})
              </button>
              <button
                onClick={() => setLedgerSubTab('revenue')}
                className={`px-3.5 py-2 rounded-xl transition-all ${ledgerSubTab === 'revenue' ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs' : 'text-[var(--text-secondary)]'}`}
              >
                Admin Revenue ({adminRevenues.length})
              </button>
              <button
                onClick={() => setLedgerSubTab('audit')}
                className={`px-3.5 py-2 rounded-xl transition-all ${ledgerSubTab === 'audit' ? 'bg-[var(--panel)] text-[var(--text)] shadow-xs' : 'text-[var(--text-secondary)]'}`}
              >
                Financial Ledger ({financialLedger.length})
              </button>
            </div>

            {ledgerSubTab === 'orders' && (
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl overflow-hidden shadow-xs p-7 space-y-5">
                <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
                  <span className="font-black text-[var(--text)] text-base">Per-Order Commission Breakdown</span>
                  <span className="text-xs font-semibold text-[var(--muted)]">Commission applies to product subtotal only (delivery excluded)</span>
                </div>

                {orders.length === 0 ? (
                  <div className="py-16 text-center text-[var(--muted)] font-semibold text-sm">
                    No verified orders placed on the system yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm font-semibold leading-relaxed">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase tracking-wider">
                          <th className="py-3 px-2">ORDER</th>
                          <th className="px-2">CUSTOMER / SELLER</th>
                          <th className="px-2">SUBTOTAL</th>
                          <th className="px-2">DELIVERY</th>
                          <th className="px-2">COMM. (0%)</th>
                          <th className="px-2">SERVICE FEE</th>
                          <th className="px-2">SELLER EARNINGS</th>
                          <th className="px-2">PAYMENT / DELIVERY PARTNER</th>
                          <th className="px-2">ACTIONS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                        {orders.map((o: any) => (
                          <tr key={o.id} className="hover:bg-[var(--bg-secondary)] transition-colors">
                            <td className="py-4 px-2 font-mono font-bold text-[var(--text)]">
                              #{o.id.slice(-8)}
                              <div className="text-[10px] font-sans text-[var(--muted)]">{o.orderStatus || o.status} • {o.fulfillmentMethod}</div>
                            </td>
                            <td className="px-2">
                              <div className="font-bold text-[var(--text)]">{o.customerName}</div>
                              <div className="text-xs text-[#FF6B35]">{o.sellerName}</div>
                            </td>
                            <td className="px-2 font-bold text-[var(--text)]">₹{o.productSubtotal ?? o.total}</td>
                            <td className="px-2 text-[var(--muted)]">
                              ₹{o.deliveryCharge ?? 0}
                              {o.deliveryPartnerPayout > 0 && <div className="text-[10px]">DP Pay: ₹{o.deliveryPartnerPayout}</div>}
                            </td>
                            <td className="px-2 font-mono text-emerald-500">0% (₹0)</td>
                            <td className="px-2 font-black text-amber-500">
                              ₹{o.sellerServiceFee ?? 0}
                              {o.adminRevenueShare > 0 && <div className="text-[10px] font-normal text-[var(--muted)]">Admin Share: ₹{o.adminRevenueShare}</div>}
                              {o.serviceFeeStatus === 'REVERSED' && (
                                <span className="block text-[10px] text-red-500 uppercase">Reversed</span>
                              )}
                            </td>
                            <td className="px-2 text-emerald-500 font-black">₹{o.sellerEarnings ?? 0}</td>
                            <td className="px-2 space-y-1">
                              <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                o.paymentStatus === 'Completed' ? 'bg-emerald-500/10 text-emerald-500' :
                                o.paymentStatus === 'Refunded' || o.paymentStatus === 'Partially Refunded' ? 'bg-purple-500/10 text-purple-400' :
                                o.paymentStatus === 'Failed' ? 'bg-red-500/10 text-red-500' :
                                'bg-amber-500/10 text-amber-500'
                              }`}>
                                {o.paymentMethod}: {o.paymentStatus}
                              </span>
                              <div className="text-[10px] text-[var(--muted)]">
                                Settlement: {o.payoutStatus} {o.paymentMethod === 'COD' ? `• COD: ${o.codStatus}` : ''}
                              </div>
                              {o.fulfillmentMethod === 'DELIVERY' && !o.deliveryPartnerId && o.orderStatus !== 'Cancelled' && (
                                <select
                                  defaultValue=""
                                  onChange={(e) => handleAssignDeliveryPartner(o.id, e.target.value)}
                                  className="mt-1 px-2 py-1 bg-[var(--bg-secondary)] border border-[var(--border)] rounded text-[10px]"
                                >
                                  <option value="" disabled>Assign Delivery Partner</option>
                                  {deliveryPartners.filter((dp: any) => dp.verificationStatus === 'APPROVED').map((dp: any) => (
                                    <option key={dp.id} value={dp.id}>{dp.fullName} ({dp.city || 'Active'})</option>
                                  ))}
                                </select>
                              )}
                              {o.deliveryPartnerName && (
                                <div className="text-[10px] text-blue-500 font-bold">DP: {o.deliveryPartnerName}</div>
                              )}
                            </td>
                            <td className="px-2">
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => setSelectedOrderDetail(o)}
                                  className="px-2.5 py-1 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg text-xs hover:text-[var(--text)]"
                                  title="Inspect commission details"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                {o.paymentStatus === 'Completed' && o.refundStatus !== 'REFUNDED' && o.paymentMethod !== 'COD' && (
                                  <button
                                    onClick={() => handleRefundOrder(o.id)}
                                    className="px-2.5 py-1 bg-red-500/10 text-red-500 border border-red-500/20 rounded-lg text-[11px] font-bold flex items-center gap-1 hover:bg-red-500/20"
                                  >
                                    <RotateCcw className="w-3 h-3" /> Refund
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {ledgerSubTab === 'payouts' && (
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl overflow-hidden shadow-xs p-7 space-y-5">
                <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
                  <span className="font-black text-[var(--text)] text-base">Seller Payout Settlement Queue</span>
                  <span className="text-xs font-semibold text-[var(--muted)]">Statuses: Pending, Processing, Paid, Failed</span>
                </div>

                {payouts.length === 0 ? (
                  <div className="py-16 text-center text-[var(--muted)] font-semibold text-sm">
                    No seller payouts eligible yet. Payouts become eligible when verified paid orders are delivered.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm font-semibold">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase tracking-wider">
                          <th className="py-3 px-2">SELLER</th>
                          <th className="px-2">ORDER</th>
                          <th className="px-2">SUBTOTAL / SERVICE FEE</th>
                          <th className="px-2">PAYOUT AMOUNT</th>
                          <th className="px-2">STATUS</th>
                          <th className="px-2">REFERENCES</th>
                          <th className="px-2">ACTIONS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                        {payouts.map((p: any) => (
                          <tr key={p.id} className="hover:bg-[var(--bg-secondary)] transition-colors">
                            <td className="py-4 px-2">
                              <div className="font-bold text-[var(--text)]">{p.sellerName}</div>
                              <div className="text-[11px] text-[var(--muted)]">{p.sellerRazorpayAccountId || p.sellerBankInfo || 'No Route ID'}</div>
                            </td>
                            <td className="px-2 font-mono text-xs">#{String(p.orderId).slice(-8)}</td>
                            <td className="px-2 text-xs">
                              ₹{p.productSubtotal} <span className="text-emerald-500">(0% comm.)</span>{' '}
                              <span className="text-amber-500">(-₹{p.serviceFeeDeducted ?? 0} fee)</span>
                            </td>
                            <td className="px-2 font-black text-emerald-500">₹{p.amount}</td>
                            <td className="px-2">
                              <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                                p.status === 'Paid' ? 'bg-emerald-500/10 text-emerald-500' :
                                p.status === 'Processing' ? 'bg-blue-500/10 text-blue-500' :
                                p.status === 'Failed' ? 'bg-red-500/10 text-red-500' :
                                'bg-amber-500/10 text-amber-500'
                              }`}>
                                {p.status}
                              </span>
                              {p.failureReason && (
                                <p className="text-[10px] text-red-400 mt-1 max-w-[200px]">{p.failureReason}</p>
                              )}
                            </td>
                            <td className="px-2 font-mono text-[11px]">
                              {p.razorpayTransferId && <div>Transfer: {p.razorpayTransferId}</div>}
                              {p.utr && <div>UTR: {p.utr}</div>}
                              {p.razorpayPaymentId && <div className="text-[var(--muted)]">Pay: {p.razorpayPaymentId}</div>}
                            </td>
                            <td className="px-2">
                              {(p.status === 'Pending' || p.status === 'Failed') && (
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    onClick={() => handleProcessPayoutRoute(p.id)}
                                    className="px-2.5 py-1 bg-[#FF6B35] hover:bg-orange-600 text-white rounded-lg text-[11px] font-bold flex items-center gap-1"
                                  >
                                    <Send className="w-3 h-3" /> Route Transfer
                                  </button>
                                  <button
                                    onClick={() => handleMarkPayoutManualPaid(p.id)}
                                    className="px-2.5 py-1 bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 hover:bg-emerald-500/20 rounded-lg text-[11px] font-bold"
                                  >
                                    Mark Paid (UTR)
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {ledgerSubTab === 'delivery' && (
              <div className="space-y-6">
                <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-7 space-y-4">
                  <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
                    <span className="font-black text-[var(--text)] text-base">Registered Delivery Partners</span>
                    <span className="text-xs font-semibold text-[var(--muted)]">Verify KYC & Bank Onboarding</span>
                  </div>
                  {deliveryPartners.length === 0 ? (
                    <div className="py-10 text-center text-[var(--muted)] text-sm">No delivery partners registered yet.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm font-semibold">
                        <thead>
                          <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase">
                            <th className="py-2.5">NAME & PHONE</th>
                            <th>VEHICLE / CITY</th>
                            <th>BANK</th>
                            <th>STATUS</th>
                            <th>ACTIONS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {deliveryPartners.map((dp: any) => (
                            <tr key={dp.id}>
                              <td className="py-3">
                                <div className="font-bold text-[var(--text)]">{dp.fullName}</div>
                                <div className="text-xs text-[var(--muted)]">{dp.phone} • {dp.email}</div>
                              </td>
                              <td>{dp.vehicleType} ({dp.vehicleNumber || 'N/A'}) • {dp.city}</td>
                              <td className="font-mono text-xs">{dp.bankName} {dp.maskedAccountNumber} ({dp.ifscCode})</td>
                              <td>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                  dp.verificationStatus === 'APPROVED' ? 'bg-emerald-500/10 text-emerald-500' :
                                  dp.verificationStatus === 'REJECTED' ? 'bg-red-500/10 text-red-500' :
                                  'bg-amber-500/10 text-amber-500'
                                }`}>
                                  {dp.verificationStatus}
                                </span>
                              </td>
                              <td>
                                {dp.verificationStatus !== 'APPROVED' && (
                                  <div className="flex gap-1.5">
                                    <button onClick={() => handleApprovePartner(dp.id)} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-bold">Approve</button>
                                    <button onClick={() => handleRejectPartner(dp.id)} className="px-2.5 py-1 bg-red-500/10 text-red-500 rounded-lg text-[11px] font-bold">Reject</button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-7 space-y-4">
                  <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
                    <span className="font-black text-[var(--text)] text-base">Delivery Partner Payouts Ledger</span>
                    <span className="text-xs font-semibold text-[var(--muted)]">Eligible only after completed Home Delivery & COD reconciliation</span>
                  </div>
                  {deliveryPayouts.length === 0 ? (
                    <div className="py-10 text-center text-[var(--muted)] text-sm">No delivery partner payouts eligible yet.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm font-semibold">
                        <thead>
                          <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase">
                            <th className="py-2.5">PARTNER</th>
                            <th>ORDER</th>
                            <th>MODE</th>
                            <th>AMOUNT</th>
                            <th>STATUS</th>
                            <th>UTR</th>
                            <th>ACTIONS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {deliveryPayouts.map((dp: any) => (
                            <tr key={dp.id}>
                              <td className="py-3">
                                <div className="font-bold text-[var(--text)]">{dp.partnerName}</div>
                                <div className="text-xs text-[var(--muted)]">{dp.bankSummary}</div>
                              </td>
                              <td className="font-mono text-xs">#{String(dp.orderId).slice(-8)}</td>
                              <td>{dp.payoutMode}</td>
                              <td className="font-black text-emerald-500">₹{dp.amount}</td>
                              <td><span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[10px] font-black uppercase">{dp.status}</span></td>
                              <td className="font-mono text-xs">{dp.utr || '—'}</td>
                              <td>
                                {(dp.status === 'Pending' || dp.status === 'Failed') && (
                                  <button onClick={() => handleMarkDeliveryPayoutPaid(dp.id)} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-bold">Mark Paid (UTR)</button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {ledgerSubTab === 'cod' && (
              <div className="space-y-6">
                <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-7 space-y-4">
                  <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
                    <span className="font-black text-[var(--text)] text-base">COD Partner Remittances</span>
                    <span className="text-xs font-semibold text-[var(--muted)]">Reconcile exact remitted cash before unlocking payouts</span>
                  </div>
                  {codData.remittances.length === 0 ? (
                    <div className="py-10 text-center text-[var(--muted)] text-sm">No COD remittances submitted yet.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs sm:text-sm font-semibold">
                        <thead>
                          <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase">
                            <th className="py-2.5">PARTNER</th>
                            <th>REF / MODE</th>
                            <th>EXPECTED</th>
                            <th>REMITTED</th>
                            <th>STATUS</th>
                            <th>ACTIONS</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {codData.remittances.map((r: any) => (
                            <tr key={r.id}>
                              <td className="py-3 font-bold text-[var(--text)]">{r.partnerName} ({r.orderIds.length} orders)</td>
                              <td className="font-mono text-xs">{r.remittanceReference} ({r.remittanceMode})</td>
                              <td>₹{r.expectedTotalAmount}</td>
                              <td className="font-bold text-[#FF6B35]">₹{r.remittedAmount}</td>
                              <td>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                                  r.status === 'Reconciled' ? 'bg-emerald-500/10 text-emerald-500' :
                                  r.status === 'Mismatch' || r.status === 'Failed' ? 'bg-red-500/10 text-red-500' :
                                  'bg-amber-500/10 text-amber-500'
                                }`}>
                                  {r.status}
                                </span>
                                {r.mismatchReason && <div className="text-[10px] text-red-400 mt-0.5">{r.mismatchReason}</div>}
                              </td>
                              <td>
                                {r.status !== 'Reconciled' && (
                                  <div className="flex gap-1.5">
                                    <button onClick={() => handleReconcileCodRemittance(r.id, true)} className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg text-[11px] font-bold">Verify & Match</button>
                                    <button onClick={() => handleReconcileCodRemittance(r.id, false)} className="px-2.5 py-1 bg-red-500/10 text-red-500 rounded-lg text-[11px] font-bold">Flag Mismatch</button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-7 space-y-4">
                  <div className="flex justify-between items-center border-b border-[var(--border)] pb-3">
                    <span className="font-black text-[var(--text)] text-base">COD Collections (Home Delivery & Self-Pickup Fee Dues)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs font-semibold">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-[var(--muted)] uppercase">
                          <th className="py-2">ORDER</th>
                          <th>MODE</th>
                          <th>SELLER / PARTNER</th>
                          <th>COLLECTED</th>
                          <th>COLLECTION STATUS</th>
                          <th>SELF-PICKUP FEE STATUS</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {codData.collections.map((c: any) => (
                          <tr key={c.id}>
                            <td className="py-2.5 font-mono">#{String(c.orderId).slice(-8)}</td>
                            <td>{c.fulfillmentMethod}</td>
                            <td>{c.sellerName} {c.partnerName ? `/ ${c.partnerName}` : ''}</td>
                            <td>₹{c.collectedAmount} / ₹{c.expectedAmount}</td>
                            <td>{c.collectionStatus}</td>
                            <td>
                              {c.sellerFeeSettlementStatus}
                              {c.fulfillmentMethod === 'SELF_PICKUP' && c.sellerFeeSettlementStatus === 'Pending' && c.collectionStatus === 'Collected' && (
                                <button
                                  onClick={() => handleReconcileCodSelfPickup(c.orderId)}
                                  className="ml-2 px-2 py-0.5 bg-[#FF6B35] text-white rounded text-[10px] font-bold"
                                >
                                  Reconcile Fee
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {ledgerSubTab === 'revenue' && (
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-7 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                  <div>
                    <h4 className="font-black text-[var(--text)] text-base">Admin Revenue Allocation & Internal Distribution</h4>
                    <p className="text-xs text-[var(--muted)]">Admin share is allocated strictly from Craffle&apos;s earned seller service fees (never deducted twice from sellers).</p>
                  </div>
                  <form onSubmit={handleDistributeAdminRevenue} className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Internal transfer / withdrawal ref"
                      value={distributionRef}
                      onChange={(e) => setDistributionRef(e.target.value)}
                      className="px-3 py-1.5 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-xs"
                    />
                    <button type="submit" className="px-4 py-1.5 bg-[#FF6B35] text-white rounded-xl text-xs font-bold">
                      Mark Reconciled Share Distributed
                    </button>
                  </form>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm font-semibold">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--muted)] text-xs uppercase">
                        <th className="py-2.5">ORDER</th>
                        <th>SELLER</th>
                        <th>SERVICE FEE</th>
                        <th>ADMIN SHARE</th>
                        <th>CRAFFLE REMAINING</th>
                        <th>STATUS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {adminRevenues.map((r: any) => (
                        <tr key={r.id}>
                          <td className="py-3 font-mono">#{String(r.orderId).slice(-8)}</td>
                          <td>{r.sellerName}</td>
                          <td>₹{r.totalServiceFee}</td>
                          <td className="font-black text-[#FF6B35]">₹{r.adminShareAmount} ({r.adminSharePercentage}%)</td>
                          <td className="font-black text-emerald-500">₹{r.craffleRemainingRevenue}</td>
                          <td>
                            <span className="px-2 py-0.5 rounded bg-[var(--bg-secondary)] text-[10px] font-black uppercase">{r.status}</span>
                            {r.distributionReference && <div className="text-[10px] font-mono text-[var(--muted)]">{r.distributionReference}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {ledgerSubTab === 'audit' && (
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl overflow-hidden shadow-xs p-7 space-y-5">
                <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
                  <History className="w-4 h-4 text-[#FF6B35]" />
                  <span className="font-black text-[var(--text)] text-base">Immutable Financial Ledger & Audit Trail</span>
                </div>

                {financialLedger.length === 0 && auditLogs.length === 0 ? (
                  <div className="py-12 text-center text-[var(--muted)] text-sm">No ledger or audit events recorded yet.</div>
                ) : (
                  <div className="space-y-2.5 max-h-[520px] overflow-y-auto">
                    {financialLedger.map((entry: any) => (
                      <div key={entry.id} className="p-3.5 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-2xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="px-2 py-0.5 rounded bg-orange-500/10 text-[#FF6B35] font-black mr-2">{entry.eventType}</span>
                          <span className="font-bold text-[var(--text)]">₹{entry.amount}</span>
                          <span className="ml-2 text-[var(--muted)]">{entry.debitParty} → {entry.creditParty}</span>
                          {entry.note && <p className="text-[var(--text-secondary)] mt-1">{entry.note}</p>}
                        </div>
                        <div className="text-right text-[11px] text-[var(--muted)] font-mono">
                          {entry.referenceId && <div>Ref: {entry.referenceId}</div>}
                          <div>{new Date(entry.createdAt).toLocaleString()}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      </main>

      {/* AADHAAR CARD VISUAL PREVIEW MODAL OVERLAY */}
      <AnimatePresence>
        {selectedSeller && !showRejectionForm && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-md bg-[var(--panel)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 font-sans text-[var(--text)]"
            >
              <div className="flex justify-between items-center pb-4 border-b border-[var(--border)] mb-4">
                <h3 className="font-extrabold text-sm text-[var(--text)] uppercase tracking-wider">ID Verification</h3>
                <button onClick={() => setSelectedSeller(null)} className="text-[var(--muted)] hover:text-[var(--text)]">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Aadhaar Image */}
              <div className="w-full aspect-video bg-[var(--bg-secondary)] rounded-xl overflow-hidden border border-[var(--border)] relative shadow-inner">
                <img 
                  src={selectedSeller.governmentIdImage} 
                  alt="ID doc preview" 
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="mt-4 text-xs font-semibold text-[var(--text-secondary)] space-y-1 bg-[var(--bg-secondary)] p-3 rounded-lg border border-[var(--border)]">
                <p><strong className="text-[var(--text)] font-bold">Government ID Name:</strong> {selectedSeller.name}</p>
                <p><strong className="text-[var(--text)] font-bold">ID Reference ({selectedSeller.governmentIdType}):</strong> {selectedSeller.governmentIdNumber}</p>
                <p><strong className="text-[var(--text)] font-bold">Operating Kitchen Address:</strong> {selectedSeller.address}</p>
              </div>

              {/* Action buttons inside document viewer */}
              <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)] mt-4 font-bold text-xs">
                <button 
                  onClick={() => setSelectedSeller(null)}
                  className="px-4 py-2 bg-[var(--border)] hover:opacity-80 rounded-xl text-[var(--text)]"
                >
                  Close Viewer
                </button>
                <button 
                  onClick={() => handleApproveSeller(selectedSeller.id)}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl shadow flex items-center gap-1"
                >
                  <Check className="w-4 h-4" /> Approve Seller
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* REJECTION REASON COMMENT DIALOG */}
      <AnimatePresence>
        {selectedSeller && showRejectionForm && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-sm bg-[var(--panel)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 font-sans text-[var(--text)]"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[var(--border)] mb-4">
                <h3 className="font-extrabold text-sm text-[var(--text)] uppercase tracking-wider">Reject Seller Application</h3>
                <button onClick={() => { setSelectedSeller(null); setShowRejectionForm(false); }} className="text-[var(--muted)] hover:text-[var(--text)]">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleRejectSeller} className="space-y-4 text-xs font-semibold">
                <div className="space-y-1.5">
                  <label className="text-[var(--muted)] block">Rejection Feedback/Comment reason</label>
                  <textarea 
                    required rows={3} value={rejectionComment} onChange={(e) => setRejectionComment(e.target.value)}
                    placeholder="ID document blurred, address coordinates mismatched..."
                    className="w-full p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl text-xs outline-none focus:border-[#FF6B35]"
                  />
                </div>

                <div className="flex justify-end gap-3 pt-3 border-t border-[var(--border)] font-bold">
                  <button 
                    type="button" onClick={() => { setSelectedSeller(null); setShowRejectionForm(false); }}
                    className="px-4 py-2 bg-[var(--border)] hover:opacity-80 rounded-xl text-[var(--text)]"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-xl shadow"
                  >
                    Confirm Rejection
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ORDER COMMISSION DETAIL MODAL */}
      <AnimatePresence>
        {selectedOrderDetail && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-lg bg-[var(--panel)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 font-sans text-[var(--text)] space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[var(--border)]">
                <h3 className="font-extrabold text-sm uppercase tracking-wider">Order Commission Breakdown #{selectedOrderDetail.id}</h3>
                <button onClick={() => setSelectedOrderDetail(null)} className="text-[var(--muted)] hover:text-[var(--text)]">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-2 text-xs bg-[var(--bg-secondary)] p-4 rounded-xl border border-[var(--border)]">
                <div className="flex justify-between"><span>Customer:</span><strong>{selectedOrderDetail.customerName}</strong></div>
                <div className="flex justify-between"><span>Seller:</span><strong>{selectedOrderDetail.sellerName}</strong></div>
                <div className="flex justify-between"><span>Product Subtotal:</span><strong>₹{selectedOrderDetail.productSubtotal}</strong></div>
                <div className="flex justify-between"><span>Delivery Charge (Excluded from Seller Fee):</span><strong>₹{selectedOrderDetail.deliveryCharge}</strong></div>
                <div className="flex justify-between"><span>Total Paid:</span><strong>₹{selectedOrderDetail.total}</strong></div>
                <div className="flex justify-between text-emerald-500"><span>Product Sales Commission:</span><strong>0% (₹0)</strong></div>
                <div className="flex justify-between text-amber-500"><span>Seller Service Fee:</span><strong>₹{selectedOrderDetail.sellerServiceFee ?? 0} ({selectedOrderDetail.serviceFeeStatus || 'NONE'})</strong></div>
                <div className="flex justify-between text-[#FF6B35]"><span>Admin Revenue Share (Internal):</span><strong>₹{selectedOrderDetail.adminRevenueShare ?? 0}</strong></div>
                <div className="flex justify-between text-emerald-500"><span>Craffle Remaining Revenue:</span><strong>₹{selectedOrderDetail.craffleRemainingRevenue ?? 0}</strong></div>
                <div className="flex justify-between text-blue-500"><span>Delivery Partner Payout:</span><strong>₹{selectedOrderDetail.deliveryPartnerPayout ?? 0} ({selectedOrderDetail.deliveryPayoutStatus})</strong></div>
                <div className="flex justify-between text-emerald-500"><span>Seller Net Earnings:</span><strong>₹{selectedOrderDetail.sellerEarnings}</strong></div>
                <div className="flex justify-between"><span>Payment Status:</span><strong>{selectedOrderDetail.paymentMethod} / {selectedOrderDetail.paymentStatus}</strong></div>
                {selectedOrderDetail.razorpayPaymentId && (
                  <div className="flex justify-between"><span>Razorpay Payment ID:</span><span className="font-mono">{selectedOrderDetail.razorpayPaymentId}</span></div>
                )}
                <div className="flex justify-between"><span>Payout Status:</span><strong>{selectedOrderDetail.payoutStatus}</strong></div>
                {selectedOrderDetail.payoutTransferId && (
                  <div className="flex justify-between"><span>Transfer / UTR Ref:</span><span className="font-mono">{selectedOrderDetail.payoutTransferId}</span></div>
                )}
                {selectedOrderDetail.refundStatus !== 'NONE' && (
                  <div className="flex justify-between text-red-400"><span>Refund:</span><strong>{selectedOrderDetail.refundStatus} ({selectedOrderDetail.refundId || 'N/A'})</strong></div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
