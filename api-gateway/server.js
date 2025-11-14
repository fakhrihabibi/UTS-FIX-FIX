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

const keyCache = new NodeCache({ stdTTL: 3600 });
const PUBLIC_KEY_CACHE_KEY = 'userServicePublicKey';
const USER_SERVICE_PUBLIC_KEY_URL = process.env.USER_SERVICE_PUBLIC_KEY_URL;

async function getPublicKey() {
  try {
    const cachedKey = keyCache.get(PUBLIC_KEY_CACHE_KEY);
    if (cachedKey) {
      console.log('Serving Public Key from cache');
      return cachedKey;
    }
    console.log('Fetching Public Key from User Service...');
    const response = await axios.get(USER_SERVICE_PUBLIC_KEY_URL);
    if (!response.data || !response.data.publicKey) {
      throw new Error('Invalid public key response from User Service');
    }
    const publicKey = response.data.publicKey;
    keyCache.set(PUBLIC_KEY_CACHE_KEY, publicKey);
    return publicKey;
  } catch (error) {
    console.error('CRITICAL: Failed to fetch public key from User Service.', error.message);
    return null;
  }
}

app.use(helmet());
app.use(cors({
  origin: [
    'http://localhost:3002', 'http://localhost:3000',
    'http://frontend-app:3002'
  ],
  credentials: true
}));
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: 'Too many requests from this IP, please try again later.'
});
app.use(limiter);

// --- Middleware Verifikasi JWT (Hanya untuk HTTP) ---
const verifyToken = async (req, res, next) => {
  
  // (Kita tidak perlu lagi mengecek WebSocket di sini)

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized', message: 'No token provided' });
  }

  try {
    const publicKey = await getPublicKey();
    if (!publicKey) {
      return res.status(503).json({ error: 'Service Unavailable', message: 'Could not verify token, auth service down.' });
    }
    const decoded = jwt.verify(token, publicKey, { algorithms: ['RS256'] });
    req.user = decoded; 
    next();
  } catch (err) {
    console.error('JWT Verification Error:', err.message);
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid or expired token' });
  }
};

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

const REST_API_URL = process.env.REST_API_URL || 'http://localhost:3001';
const GRAPHQL_API_URL = process.env.GRAPHQL_API_URL || 'http://localhost:4000';

// addUserHeaders HANYA untuk REST API
const addUserHeaders = (proxyReq, req, res) => {
  if (req.user) { 
    proxyReq.setHeader('x-user-id', req.user.id);
    proxyReq.setHeader('x-user-email', req.user.email);
    proxyReq.setHeader('x-user-role', req.user.role);
    console.log(`[Proxy HTTP] Forwarding request for ${req.user.email} to ${proxyReq.path}`);
  } else {
    console.log(`[Proxy HTTP] Forwarding unauthenticated request to ${proxyReq.path}`);
  }
};

const restApiProxy = createProxyMiddleware({
  target: REST_API_URL,
  changeOrigin: true,
  onProxyReq: addUserHeaders,
  onError: (err, req, res) => {
    console.error('REST API Proxy Error:', err.message);
    res.status(500).json({ error: 'REST API service unavailable' });
  }
});

// Proxy GraphQL SEKARANG JAUH LEBIH SEDERHANA
const graphqlApiProxy = createProxyMiddleware({
  target: GRAPHQL_API_URL,
  changeOrigin: true,
  ws: true,
  // Kita HAPUS onProxyReq dan onProxyReqWs. Biarkan GraphQL menangani auth.
  onError: (err, req, res) => {
    console.error('GraphQL API Proxy Error:', err.message);
    res.status(500).json({ error: 'GraphQL API service unavailable' });
  }
});

// --- Terapkan Rute ---
app.use('/api/auth', restApiProxy); // Public

// PERUBAHAN BESAR: Rute /graphql SEKARANG PUBLIC
// (Middleware 'verifyToken' dihapus dari sini)
app.use('/graphql', graphqlApiProxy); 

app.use('/api/users', verifyToken, restApiProxy); // Dilindungi
app.use('/api/teams', verifyToken, restApiProxy); // Dilindungi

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
  console.log(`🔄 Proxying /graphql to: ${GRAPHQL_API_URL} (Auth handled by upstream)`);
  // Kita hapus getPublicKey() dari startup untuk mencegah race condition
});

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => console.log('Process terminated'));
});

module.exports = app;