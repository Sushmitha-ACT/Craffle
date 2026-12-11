/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ShoppingBag, Plus, Edit3, Trash2, Sparkles, CheckCircle, 
  X, Image as ImageIcon, IndianRupee, TrendingUp, Inbox, 
  BarChart2, Clock, MapPin, Phone, HelpCircle, Save, RefreshCw, Eye, Bell, Film
} from 'lucide-react';
import { Product, Order } from '@shared/types';
import AddressAutocomplete from '../components/AddressAutocomplete';
import LocationPicker from '../components/LocationPicker';
import NotificationCenter from '../components/NotificationCenter';
import SellerShortsManager from '../components/SellerShortsManager';
import CreateShortModal from '../components/CreateShortModal';
import { CATEGORIES } from '@shared/constants';

interface SellerDashboardProps {
  user: any;
  seller: any;
  token: string;
  onLogout: () => void;
  onViewProduct?: (product: Product) => void;
  onNavigateToShorts?: (shortId?: string) => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export default function SellerDashboard({ user, seller, token, onLogout, onViewProduct, onNavigateToShorts, showToast }: SellerDashboardProps) {
  const [activeTab, setActiveTab] = useState<'products' | 'shorts' | 'orders' | 'revenue' | 'profile' | 'notifications'>('products');

  // Stats States
  const [stats, setStats] = useState({
    totalOrders: 0,
    completedOrders: 0,
    revenue: 0,
    productSalesCommissionRate: 0,
    commissionDeducted: 0,
    serviceFeeDeducted: 0,
    deliveryDeductions: 0,
    refundAdjustments: 0,
    netEarnings: 0,
    pendingPayoutAmount: 0,
    processingPayoutAmount: 0,
    paidPayoutAmount: 0,
    failedPayoutAmount: 0,
    reversedPayoutAmount: 0,
    reversedServiceFeeAmount: 0,
    codSelfPickupFeeDue: 0
  });
  const [payouts, setPayouts] = useState<any[]>([]);
  const [serviceFees, setServiceFees] = useState<any[]>([]);

  // Products States
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Dedicated Shorts Modal for Menu Products
  const [createShortProduct, setCreateShortProduct] = useState<Product | null>(null);
  const [isShortModalOpen, setIsShortModalOpen] = useState(false);
  const [sellerShorts, setSellerShorts] = useState<any[]>([]);

  const fetchSellerShorts = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/shorts/seller/my', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSellerShorts(data);
      }
    } catch {}
  };

  // Form States for Add/Edit Product
  const [prodName, setProdName] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodCategory, setProdCategory] = useState(CATEGORIES[0].name);
  const [customCategory, setCustomCategory] = useState('');
  const [prodDescription, setProdDescription] = useState('');
  const [prodStock, setProdStock] = useState('');
  const [prodImages, setProdImages] = useState<string[]>([]);
  const [prodVideo, setProdVideo] = useState<string>('');
  const [pickupAvailable, setPickupAvailable] = useState(true);
  const [deliveryAvailable, setDeliveryAvailable] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Gemini Builder States
  const [generatingAI, setGeneratingAI] = useState(false);
  const [aiSuccessMsg, setAiSuccessMsg] = useState(false);

  // Orders States
  const [orders, setOrders] = useState<Order[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  // Profile Edit States
  const [profileName, setProfileName] = useState(seller.businessName || '');
  const [profileAddress, setProfileAddress] = useState(seller.address || '');
  const [profilePhone, setProfilePhone] = useState(seller.phone || '');
  const [profileCategory, setProfileCategory] = useState(seller.category || '');
  const [profileDescription, setProfileDescription] = useState(seller.description || '');
  const [mapLat, setMapLat] = useState<number | null>(seller.latitude ? Number(seller.latitude) : null);
  const [mapLng, setMapLng] = useState<number | null>(seller.longitude ? Number(seller.longitude) : null);
  const [isLocating, setIsLocating] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Load seller stats
  const fetchStats = async () => {
    try {
      const res = await fetch(`/api/seller/stats/${seller.id}`);
      if (res.ok) {
        const data = await res.json();
        setStats(prev => ({ ...prev, ...data }));
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Load seller payouts & commissions ledger
  const fetchPayouts = async () => {
    try {
      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(`/api/seller/payouts/${seller.id}`, {
        headers: authToken ? { 'Authorization': `Bearer ${authToken}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        setPayouts(data.payouts || []);
        setServiceFees(data.serviceFees || data.commissions || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Load seller products
  const fetchProducts = async () => {
    setLoadingProducts(true);
    try {
      const res = await fetch(`/api/seller/products/${seller.id}`);
      if (res.ok) {
        const data = await res.json();
        setProducts(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingProducts(false);
    }
  };

  // Load seller orders
  const fetchOrders = async () => {
    setLoadingOrders(true);
    try {
      const res = await fetch(`/api/seller/orders/${seller.id}`);
      if (res.ok) {
        const data = await res.json();
        setOrders(data.reverse()); // Newest first
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingOrders(false);
    }
  };

  useEffect(() => {
    fetchStats();
    fetchPayouts();
    fetchProducts();
    fetchOrders();
    fetchSellerShorts();
  }, [seller]);

  const productShortsMap = useMemo(() => {
    const map: Record<string, any[]> = {};
    sellerShorts.forEach(s => {
      const pId = s.product?.id || s.product?._id || s.productId;
      if (pId) {
        if (!map[pId]) map[pId] = [];
        map[pId].push(s);
      }
    });
    return map;
  }, [sellerShorts]);

  // Poll for unread notification count
  const [unreadCount, setUnreadCount] = useState(0);
  const fetchUnreadCount = async () => {
    const uid = user?.id || user?._id?.toString?.();
    if (!uid) return;
    try {
      const res = await fetch(`/api/notifications/count/${uid}`);
      if (res.ok) {
        const data = await res.json();
        setUnreadCount(data.count || 0);
      }
    } catch {}
  };
  useEffect(() => {
    fetchUnreadCount();
    const interval = setInterval(fetchUnreadCount, 5000);
    return () => clearInterval(interval);
  }, [user]);

  // Handle local file selection -> convert to Base64 image
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setUploadingMedia(true);
    let loadedImages: string[] = [];
    
    Array.from(files).forEach((file: File) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        loadedImages.push(reader.result as string);
        if (loadedImages.length === files.length) {
          setProdImages(prev => [...prev, ...loadedImages]);
          setUploadingMedia(false);
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) {
      alert("Video must be under 30MB");
      return;
    }
    setUploadingMedia(true);
    const reader = new FileReader();
    reader.onloadend = () => {
      setProdVideo(reader.result as string);
      setUploadingMedia(false);
    };
    reader.readAsDataURL(file);
  };

  // Call Gemini API to build product description
  const handleAIGenerate = async () => {
    if (!prodName) {
      alert('Please fill in the Product Name first so the AI knows what to generate!');
      return;
    }

    setGeneratingAI(true);
    try {
      const res = await fetch('/api/gemini/generate-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: prodName, category: prodCategory })
      });

      if (res.ok) {
        const data = await res.json();
        setProdDescription(data.description);
        setAiSuccessMsg(true);
        setTimeout(() => setAiSuccessMsg(false), 3000);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setGeneratingAI(false);
    }
  };

  // Submit Add/Edit Product
  const handleProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const payload = {
      sellerId: seller.id,
      name: prodName,
      price: Number(prodPrice),
      category: prodCategory === 'Other' ? (customCategory.trim() || 'Other') : prodCategory,
      description: prodDescription,
      stock: Number(prodStock),
      images: prodImages,
      videoUrl: prodVideo,
      pickupAvailable,
      deliveryAvailable
    };

    if (prodImages.length < 3) {
      alert("Please upload at least 3 images of the product.");
      return;
    }

    try {
      let url = '/api/seller/products/add';
      let method = 'POST';

      if (editingProduct) {
        url = `/api/seller/products/edit/${editingProduct.id}`;
      }

      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(url, {
        method,
        headers: { 
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        setIsProductModalOpen(false);
        setEditingProduct(null);
        resetProductForm();
        fetchProducts();
        fetchStats();
      } else {
        const err = await res.json();
        alert(err.error || 'Operation failed');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleGetGPS = () => {
    setIsLocating(true);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setMapLat(pos.coords.latitude);
          setMapLng(pos.coords.longitude);
          setIsLocating(false);
          alert('Location grabbed successfully!');
        },
        (err) => {
          console.warn("Geolocation failed", err);
          alert('Failed to get your location. Please check browser permissions or pick on map.');
          setIsLocating(false);
        },
        { timeout: 10000, enableHighAccuracy: true }
      );
    } else {
      alert('Geolocation is not supported by this browser.');
      setIsLocating(false);
    }
  };

  const handleGeocodeAddress = async () => {
    if (profileAddress.length < 5) {
      alert('Please enter a valid address first.');
      return;
    }
    setIsLocating(true);
    try {
      const geoRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(profileAddress)}`);
      const geoData = await geoRes.json();
      if (geoData && geoData.length > 0) {
        setMapLat(Number(geoData[0].lat));
        setMapLng(Number(geoData[0].lon));
        alert('Address located on map!');
      } else {
        alert('Could not find this exact address on the map. Please try a broader address or place the pin manually.');
      }
    } catch (err) {
      console.warn('Geocoding search failed', err);
      alert('Failed to search address. Please drop the pin manually.');
    } finally {
      setIsLocating(false);
    }
  };

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);

    let lat = mapLat;
    let lng = mapLng;

    try {
      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(`/api/sellers/profile/${user.id || user._id}`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          businessName: profileName,
          address: profileAddress,
          phone: profilePhone,
          category: profileCategory,
          description: profileDescription,
          latitude: lat ? String(lat) : undefined,
          longitude: lng ? String(lng) : undefined
        })
      });
      const data = await res.json();
      if (res.ok) {
        alert('Profile updated successfully!');
      } else {
        alert(data.error || 'Failed to update profile');
      }
    } catch (err: any) {
      console.error(err);
      alert('An error occurred while updating profile: ' + (err.message || String(err)));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleEditClick = (product: Product) => {
    setEditingProduct(product);
    setProdName(product.name);
    setProdPrice(product.price.toString());
    
    const isStandardCategory = CATEGORIES.some(c => c.name === product.category);
    if (isStandardCategory) {
      setProdCategory(product.category);
      setCustomCategory('');
    } else {
      setProdCategory('Other');
      setCustomCategory(product.category);
    }
    
    setProdDescription(product.description);
    setProdStock(product.stock.toString());
    setProdImages(product.images || []);
    setProdVideo((product as any).videoUrl || '');
    setPickupAvailable((product as any).pickupAvailable ?? true);
    setDeliveryAvailable((product as any).deliveryAvailable ?? true);
    setIsProductModalOpen(true);
  };

  // Toggle Stock Status (In Stock vs Out of Stock)
  const handleToggleStatus = async (productId: string, newStatus: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;

    const payload: any = { status: newStatus };
    if (newStatus === 'Available') {
      payload.stock = product.stock > 0 ? product.stock : 10;
    } else {
      payload.stock = 0;
    }

    try {
      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(`/api/seller/products/edit/${productId}`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        fetchProducts();
      }
    } catch (err) {
      console.error('Failed to toggle status:', err);
    }
  };

  // Handle Delete Product
  const handleDeleteProduct = async (id: string) => {
    if (!confirm('Are you sure you want to delete this homemade creation?')) return;

    try {
      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(`/api/seller/products/delete/${id}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        }
      });

      if (res.ok) {
        fetchProducts();
        fetchStats();
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Update order workflow status
  const handleUpdateOrderStatus = async (orderId: string, status: string, reason?: string) => {
    try {
      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(`/api/seller/orders/${orderId}/status`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({ status, reason })
      });

      if (res.ok) {
        fetchOrders();
        fetchStats();
        fetchPayouts();
      } else {
        const err = await res.json().catch(() => ({}));
        if (showToast) showToast(err.error || 'Failed to update order status', 'error');
        else alert(err.error || 'Failed to update order status');
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Seller confirms direct COD cash collection on Self-Pickup
  const handleConfirmCodSelfPickup = async (order: any) => {
    try {
      const authToken = token || localStorage.getItem('craffle_token');
      const res = await fetch(`/api/seller/orders/${order.id}/cod-confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          collectedAmount: order.total,
          proof: `Seller confirmed ₹${order.total} cash on self-pickup`
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to confirm COD self-pickup cash');
      if (showToast) showToast(data.message || 'COD Self-Pickup confirmed', 'success');
      fetchOrders();
      fetchStats();
      fetchPayouts();
    } catch (err: any) {
      if (showToast) showToast(err.message, 'error');
      else alert(err.message);
    }
  };

  const resetProductForm = () => {
    setProdName('');
    setProdPrice('');
    setProdCategory(CATEGORIES[0].name);
    setCustomCategory('');
    setProdDescription('');
    setProdStock('');
    setProdImages([]);
    setProdVideo('');
    setPickupAvailable(true);
    setDeliveryAvailable(true);
    setEditingProduct(null);
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] font-sans pb-16 text-[var(--text)]">
      {/* Seller Header Navbar */}
      <header className="bg-[var(--panel)] border-b border-[var(--border)] sticky top-0 z-30 shadow-sm text-[var(--text)]">
        <div className="w-full max-w-[1600px] mx-auto px-6 lg:px-10 h-[72px] flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 bg-[#FF6B35] rounded-xl text-white shadow-md shadow-orange-500/20">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xl font-bold font-serif flex items-center gap-2 text-[var(--text)]">
                Craffle <span className="px-2 py-0.5 bg-[#FF6B35] text-[10px] rounded-md font-mono uppercase font-extrabold tracking-widest text-white">Seller Studio</span>
              </span>
              <p className="text-xs text-[var(--muted)] font-semibold">{seller.name}</p>
            </div>
          </div>

          <nav className="flex items-center gap-3">
            <button 
              onClick={() => setActiveTab('products')}
              className={`px-4 py-2 rounded-xl font-bold text-[14px] transition-all ${activeTab === 'products' ? 'bg-[#FF6B35] text-white shadow-md shadow-orange-500/20' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--bg-secondary)]'}`}
            >
              My Menu
            </button>
            <button 
              onClick={() => setActiveTab('shorts')}
              className={`px-4 py-2 rounded-xl font-bold text-[14px] transition-all flex items-center gap-2 ${activeTab === 'shorts' ? 'bg-[#FF6B35] text-white shadow-md shadow-orange-500/20' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--bg-secondary)]'}`}
            >
              <Film className="w-4 h-4" />
              <span>Shorts Studio</span>
            </button>
            <button 
              onClick={() => setActiveTab('orders')}
              className={`px-4 py-2 rounded-xl font-bold text-[14px] transition-all ${activeTab === 'orders' ? 'bg-[#FF6B35] text-white shadow-md shadow-orange-500/20' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--bg-secondary)]'}`}
            >
              Fulfill Orders
              {orders.filter(o => o.status !== 'DELIVERED').length > 0 && (
                <span className="ml-1.5 px-2 py-0.5 bg-[#FF6B35] text-[10px] text-white rounded-full font-bold">
                  {orders.filter(o => o.status !== 'DELIVERED').length}
                </span>
              )}
            </button>
            <button 
              onClick={() => setActiveTab('revenue')}
              className={`px-4 py-2 rounded-xl font-bold text-[14px] transition-all ${activeTab === 'revenue' ? 'bg-[#FF6B35] text-white shadow-md shadow-orange-500/20' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--bg-secondary)]'}`}
            >
              Earnings Ledger
            </button>
            <button 
              onClick={() => setActiveTab('profile')}
              className={`px-4 py-2 rounded-xl font-bold text-[14px] transition-all ${activeTab === 'profile' ? 'bg-[#FF6B35] text-white shadow-md shadow-orange-500/20' : 'text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--bg-secondary)]'}`}
            >
              My Profile
            </button>
            <button
              onClick={() => { setActiveTab('notifications'); setUnreadCount(0); }}
              className={`relative p-2.5 rounded-xl transition-all ${activeTab === 'notifications' ? 'bg-[#FF6B35] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text)] border border-[var(--border)]'}`}
              title="Notifications"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4.5 h-4.5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            <button 
              onClick={onLogout}
              className="px-4 py-2 border border-[var(--border)] hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text)] font-bold text-[14px] rounded-xl transition-all ml-2"
            >
              Exit
            </button>
          </nav>
        </div>
      </header>

      {/* Main Container */}
      <main className="w-full max-w-[1600px] mx-auto px-6 lg:px-10 mt-8 space-y-8">
        
        {/* TOP STATUS OVERVIEW */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div className="bg-[var(--panel)] p-7 border border-[var(--border)] rounded-3xl shadow-sm flex items-center justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[var(--muted)] uppercase tracking-wider">Product Sales</span>
                <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-600 text-[10px] font-black rounded-full">0% Sales Comm.</span>
              </div>
              <h3 className="text-3xl font-extrabold text-[var(--text)]">₹{stats.revenue}</h3>
              <p className="text-[12px] text-[var(--muted)]">Product subtotal (delivery fees excluded)</p>
            </div>
            <div className="p-3 bg-emerald-500/10 rounded-xl text-emerald-500 border border-emerald-500/20">
              <IndianRupee className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-[var(--panel)] p-6 border border-[var(--border)] rounded-3xl shadow-sm flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider block">Applicable Service Fee</span>
              <h3 className="text-2xl font-extrabold text-[var(--text)]">₹{stats.serviceFeeDeducted}</h3>
              <p className="text-[10px] text-[var(--muted)]">
                Delivery Ded: ₹{stats.deliveryDeductions} • Refund Adj: ₹{stats.refundAdjustments}
              </p>
              {stats.codSelfPickupFeeDue > 0 && (
                <p className="text-[10px] font-bold text-amber-500">COD Pickup Fee Due to Craffle: ₹{stats.codSelfPickupFeeDue}</p>
              )}
            </div>
            <div className="p-3 bg-[var(--bg-secondary)] rounded-xl text-[var(--text-secondary)] border border-[var(--border)]">
              <BarChart2 className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-[var(--panel)] p-6 border border-[var(--border)] rounded-3xl shadow-sm flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider block">Net Seller Earnings</span>
              <h3 className="text-2xl font-extrabold text-[#FF6B35]">₹{stats.netEarnings}</h3>
              <p className="text-[10px] text-[var(--muted)]">Transferred: ₹{stats.paidPayoutAmount} • Pending: ₹{stats.pendingPayoutAmount}</p>
            </div>
            <div className="p-3 bg-orange-500/10 rounded-xl text-[#FF6B35] border border-orange-500/20">
              <TrendingUp className="w-6 h-6" />
            </div>
          </div>
        </div>

        {/* TAB 1: PRODUCTS / MENU MANAGEMENT */}
        {activeTab === 'products' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-base font-bold text-[var(--text)]">Your Menu Offerings</h3>
              <button 
                onClick={() => { resetProductForm(); setIsProductModalOpen(true); }}
                className="px-4 py-2 bg-[#FF6B35] hover:bg-orange-600 text-white rounded-xl font-bold text-xs flex items-center gap-1 shadow transition-colors"
              >
                <Plus className="w-4 h-4" /> Add Homemade Item
              </button>
            </div>

            {loadingProducts ? (
              <div className="flex justify-center items-center py-20">
                <div className="w-10 h-10 border-4 border-[var(--border)] border-t-[#FF6B35] rounded-full animate-spin" />
              </div>
            ) : products.length === 0 ? (
              <div className="bg-[var(--panel)] p-12 border border-[var(--border)] text-center rounded-xl space-y-2">
                <Inbox className="w-12 h-12 text-[var(--muted)] mx-auto" />
                <p className="font-bold text-[var(--text)]">You haven't listed any homemade items yet</p>
                <p className="text-xs text-[var(--muted)]">Click the button above to add your recipes, sweets, or organic pickles!</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map((product) => (
                  <div key={product.id} className="bg-[var(--panel)] rounded-xl border border-[var(--border)] shadow-sm overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="h-40 bg-[var(--bg-secondary)] relative">
                        <img 
                          src={product.images[0] || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&q=80&w=600'} 
                          alt={product.name} 
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-2 right-2 px-2 py-0.5 bg-black/60 backdrop-blur-sm text-white rounded text-[10px] font-bold uppercase tracking-wider">
                          {product.category}
                        </span>

                        {/* Short Active Badge */}
                        {productShortsMap[product.id]?.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const targetShort = productShortsMap[product.id][0];
                              onNavigateToShorts?.(targetShort.id || targetShort._id);
                            }}
                            className="absolute bottom-2 left-2 px-2.5 py-1 bg-black/80 hover:bg-black backdrop-blur-md text-orange-400 border border-orange-500/40 rounded-lg text-[10px] font-extrabold flex items-center gap-1 shadow-md transition-all hover:scale-105"
                            title="Watch Short in feed"
                          >
                            <Film className="w-3 h-3 text-[#FF6B35]" />
                            <span>Short Active ({productShortsMap[product.id].length})</span>
                          </button>
                        )}
                      </div>
                      <div className="p-4 space-y-1">
                        <h4 className="font-bold text-[var(--text)] text-sm line-clamp-1">{product.name}</h4>
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{product.description}</p>
                        <div className="flex justify-between items-center pt-2 text-xs font-semibold">
                          <span className="text-[#FF6B35] font-extrabold">Price: ₹{product.price}</span>
                          <select
                            value={(product.status === 'Available' && product.stock > 0) ? 'Available' : 'Out of Stock'}
                            onChange={(e) => handleToggleStatus(product.id, e.target.value)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer outline-none ${
                              product.status === 'Available' && product.stock > 0 
                                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500' 
                                : 'bg-red-500/10 border-red-500/20 text-red-500'
                            }`}
                          >
                            <option value="Available">In Stock</option>
                            <option value="Out of Stock">Out of Stock</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 border-t border-[var(--border)] flex items-center justify-end gap-2 text-xs font-bold">
                      <button 
                        onClick={() => {
                          setCreateShortProduct(product);
                          setIsShortModalOpen(true);
                        }}
                        className="p-1.5 bg-orange-500/10 hover:bg-[#FF6B35] border border-orange-500/30 text-[#FF6B35] hover:text-white rounded-lg flex items-center gap-1 transition-all shadow-sm"
                        title="Upload Craffle Short for this product"
                      >
                        <Film className="w-3.5 h-3.5" />
                        <span>Upload Short</span>
                      </button>
                      <button 
                        onClick={() => onViewProduct && onViewProduct(product)}
                        className="p-1.5 hover:bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text)] flex items-center gap-1 transition-all"
                        title="Preview Item"
                      >
                        <Eye className="w-3.5 h-3.5" /> Preview
                      </button>
                      <button 
                        onClick={() => handleEditClick(product)}
                        className="p-1.5 hover:bg-[var(--bg-secondary)] border border-[var(--border)] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text)] flex items-center gap-1 transition-all"
                        title="Edit Item"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button 
                        onClick={() => handleDeleteProduct(product.id)}
                        className="p-1.5 hover:bg-red-500/10 border border-red-500/20 rounded-lg text-red-500 hover:text-red-400 flex items-center gap-1 transition-all"
                        title="Delete Item"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 1.5: CRAFFLE SHORTS STUDIO */}
        {activeTab === 'shorts' && (
          <SellerShortsManager
            seller={seller}
            token={token}
            products={products}
            onViewProduct={onViewProduct}
            onPreviewShorts={(shortId) => {
              if (onNavigateToShorts) {
                onNavigateToShorts(shortId);
              }
            }}
            showToast={showToast || (() => {})}
          />
        )}

        {/* TAB 2: ACTIVE ORDERS FULFILLMENT BOARD */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            <h3 className="text-base font-bold text-[var(--text)]">Fulfill Active Customer Orders</h3>

            {loadingOrders ? (
              <div className="flex justify-center items-center py-20">
                <div className="w-10 h-10 border-4 border-[var(--border)] border-t-[#FF6B35] rounded-full animate-spin" />
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-[var(--panel)] p-12 border border-[var(--border)] text-center rounded-xl space-y-2">
                <Inbox className="w-12 h-12 text-[var(--muted)] mx-auto" />
                <p className="font-bold text-[var(--text)]">No customer orders received yet</p>
                <p className="text-xs text-[var(--muted)]">Share your profile with nearby customers! Incoming orders will show up here instantly.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => (
                  <div key={order.id} className="bg-[var(--panel)] rounded-xl border border-[var(--border)] p-5 shadow-sm space-y-4">
                    {/* Header */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-3 border-b border-[var(--border)] text-xs">
                      <div className="space-y-0.5">
                        <strong className="text-[var(--text)] text-sm">Order #{order.id}</strong>
                        <p className="text-[var(--muted)]">Received {new Date(order.createdAt).toLocaleString()}</p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full font-bold uppercase text-[9px] ${
                        order.status === 'PENDING' ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20' :
                        order.status === 'PREPARING' ? 'bg-orange-500/10 text-[#FF6B35] border border-orange-500/20' :
                        order.status === 'OUT_FOR_DELIVERY' ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20' :
                        'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                      }`}>
                        {order.status}
                      </span>
                    </div>

                    {/* Order Details Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-semibold">
                      {/* Products list */}
                      <div className="space-y-2 border-r border-[var(--border)] pr-4">
                        <span className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block">Ordered Items</span>
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex justify-between">
                            <span className="text-[var(--text-secondary)]">{item.name} <strong className="text-[var(--text)]">x{item.quantity}</strong></span>
                            <span className="text-[var(--text)]">₹{item.price * item.quantity}</span>
                          </div>
                        ))}
                        <div className="border-t border-[var(--border)] pt-2 flex justify-between font-extrabold text-[var(--text)] text-sm">
                          <span>Grand Total:</span>
                          <span>₹{order.total}</span>
                        </div>
                      </div>

                      {/* Customer info */}
                      <div className="space-y-2">
                        <span className="text-[10px] font-bold text-[var(--muted)] uppercase tracking-wider block">Delivery / Contact Details</span>
                        <div className="space-y-1 text-[var(--text-secondary)] leading-relaxed">
                          <p className="font-bold text-[var(--text)] flex items-center gap-1"><strong className="text-[var(--muted)]">Name:</strong> {order.customerName}</p>
                          <p className="flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-[var(--muted)]" /> {order.phone}</p>
                          <p className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-[var(--muted)]" /> {order.address}</p>
                          <p className="px-2 py-0.5 bg-[var(--bg-secondary)] border border-[var(--border)] rounded font-bold text-[var(--text)] inline-block">Type: {order.pickupType}</p>
                        </div>
                      </div>
                    </div>

                    {/* Order Pipeline Action Buttons */}
                    <div className="flex justify-end items-center pt-3 border-t border-[var(--border)] gap-2">
                      {order.status === 'PENDING' && (
                        <div className="flex gap-2">
                          <button 
                            onClick={() => handleUpdateOrderStatus(order.id, 'PREPARING')}
                            className="px-4 py-1.5 bg-[#FF6B35] hover:bg-orange-600 text-white rounded-lg text-sm font-bold transition-colors"
                          >
                            {order.fulfillmentMethod === 'SELF_PICKUP' ? 'Approve Pickup Request' : 'Accept Order'}
                          </button>
                          {order.fulfillmentMethod === 'SELF_PICKUP' && (
                            <button 
                              onClick={() => {
                                const reason = prompt("Enter reason for rejection (e.g. Out of stock):");
                                if (reason !== null) {
                                  handleUpdateOrderStatus(order.id, 'REJECTED', reason);
                                }
                              }}
                              className="px-4 py-1.5 bg-[var(--border)] hover:bg-red-500/20 text-[var(--text)] hover:text-red-400 rounded-lg text-sm font-bold transition-colors"
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      )}
                      {order.status === 'PREPARING' && (
                        <button 
                          onClick={() => handleUpdateOrderStatus(order.id, 'OUT_FOR_DELIVERY')}
                          className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-xs transition-colors"
                        >
                          Mark Ready / Out for Delivery
                        </button>
                      )}
                      {order.fulfillmentMethod === 'SELF_PICKUP' && (order as any).paymentMethod === 'COD' && order.status !== 'DELIVERED' && order.status !== 'CANCELLED' && (
                        <button
                          onClick={() => handleConfirmCodSelfPickup(order)}
                          className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition-colors"
                        >
                          Confirm Cash Collected & Picked Up (₹{order.total})
                        </button>
                      )}
                      {order.status === 'OUT_FOR_DELIVERY' && !(order.fulfillmentMethod === 'SELF_PICKUP' && (order as any).paymentMethod === 'COD') && (
                        <button 
                          onClick={() => handleUpdateOrderStatus(order.id, 'DELIVERED')}
                          className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition-colors"
                        >
                          {order.fulfillmentMethod === 'SELF_PICKUP' ? 'Mark Picked Up' : 'Mark Delivered Successfully'}
                        </button>
                      )}
                      {order.status === 'DELIVERED' && (
                        <span className="text-emerald-500 font-bold flex items-center gap-1 text-xs">
                          <CheckCircle className="w-4 h-4" /> Fulfilled • Settlement: {(order as any).payoutStatus || 'Recorded'}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DETAILED EARNINGS, SERVICE FEE & SETTLEMENT LEDGER */}
        {activeTab === 'revenue' && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-base font-bold text-[var(--text)]">Seller Earnings, 0% Commission & Settlement Ledger</h3>
                <p className="text-xs text-[var(--muted)]">Product sales commission is permanently 0%. Only configured seller service fees apply.</p>
              </div>
              <button
                onClick={() => { fetchStats(); fetchPayouts(); }}
                className="px-3 py-1.5 bg-[var(--panel)] border border-[var(--border)] rounded-lg text-xs font-bold flex items-center gap-1.5 hover:bg-[var(--bg-secondary)]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Pending Settlement</span>
                <p className="text-lg font-extrabold text-amber-500 mt-1">₹{stats.pendingPayoutAmount}</p>
              </div>
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Processing</span>
                <p className="text-lg font-extrabold text-blue-500 mt-1">₹{stats.processingPayoutAmount}</p>
              </div>
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Transferred (Paid)</span>
                <p className="text-lg font-extrabold text-emerald-500 mt-1">₹{stats.paidPayoutAmount}</p>
              </div>
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase">Failed / Reversed</span>
                <p className="text-lg font-extrabold text-red-500 mt-1">₹{stats.failedPayoutAmount} / ₹{stats.reversedPayoutAmount}</p>
              </div>
              <div className="bg-[var(--panel)] border border-[var(--border)] rounded-xl p-4">
                <span className="text-[11px] font-bold text-[var(--muted)] uppercase">COD Pickup Fee Due</span>
                <p className="text-lg font-extrabold text-[#FF6B35] mt-1">₹{stats.codSelfPickupFeeDue}</p>
              </div>
            </div>

            {/* PAYOUT SETTLEMENTS TABLE */}
            <div className="bg-[var(--panel)] rounded-xl border border-[var(--border)] overflow-hidden shadow-sm p-5 space-y-4">
              <div className="flex justify-between items-center border-b border-[var(--border)] pb-2">
                <span className="font-bold text-[var(--text)] text-sm">Automatic & Bank Payout Settlements (Released on Eligible Fulfilment)</span>
                <span className="text-xs text-[var(--muted)] font-semibold">Pending • Processing • Paid • Failed • Reversed</span>
              </div>

              {payouts.length === 0 ? (
                <div className="p-8 text-center text-[var(--muted)] font-semibold text-xs">
                  No settlements generated yet. Payouts unlock when online orders are fulfilled or COD remittances are reconciled.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-semibold leading-relaxed">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                        <th className="py-2.5">ORDER ID</th>
                        <th>SUBTOTAL</th>
                        <th>SALES COMM</th>
                        <th>SERVICE FEE</th>
                        <th>PICKUP FEE REC.</th>
                        <th>NET PAYOUT</th>
                        <th>STATUS</th>
                        <th>TRANSFER / UTR REF</th>
                        <th>DATE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                      {payouts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-3 font-mono font-bold text-[var(--text)]">#{String(p.orderId).slice(-8)}</td>
                          <td>₹{p.productSubtotal}</td>
                          <td className="text-emerald-500 font-bold">0% (₹0)</td>
                          <td className="text-amber-500">₹{p.serviceFeeDeducted ?? 0}</td>
                          <td>₹{p.codSelfPickupFeeRecovered ?? 0}</td>
                          <td className="text-emerald-500 font-extrabold">₹{p.amount}</td>
                          <td>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                              p.status === 'Paid' ? 'bg-emerald-500/10 text-emerald-500' :
                              p.status === 'Processing' ? 'bg-blue-500/10 text-blue-500' :
                              p.status === 'Failed' || p.status === 'Reversed' ? 'bg-red-500/10 text-red-500' :
                              'bg-amber-500/10 text-amber-500'
                            }`}>
                              {p.status}
                            </span>
                            {p.failureReason && <div className="text-[10px] text-red-400 mt-0.5">{p.failureReason}</div>}
                          </td>
                          <td className="font-mono text-[11px]">{p.razorpayTransferId || p.utr || p.razorpayPaymentId || '—'}</td>
                          <td className="text-[var(--muted)]">{new Date(p.paidAt || p.createdAt).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* ORDER-WISE SERVICE FEE & EARNINGS HISTORY */}
            <div className="bg-[var(--panel)] rounded-xl border border-[var(--border)] overflow-hidden shadow-sm p-5 space-y-4">
              <div className="flex justify-between items-center border-b border-[var(--border)] pb-2">
                <span className="font-bold text-[var(--text)] text-sm">Order-Wise Settlement & Service Fee History</span>
                <span className="text-xs text-[var(--muted)] font-semibold">0% Product Sales Commission • Fee Snapshot Locked Per Order</span>
              </div>

              {serviceFees.length === 0 ? (
                <div className="p-8 text-center text-[var(--muted)] font-semibold text-xs">
                  No verified service fee records yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-semibold leading-relaxed">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                        <th className="py-2.5">ORDER ID</th>
                        <th>PAYMENT / MODE</th>
                        <th>SUBTOTAL</th>
                        <th>SALES COMM.</th>
                        <th>SERVICE FEE</th>
                        <th>REFUND ADJ.</th>
                        <th>NET EARNINGS</th>
                        <th>COLLECTION STATUS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] text-[var(--text-secondary)]">
                      {serviceFees.map((f) => (
                        <tr key={f.id}>
                          <td className="py-3 font-mono font-bold text-[var(--text)]">#{String(f.orderId).slice(-8)}</td>
                          <td>
                            <span className="text-[11px] font-bold">{f.paymentMethod}</span>
                            <span className="block text-[10px] text-[var(--muted)]">{f.fulfillmentMethod}</span>
                          </td>
                          <td className="font-extrabold text-[var(--text)]">₹{f.productSubtotal}</td>
                          <td className="text-emerald-500 font-bold">0% (₹0)</td>
                          <td className="text-amber-500 font-extrabold">
                            ₹{f.serviceFeeAmount}
                            <span className="block text-[10px] font-normal text-[var(--muted)]">
                              {f.feeType === 'PERCENTAGE' ? `${f.feeValue}%` : `Fixed ₹${f.feeValue}`}
                            </span>
                          </td>
                          <td className="text-red-400">₹{f.refundAdjustment ?? 0}</td>
                          <td className="text-emerald-500 font-extrabold">₹{f.sellerNetEarnings}</td>
                          <td>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                              f.status === 'REVERSED' ? 'bg-red-500/10 text-red-500' :
                              f.status === 'PAYABLE_BY_SELLER' ? 'bg-amber-500/10 text-amber-500' :
                              'bg-emerald-500/10 text-emerald-500'
                            }`}>
                              {f.status}
                            </span>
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

        {/* TAB 4: PROFILE */}
        {activeTab === 'profile' && (
          <div className="bg-[var(--panel)] rounded-3xl border border-[var(--border)] p-8 shadow-sm">
            <h3 className="text-lg font-bold text-[var(--text)] mb-6">Seller Profile Settings</h3>
            <form onSubmit={handleProfileUpdate} className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label className="text-[13px] font-bold text-[#FF6B35] pl-1 block mb-1">Business / Shop Name</label>
                  <input type="text" value={profileName} onChange={e => setProfileName(e.target.value)} required className="w-full px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-[14px] text-[var(--text)] focus:outline-none focus:border-[#FF6B35]" />
                </div>
                <div>
                  <label className="text-[13px] font-bold text-[#FF6B35] pl-1 block mb-1">Phone Number</label>
                  <input type="text" value={profilePhone} onChange={e => setProfilePhone(e.target.value)} required className="w-full px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-[14px] text-[var(--text)] focus:outline-none focus:border-[#FF6B35]" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[13px] font-bold text-[#FF6B35] pl-1 block mb-1">Business Address</label>
                  <AddressAutocomplete 
                    initialValue={profileAddress} 
                    onSelect={(newAddress, lat, lng) => {
                      setProfileAddress(newAddress);
                      setMapLat(lat);
                      setMapLng(lng);
                    }} 
                  />
                  {mapLat !== null && mapLng !== null && (
                    <LocationPicker 
                      initialLocation={{ lat: mapLat, lng: mapLng }}
                      onLocationSelect={(lat, lng) => {
                        setMapLat(lat);
                        setMapLng(lng);
                      }} 
                    />
                  )}
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[13px] font-bold text-[#FF6B35] pl-1 block mb-1">Business Category</label>
                  <select 
                    value={profileCategory} 
                    onChange={e => setProfileCategory(e.target.value)} 
                    className="w-full px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-[14px] text-[var(--text)] focus:outline-none focus:border-[#FF6B35]"
                  >
                    <option value="" disabled>Select a category</option>
                    {CATEGORIES.map(c => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                </div>
                
                <div className="sm:col-span-2">
                  <label className="text-[13px] font-bold text-[#FF6B35] pl-1 block mb-1">Store Description</label>
                  <textarea value={profileDescription} onChange={e => setProfileDescription(e.target.value)} placeholder="Tell customers about your products..." className="w-full px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl text-[14px] text-[var(--text)] focus:outline-none focus:border-[#FF6B35] h-24 resize-none" />
                </div>
              </div>

              <div className="p-4 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl space-y-3">
                <h4 className="text-sm font-bold text-[var(--text)]">Verified KYC Information (Locked)</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-[var(--text-secondary)]">
                  <div><span className="font-bold text-[var(--text)]">Aadhaar Status:</span> {seller.aadhaarVerified ? 'Verified' : 'Pending'}</div>
                  <div><span className="font-bold text-[var(--text)]">Bank Name:</span> {seller.bankName || 'N/A'}</div>
                  <div><span className="font-bold text-[var(--text)]">Bank Details:</span> {seller.bankDetails || 'N/A'}</div>
                  <div><span className="font-bold text-[var(--text)]">Account Name:</span> {seller.bankAccountName || 'N/A'}</div>
                </div>
                <p className="text-[10px] italic text-[var(--muted)] mt-2">To update KYC details, please contact Craffle Support.</p>
              </div>

              <div className="flex justify-end pt-4 border-t border-[var(--border)]">
                <button type="submit" disabled={savingProfile} className="px-6 py-2.5 bg-[#FF6B35] hover:bg-[#E65A2A] text-white font-bold rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50">
                  {savingProfile ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {activeTab === 'notifications' && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-[var(--panel)] border border-[var(--border)] rounded-3xl p-6 lg:p-8"
          >
            <NotificationCenter userId={user.id || user._id} onNavigate={() => {}} />
          </motion.div>
        )}
      </main>

      {/* ADD / EDIT PRODUCT MODAL OVERLAY */}
      <AnimatePresence>
        {isProductModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-lg bg-[var(--panel)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 overflow-y-auto max-h-[520px] font-sans text-[var(--text)]"
            >
              <div className="flex justify-between items-center pb-4 border-b border-[var(--border)]">
                <h3 className="font-extrabold text-lg text-[var(--text)] flex items-center gap-1">
                  <Sparkles className="w-5 h-5 text-orange-500" />
                  {editingProduct ? 'Edit Menu Item' : 'Add Homemade Item'}
                </h3>
                <button onClick={() => { setIsProductModalOpen(false); resetProductForm(); }} className="text-[var(--muted)] hover:text-[var(--text)]">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleProductSubmit} className="mt-4 space-y-4 text-xs font-semibold leading-relaxed">
                
                {/* Product Name & Category */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[var(--muted)]">Product Name</label>
                    <input 
                      type="text" required value={prodName} onChange={(e) => setProdName(e.target.value)}
                      placeholder="Eggless Choco Cake, Mysore Pak"
                      className="w-full p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl outline-none focus:border-[#FF6B35]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[var(--muted)]">Product Category</label>
                    <select 
                      value={prodCategory} onChange={(e) => setProdCategory(e.target.value)}
                      className="w-full p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl outline-none focus:border-[#FF6B35]"
                    >
                      {CATEGORIES.map(c => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                    {prodCategory === 'Other' && (
                      <input 
                        type="text" 
                        required 
                        value={customCategory} 
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="Type custom category..."
                        className="w-full mt-2 p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl outline-none focus:border-[#FF6B35]"
                      />
                    )}
                  </div>
                </div>

                {/* Description AI generator builder */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="text-[var(--muted)]">Product Description</label>
                    <button 
                      type="button"
                      onClick={handleAIGenerate}
                      disabled={generatingAI}
                      className="px-2.5 py-1 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold rounded-lg flex items-center gap-1 transition-all"
                    >
                      {generatingAI ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          Building...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3 h-3 text-white" />
                          AI Generate Description
                        </>
                      )}
                    </button>
                  </div>
                  
                  {aiSuccessMsg && (
                    <span className="text-[10px] text-emerald-500 block font-bold">✓ Description crafted by Gemini AI Copilot successfully!</span>
                  )}

                  <textarea 
                    required rows={3} value={prodDescription} onChange={(e) => setProdDescription(e.target.value)}
                    placeholder="Describe your ingredients, care, custom baking styles, or organic recipes..."
                    className="w-full p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl font-medium outline-none focus:border-[#FF6B35]"
                  />
                </div>

                {/* Price & Stock */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[var(--muted)]">Selling Price (₹ INR)</label>
                    <input 
                      type="number" required value={prodPrice} onChange={(e) => setProdPrice(e.target.value)}
                      placeholder="₹350"
                      className="w-full p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl font-mono font-bold outline-none focus:border-[#FF6B35]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[var(--muted)]">Inventory Stock Count</label>
                    <input 
                      type="number" required value={prodStock} onChange={(e) => setProdStock(e.target.value)}
                      placeholder="10 items"
                      className="w-full p-2.5 bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text)] rounded-xl font-mono font-bold outline-none focus:border-[#FF6B35]"
                    />
                  </div>
                </div>

                {/* Delivery Options */}
                <div className="grid grid-cols-2 gap-4 pt-2">
                  <label className="flex items-center gap-2 cursor-pointer p-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl">
                    <input 
                      type="checkbox" 
                      checked={pickupAvailable} 
                      onChange={(e) => setPickupAvailable(e.target.checked)}
                      className="w-4 h-4 text-orange-500 rounded border-[var(--border)] focus:ring-orange-500"
                    />
                    <span className="text-[var(--text)] font-bold">Local Pickup Available</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer p-3 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl">
                    <input 
                      type="checkbox" 
                      checked={deliveryAvailable} 
                      onChange={(e) => setDeliveryAvailable(e.target.checked)}
                      className="w-4 h-4 text-orange-500 rounded border-[var(--border)] focus:ring-orange-500"
                    />
                    <span className="text-[var(--text)] font-bold">Delivery Partner Supported</span>
                  </label>
                </div>

                {/* Product Photos Uploader */}
                <div className="space-y-2">
                  <label className="text-[var(--muted)] block">Product Photos (Minimum 3 required)</label>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      {prodImages.map((img, idx) => (
                        <div key={idx} className="relative w-20 h-20 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl overflow-hidden shrink-0 group">
                          <img src={img} alt={`preview ${idx}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setProdImages(prev => prev.filter((_, i) => i !== idx))}
                            className="absolute top-1 right-1 bg-black/70 text-red-400 p-1 rounded-full shadow-sm opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                      <label htmlFor="prod-multi-file-input" className="w-20 h-20 border-2 border-dashed border-[var(--border)] hover:border-[#FF6B35] rounded-xl flex items-center justify-center cursor-pointer transition-colors shrink-0">
                        <Plus className="w-6 h-6 text-[var(--muted)]" />
                        <input 
                          type="file" multiple accept="image/*"
                          onChange={handleImageUpload}
                          className="hidden" id="prod-multi-file-input"
                        />
                      </label>
                    </div>
                    {uploadingMedia && <p className="text-xs text-[#FF6B35] font-bold">Processing media...</p>}
                  </div>
                </div>

                {/* Product Video Uploader */}
                <div className="space-y-2 border-t border-[var(--border)] pt-3">
                  <label className="text-[var(--muted)] block">Product Video (Max 5MB)</label>
                  <div className="flex items-center gap-4">
                    <div className="w-24 h-16 bg-[var(--bg-secondary)] border border-[var(--border)] rounded-xl flex items-center justify-center overflow-hidden shrink-0">
                      {prodVideo ? (
                        <video src={prodVideo} className="w-full h-full object-cover" controls />
                      ) : (
                        <div className="text-[9px] text-[var(--muted)] text-center">No Video</div>
                      )}
                    </div>
                    <div className="flex-1 space-y-1">
                      <input 
                        type="file" accept="video/mp4,video/webm"
                        onChange={handleVideoUpload}
                        className="hidden" id="prod-video-input"
                      />
                      <label htmlFor="prod-video-input" className="px-4 py-2 bg-[var(--bg-secondary)] hover:bg-[var(--border)] text-[var(--text)] font-bold rounded-xl border border-[var(--border)] cursor-pointer inline-block">
                        {prodVideo ? 'Replace Video' : 'Upload Video'}
                      </label>
                      <button 
                        type="button" 
                        onClick={() => setProdVideo('')} 
                        className={`ml-2 px-3 py-2 text-red-500 hover:bg-red-500/10 rounded-xl font-bold ${!prodVideo && 'hidden'}`}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>

                {/* Action footer */}
                <div className="flex justify-end gap-3 pt-4 border-t border-[var(--border)] font-bold text-xs">
                  <button 
                    type="button" onClick={() => { setIsProductModalOpen(false); resetProductForm(); }}
                    className="px-4 py-2 bg-[var(--border)] hover:opacity-80 rounded-xl text-[var(--text)]"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    className="px-5 py-2 bg-[#FF6B35] hover:bg-orange-600 text-white rounded-xl shadow"
                  >
                    Save Menu Listing
                  </button>
                </div>

              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DEDICATED SELLER CREATE SHORT MODAL (Triggered directly from Menu Products or Shorts Studio) */}
      <CreateShortModal
        isOpen={isShortModalOpen}
        onClose={() => {
          setIsShortModalOpen(false);
          setCreateShortProduct(null);
        }}
        seller={seller}
        token={token}
        initialProduct={createShortProduct}
        sellerProducts={products}
        onSuccess={() => {
          fetchSellerShorts();
          if (showToast) showToast('Short published to Craffle feed! 🎉', 'success');
        }}
        showToast={showToast || (() => {})}
      />

    </div>
  );
}
