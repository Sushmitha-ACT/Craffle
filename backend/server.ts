import 'dotenv/config';
import dns from 'node:dns';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import mongoose from 'mongoose';

// Fix for Windows / ISP DNS resolution issues with MongoDB Atlas SRV and shard records
try {
  const existing = dns.getServers();
  dns.setServers(['8.8.8.8', '1.1.1.1', ...existing.filter(s => s !== '8.8.8.8' && s !== '1.1.1.1')]);
  if (dns.setDefaultResultOrder) {
    dns.setDefaultResultOrder('ipv4first');
  }
} catch (dnsErr) {
  console.warn('[DNS] Warning: Could not configure fallback DNS servers:', dnsErr);
}

import authRoutes from './routes/auth.routes.js';
import sellerRoutes from './routes/seller.routes.js';
import adminRoutes from './routes/admin.routes.js';
import productsRoutes from './routes/products.routes.js';
import ordersRoutes from './routes/orders.routes.js';
import reviewsRoutes from './routes/reviews.routes.js';
import wishlistRoutes from './routes/wishlist.routes.js';
import notificationsRoutes from './routes/notifications.routes.js';
import supportRoutes from './routes/support.routes.js';
import geminiRoutes from './routes/gemini.routes.js';
import profileRoutes from './routes/profile.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import cartRoutes from './routes/cart.routes.js';
import deliveryPartnerRoutes from './routes/deliveryPartner.routes.js';
import shortsRoutes from './routes/shorts.routes.js';
import giftDetectiveRoutes from './routes/giftDetective.routes.js';
import visualSearchRoutes from './routes/visualSearch.routes.js';
import { visualSearchService } from './services/visualSearchService.js';
import { getFeeConfig } from './services/commissionService.js';

const app = express();
// Trust reverse proxy (Cloudflare Tunnel / TLS terminator) so req.secure & X-Forwarded-Proto work properly
app.set('trust proxy', 1);

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self)');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Strict CORS allowlist for development & configured production origins
const allowedStaticOrigins = new Set<string>([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  ...(process.env.APP_URL ? [process.env.APP_URL.replace(/\/$/, '')] : []),
  ...(process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)
    : [])
]);

function isOriginAllowed(origin: string): boolean {
  const normalized = origin.replace(/\/$/, '');
  if (allowedStaticOrigins.has(normalized)) return true;
  if (process.env.NODE_ENV !== 'production' && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(normalized)) {
    return true;
  }
  return false;
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    if (isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
      }
    } else if (req.method === 'OPTIONS') {
      return res.status(403).json({ error: 'CORS origin not allowed' });
    }
  }
  next();
});

app.use(express.json({
  limit: '50mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use('/uploads', express.static(path.join(process.cwd(), 'public', 'uploads')));

// Connect to MongoDB
const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/craffle';
console.log('Connecting to MongoDB:', uri.replace(/:([^@]+)@/, ':****@'));
mongoose.connect(uri)
  .then(async () => {
    console.log('Connected to MongoDB successfully');
    try {
      const { Seller } = await import('./models/Seller.js');
      const updateResult = await Seller.updateMany(
        {
          $or: [
            { adminApprovalStatus: 'APPROVED' },
            { verificationStatus: 'Approved' }
          ]
        },
        {
          $set: {
            adminApprovalStatus: 'APPROVED',
            verificationStatus: 'Approved',
            isApproved: true,
            rejectionReason: ''
          }
        }
      );
      if (updateResult.modifiedCount > 0) {
        console.log(`[Startup Sync] Backfilled isApproved=true for ${updateResult.modifiedCount} approved seller(s)`);
      }
      // Initialize visual search embedding cache from MongoDB
      visualSearchService.syncCacheFromDatabase().catch(err => {
        console.warn('[Startup Sync] Visual search cache init warning:', err.message);
      });
      // Ensure Craffle 0% commission fee config exists
      getFeeConfig()
        .then(cfg => console.log(`[Startup Sync] Product sales commission: 0% | Service fee: ${cfg.isConfigured ? `${cfg.serviceFeeType} ₹/${cfg.serviceFeeValue}` : 'unconfigured (0)'}`))
        .catch(err => console.warn('[Startup Sync] Fee config init warning:', err.message));
    } catch (err) {
      console.warn('[Startup Sync] Seller sync warning:', err);
    }
  })
  .catch(err => console.error('MongoDB connection error:', err));


// Rate Limit (Mocked for brevity)
app.use('/api/', (req, res, next) => { next(); });

// Routes
app.use(authRoutes);
app.use(sellerRoutes);
app.use(adminRoutes);
app.use(productsRoutes);
app.use(ordersRoutes);
app.use(reviewsRoutes);
app.use(wishlistRoutes);
app.use(notificationsRoutes);
app.use(supportRoutes);
app.use(geminiRoutes);
app.use(profileRoutes);
app.use(paymentRoutes);
app.use(cartRoutes);
app.use(deliveryPartnerRoutes);
app.use(shortsRoutes);
app.use(giftDetectiveRoutes);
app.use(visualSearchRoutes);


// 12. VITE MIDDLEWARE & STATIC ASSET INGRESS

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Craffle full-stack server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();

