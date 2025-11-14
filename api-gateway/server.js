const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const NodeCache = require('node-cache');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Cache untuk menyimpan public key (agar tidak fetch terus-menerus)
// TTL (Time To Live) 1 jam (3600 detik)
const keyCache = new NodeCache({ stdTTL: 3600 });
const PUBLIC_KEY_CACHE_KEY = 'userServicePublicKey';
const USER_SERVICE_PUBLIC_KEY_URL = process.env.USER_SERVICE_PUBLIC_KEY_URL;

// Fungsi untuk mengambil Public Key dari User Service
async function getPublicKey() {
  try {
    // Cek cache dulu
    const cachedKey = keyCache.get(PUBLIC_KEY_CACHE_KEY);
    if (cachedKey) {
      console.log('Serving Public Key from cache');
      return cachedKey;
    }

    // Jika tidak ada di cache, fetch dari User Service
    console.log('Fetching Public Key from User Service...');
    const response = await axios.get(USER_SERVICE_PUBLIC_KEY_URL);
    
    if (!response.data || !response.data.publicKey) {
      throw new Error('Invalid public key response from User Service');
    }

    const publicKey = response.data.publicKey;
    // Simpan di cache
    keyCache.set(PUBLIC_KEY_CACHE_KEY, publicKey);
    
    return publicKey;

  } catch (error) {
    console.error('CRITICAL: Failed to fetch public key from User Service.', error.message);
    // Hentikan service jika tidak bisa dapat public key?
    // Untuk demo, kita biarkan gagal request
    return null;
  }
}

// Security middleware
app.use(helmet());

// CORS configuration
app.use(cors({
  origin: [
    'http://localhost:3002', // Frontend
    'http://localhost:3000', // Gateway itself
    'http://frontend-app:3002' // Docker container name
  ],
  credentials: true
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// --- Middleware Verifikasi JWT ---
const verifyToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer <TOKEN>

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized', message: 'No token provided' });
  }

  try {
    const publicKey = await getPublicKey();
    if (!publicKey) {
      return res.status(503).json({ error: 'Service Unavailable', message: 'Could not verify token, auth service down.' });
    }

    // Verifikasi token
    const decoded = jwt.verify(token, publicKey, { algorithms: ['RS256'] });
    
    // Simpan info user di request untuk di-forward ke service lain
    req.user = decoded; 
    
    next();

  } catch (err) {
    console.error('JWT Verification Error:', err.message);
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired token' });
  }
};


// Health check endpoint (tidak perlu token)
app.get('/health', (req, res) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    services: {
      'rest-api': process.env.REST_API_URL,
      'graphql-api': process.env.GRAPHQL_API_URL
    }
  });
});

// --- Proxy Configuration ---

const REST_API_URL = process.env.REST_API_URL || 'http://localhost:3001';
const GRAPHQL_API_URL = process.env.GRAPHQL_API_URL || 'http://localhost:4000';

// Fungsi untuk menambahkan header user ke downstream services
const addUserHeaders = (proxyReq, req, res) => {
  if (req.user) {
    proxyReq.setHeader('x-user-id', req.user.id);
    proxyReq.setHeader('x-user-email', req.user.email);
    proxyReq.setHeader('x-user-role', req.user.role);
    console.log(`[Proxy] Forwarding request for ${req.user.email} to ${proxyReq.path}`);
  } else {
    console.log(`[Proxy] Forwarding unauthenticated request to ${proxyReq.path}`);
  }
};

// Proxy untuk REST API
const restApiProxy = createProxyMiddleware({
  target: REST_API_URL,
  changeOrigin: true,
  // pathRewrite di-handle oleh route-specific
  onProxyReq: addUserHeaders,
  onError: (err, req, res) => {
    console.error('REST API Proxy Error:', err.message);
    res.status(500).json({ error: 'REST API service unavailable' });
  }
});

// Proxy untuk GraphQL API
const graphqlApiProxy = createProxyMiddleware({
  target: GRAPHQL_API_URL,
  changeOrigin: true,
  ws: true, // Penting untuk Subscriptions
  onProxyReq: addUserHeaders,
  onError: (err, req, res) => {
    console.error('GraphQL API Proxy Error:', err.message);
    res.status(500).json({ error: 'GraphQL API service unavailable' });
  }
});

// --- Terapkan Rute dan Proteksi ---

// 1. Rute Autentikasi (PUBLIC - Tidak perlu token)
// /api/auth/login, /api/auth/register, /api/auth/public-key
app.use('/api/auth', restApiProxy);

// 2. Rute GraphQL (PROTECTED - Perlu token)
app.use('/graphql', verifyToken, graphqlApiProxy);

// 3. Rute REST API lainnya (PROTECTED - Perlu token)
// /api/users, /api/teams
app.use('/api/users', verifyToken, restApiProxy);
app.use('/api/teams', verifyToken, restApiProxy);


// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ 
    error: 'Route not found',
    message: `Route ${req.method} ${req.originalUrl} not found on API Gateway.`
  });
});

const server = app.listen(PORT, () => {
  console.log(`🚀 API Gateway running on port ${PORT}`);
  console.log(`🔄 Proxying /api/auth/* to: ${REST_API_URL}`);
  console.log(`🔒🔄 Proxying /api/users/* to: ${REST_API_URL} (Protected)`);
  console.log(`🔒🔄 Proxying /graphql to: ${GRAPHQL_API_URL} (Protected)`);
  // Coba fetch public key saat startup
  getPublicKey();
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => console.log('Process terminated'));
});

module.exports = app;