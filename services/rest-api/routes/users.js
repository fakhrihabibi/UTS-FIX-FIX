const express = require('express');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { validateUser, validateLogin } = require('../middleware/validation');
const fs = require('fs');

const router = express.Router();

// Ambil path dari environment
const PRIVATE_KEY_PATH = process.env.PRIVATE_KEY_PATH;
const PUBLIC_KEY_PATH = process.env.PUBLIC_KEY_PATH;
let JWT_PRIVATE_KEY;
let JWT_PUBLIC_KEY;

try {
  // Path ini relatif terhadap WORKDIR container (/app)
  JWT_PRIVATE_KEY = fs.readFileSync(PRIVATE_KEY_PATH, 'utf8');
  JWT_PUBLIC_KEY = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8');
  console.log('Successfully loaded JWT keys from files.');
} catch (err) {
  console.error('CRITICAL: Failed to read JWT key files! Check paths and docker volumes.', err);
  process.exit(1); // Hentikan app jika key tidak bisa dibaca
};

// --- In-memory database ---
let users = [];
let teams = [
  { id: 't1', name: 'Frontend Team' },
  { id: 't2', name: 'Backend Team' }
];

// --- Rute Autentikasi (Tidak Diproteksi) ---

// GET /api/auth/public-key - Expose public key untuk API Gateway
router.get('/auth/public-key', (req, res) => {
  res.status(200).json({ publicKey: JWT_PUBLIC_KEY });
});

// POST /api/auth/register - Registrasi user baru
router.post('/auth/register', validateUser, async (req, res) => {
  const { name, email, age, role = 'user', password } = req.body;
  
  const existingUser = users.find(u => u.email === email);
  if (existingUser) {
    return res.status(409).json({
      error: 'Email already exists',
      message: 'A user with this email already exists'
    });
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);
  
  const newUser = {
    id: uuidv4(),
    name,
    email,
    age,
    role,
    password: hashedPassword,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  
  users.push(newUser);
  
  res.status(201).json({
    message: 'User registered successfully',
    user: { id: newUser.id, name: newUser.name, email: newUser.email }
  });
});

// POST /api/auth/login - Login user
router.post('/auth/login', validateLogin, async (req, res) => {
  const { email, password } = req.body;

  const user = users.find(u => u.email === email);
  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials', message: 'User not found' });
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    return res.status(401).json({ error: 'Invalid credentials', message: 'Invalid password' });
  }

  const payload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role
  };

  jwt.sign(
    payload,
    JWT_PRIVATE_KEY,
    { expiresIn: '1h', algorithm: 'RS256' },
    (err, token) => {
      if (err) throw err;
      res.json({
        message: 'Login successful',
        token: token
      });
    }
  );
});

// --- Rute yang Diproteksi (Akan diverifikasi oleh Gateway) ---

// GET /api/users - Get all users
router.get('/users', (req, res) => {
  const userEmail = req.headers['x-user-email'];
  console.log(`Request to /api/users by ${userEmail}`);

  const safeUsers = users.map(u => ({
    id: u.id,
    name: u.name,
    email: u.email,
    age: u.age,
    role: u.role
  }));
  
  res.json(safeUsers);
});

// GET /api/users/:id - Get user by ID
router.get('/users/:id', (req, res) => {
  const user = users.find(u => u.id === req.params.id);
  
  if (!user) {
    return res.status(404).json({
      error: 'User not found',
      message: `User with ID ${req.params.id} does not exist`
    });
  }
  
  const safeUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    age: user.age,
    role: user.role
  };
  
  res.json(safeUser);
});

// GET /api/teams - Get all teams
router.get('/teams', (req, res) => {
  const userEmail = req.headers['x-user-email'];
  console.log(`Request to /api/teams by ${userEmail}`);
  res.json(teams);
});

// --- FITUR BARU: Tambah User dari Dalam Dashboard ---
// POST /api/users - Create new user (Protected by Gateway)
router.post('/users', validateUser, async (req, res) => {
  const { name, email, age, role = 'user', password } = req.body;
  
  const existingUser = users.find(u => u.email === email);
  if (existingUser) {
    return res.status(409).json({
      error: 'Email already exists',
      message: 'A user with this email already exists'
    });
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);
  
  const newUser = {
    id: uuidv4(),
    name,
    email,
    age,
    role,
    password: hashedPassword,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  
  users.push(newUser);
  
  res.status(201).json({
    message: 'User created successfully',
    user: { id: newUser.id, name: newUser.name, email: newUser.email }
  });
});


module.exports = router;