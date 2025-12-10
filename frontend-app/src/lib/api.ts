import axios from 'axios';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_GATEWAY_URL || 'http://localhost:3000';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor untuk menambahkan JWT Token
apiClient.interceptors.request.use(
  (config) => {
    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('token');
      if (token) {
        config.headers['Authorization'] = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// --- PERBAIKAN DI SINI ---
// Tipe data untuk register (sesuaikan dengan middleware Joi)
export type RegisterData = {
  name: string;
  email: string;
  age: number;
  password: string;
};
// -------------------------

// Tipe data untuk login
type LoginData = {
  email: string;
  password: string;
};

export const authApi = {
  register: (userData: RegisterData) => 
    apiClient.post('/api/auth/register', userData),
  login: (credentials: LoginData) => 
    apiClient.post('/api/auth/login', credentials),
};

// API calls yang sudah ada (sekarang terproteksi)
export const userApi = {
  getUsers: () => apiClient.get('/api/users'),
  getUser: (id: string) => apiClient.get(`/api/users/${id}`),
  
  // FITUR BARU: Fungsi untuk form di dashboard
  createUserInside: (userData: RegisterData) => 
    apiClient.post('/api/users', userData),

  deleteUser: (id: string) => apiClient.delete(`/api/users/${id}`),
};