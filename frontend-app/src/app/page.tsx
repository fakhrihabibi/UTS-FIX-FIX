'use client';

import { useState, useEffect } from 'react';
import { useQuery, useMutation, gql, useSubscription } from '@apollo/client';
import { authApi, userApi, RegisterData } from '@/lib/api';

// --- GraphQL queries ---
const GET_TASKS = gql`
  query GetTasks {
    tasks {
      id
      title
      description
      status
      authorEmail
      createdAt
    }
  }
`;

const CREATE_TASK = gql`
  mutation CreateTask($title: String!, $description: String!) {
    createTask(title: $title, description: $description) {
      id
      title
      description
      status
      authorEmail
      createdAt
    }
  }
`;

// --- BARU: Mutasi untuk update status ---
const UPDATE_TASK_STATUS = gql`
  mutation UpdateTaskStatus($id: ID!, $status: TaskStatus!) {
    updateTaskStatus(id: $id, status: $status) {
      id
      status
    }
  }
`;

const TASK_ADDED_SUBSCRIPTION = gql`
  subscription OnTaskAdded {
    taskAdded {
      id
      title
      authorEmail
    }
  }
`;


export default function Home() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  // --- State untuk Auth ---
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);

  // --- Form state ---
  const [registerForm, setRegisterForm] = useState({ name: '', email: '', age: '', password: '' });
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [newTask, setNewTask] = useState({ title: '', description: '' });
  const [internalUser, setInternalUser] = useState({ name: '', email: '', age: '', password: '' });


  // --- GraphQL (Tasks) ---
  const { data: tasksData, loading: tasksLoading, refetch: refetchTasks } = useQuery(GET_TASKS, {
    skip: !isLoggedIn, 
  });
  const [createTask] = useMutation(CREATE_TASK);
  // --- BARU: Inisialisasi hook mutasi status ---
  const [updateTaskStatus] = useMutation(UPDATE_TASK_STATUS);

  // --- Notifikasi Real-time (Tasks) ---
  useSubscription(TASK_ADDED_SUBSCRIPTION, {
    onSubscriptionData: ({ subscriptionData }) => {
      const { taskAdded } = subscriptionData.data;
      alert(`🔔 New Task Added: "${taskAdded.title}" by ${taskAdded.authorEmail}`);
      refetchTasks();
    },
    skip: !isLoggedIn,
  });


  // Cek token di localStorage saat komponen mount
  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (storedToken) {
      setToken(storedToken);
      setIsLoggedIn(true);
    }
  }, []);

  // Fetch users (hanya jika sudah login)
  useEffect(() => {
    if (isLoggedIn) {
      fetchUsers();
      refetchTasks();
    }
  }, [isLoggedIn, refetchTasks]); 

  const fetchUsers = async () => {
    try {
      setLoading(true);
      const response = await userApi.getUsers();
      setUsers(response.data);
    } catch (error: any) {
      console.error('Error fetching users:', error);
      if (error.response && error.response.status === 401) {
        handleLogout(); 
      }
      setAuthError('Failed to fetch users. Please login again.');
    } finally {
      setLoading(false);
    }
  };

  // --- Handler Form Auth ---
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      await authApi.register({
        ...registerForm,
        age: parseInt(registerForm.age)
      });
      const response = await authApi.login({
        email: registerForm.email,
        password: registerForm.password
      });
      
      const { token } = response.data;
      localStorage.setItem('token', token);
      setToken(token);
      setIsLoggedIn(true);
      setRegisterForm({ name: '', email: '', age: '', password: '' });

    } catch (error: any) {
      console.error('Error registering:', error);
      setAuthError(error.response?.data?.message || 'Registration failed');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const response = await authApi.login(loginForm);
      const { token } = response.data;
      
      localStorage.setItem('token', token);
      setToken(token);
      setIsLoggedIn(true);
      setLoginForm({ email: '', password: '' });

    } catch (error: any) {
      console.error('Error logging in:', error);
      setAuthError(error.response?.data?.message || 'Login failed');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setIsLoggedIn(false);
    setUsers([]); 
    setIsRegistering(false); 
  };

  // --- Handler Form Task ---
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createTask({
        variables: newTask,
      });
      setNewTask({ title: '', description: '' });
      refetchTasks();
    } catch (error) {
      console.error('Error creating task:', error);
    }
  };

  const handleCreateUserInside = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const userData: RegisterData = {
        ...internalUser,
        age: parseInt(internalUser.age)
      };
      await userApi.createUserInside(userData);
      setInternalUser({ name: '', email: '', age: '', password: '' }); 
      fetchUsers(); 
    } catch (error: any) {
      console.error('Error creating user inside:', error);
      alert(error.response?.data?.message || 'Failed to create user');
    }
  };

  // --- BARU: Handler untuk mengubah status ---
  const handleStatusChange = async (e: React.ChangeEvent<HTMLSelectElement>, id: string) => {
    const newStatus = e.target.value;
    try {
      await updateTaskStatus({
        variables: { id, status: newStatus },
      });
      refetchTasks(); // Refresh daftar task untuk menampilkan status baru
    } catch (error) {
      console.error('Error updating task status:', error);
    }
  };


  // --- JSX (Tampilan) ---
  return (
    <div className="min-h-screen bg-gray-100 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <h1 className="text-4xl font-bold text-center text-gray-900 mb-12">
          Task Management App
        </h1>
        
        {isLoggedIn && (
          <div className="flex justify-end mb-4">
            <button
              onClick={handleLogout}
              className="bg-gray-700 text-white px-4 py-2 rounded-md hover:bg-gray-800"
            >
              Logout
            </button>
          </div>
        )}
        
        {/* --- Tampilan AUTH (Login/Register) --- */}
        {!isLoggedIn ? (
          // ... (Kode form login/register Anda tidak berubah)
          <div className="max-w-md mx-auto"> 
            {isRegistering ? (
              <div className="bg-white shadow rounded-lg p-6">
                <h2 className="text-2xl font-bold text-gray-900 mb-6 text-center">Register New User</h2>
                <form onSubmit={handleRegister} className="mb-6">
                  <div className="grid grid-cols-1 gap-4">
                    <input type="text" placeholder="Name" value={registerForm.name} onChange={(e) => setRegisterForm({ ...registerForm, name: e.target.value })} className="border rounded-md px-3 py-2" required />
                    <input type="email" placeholder="Email" value={registerForm.email} onChange={(e) => setRegisterForm({ ...registerForm, email: e.target.value })} className="border rounded-md px-3 py-2" required />
                    <input type="number" placeholder="Age" value={registerForm.age} onChange={(e) => setRegisterForm({ ...registerForm, age: e.target.value })} className="border rounded-md px-3 py-2" min="1" max="150" required />
                    <input type="password" placeholder="Password (min 6 chars)" value={registerForm.password} onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })} className="border rounded-md px-3 py-2" required />
                    <button type="submit" className="bg-blue-500 text-white px-4 py-2 rounded-md hover:bg-blue-600">
                      Register
                    </button>
                  </div>
                </form>
                {authError && (<p className="text-red-500 text-center mt-4">{authError}</p>)}
                <p className="text-center mt-4 text-sm">
                  Already have an account?{' '}
                  <button onClick={() => { setIsRegistering(false); setAuthError(null); }} className="text-blue-500 hover:underline">
                    Login
                  </button>
                </p>
              </div>
            ) : (
              <div className="bg-white shadow rounded-lg p-6">
                <h2 className="text-2xl font-bold text-gray-900 mb-6 text-center">Login</h2>
                <form onSubmit={handleLogin} className="mb-6">
                  <div className="grid grid-cols-1 gap-4">
                    <input type="email" placeholder="Email" value={loginForm.email} onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })} className="border rounded-md px-3 py-2" required />
                    <input type="password" placeholder="Password" value={loginForm.password} onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })} className="border rounded-md px-3 py-2" required />
                    <button type="submit" className="bg-green-500 text-white px-4 py-2 rounded-md hover:bg-green-600">
                      Login
                    </button>
                  </div>
                </form>
                {authError && (<p className="text-red-500 text-center mt-4">{authError}</p>)}
                <p className="text-center mt-4 text-sm">
                  Don't have an account?{' '}
                  <button onClick={() => { setIsRegistering(true); setAuthError(null); }} className="text-blue-500 hover:underline">
                    Register
                  </button>
                </p>
              </div>
            )}
          </div>
        ) : (
          
          // --- TAMPILAN DASHBOARD (JIKA SUDAH LOGIN) ---
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Users Section (REST API) */}
            <div className="bg-white shadow rounded-lg p-6">
              <h2 className="text-2xl font-bold text-gray-900 mb-6">Users (REST API)</h2>

              {/* Form Tambah User */}
              <form onSubmit={handleCreateUserInside} className="mb-6 p-4 border rounded-md bg-gray-50">
                <h3 className="font-semibold mb-3">Add New User</h3>
                <div className="grid grid-cols-1 gap-4">
                  <input type="text" placeholder="Name" value={internalUser.name} onChange={(e) => setInternalUser({ ...internalUser, name: e.target.value })} className="border rounded-md px-3 py-2" required />
                  <input type="email" placeholder="Email" value={internalUser.email} onChange={(e) => setInternalUser({ ...internalUser, email: e.target.value })} className="border rounded-md px-3 py-2" required />
                  <input type="number" placeholder="Age" value={internalUser.age} onChange={(e) => setInternalUser({ ...internalUser, age: e.target.value })} className="border rounded-md px-3 py-2" required />
                  <input type="password" placeholder="Password" value={internalUser.password} onChange={(e) => setInternalUser({ ...internalUser, password: e.target.value })} className="border rounded-md px-3 py-2" required />
                  <button type="submit" className="bg-blue-500 text-white px-4 py-2 rounded-md hover:bg-blue-600">
                    Add User
                  </button>
                </div>
              </form>

              {/* Daftar User */}
              {loading ? (
                <p>Loading users...</p>
              ) : (
                <div className="space-y-4">
                  {users.map((user: any) => (
                    <div key={user.id} className="flex justify-between items-center p-3 border rounded">
                      <div>
                        <p className="font-semibold">{user.name}</p>
                        <p className="text-gray-600 text-sm">{user.email}</p>
                        <p className="text-gray-500 text-xs">Age: {user.age} • {user.role}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tasks Section (GraphQL) */}
            <div className="bg-white shadow rounded-lg p-6">
              <h2 className="text-2xl font-bold text-gray-900 mb-6">Tasks (GraphQL)</h2>
              
              <form onSubmit={handleCreateTask} className="mb-6">
                <div className="grid grid-cols-1 gap-4">
                  <input type="text" placeholder="Task Title" value={newTask.title} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} className="border rounded-md px-3 py-2" required />
                  <textarea placeholder="Task Description" value={newTask.description} onChange={(e) => setNewTask({ ...newTask, description: e.target.value })} className="border rounded-md px-3 py-2 h-24" required />
                  <button type="submit" className="bg-green-500 text-white px-4 py-2 rounded-md hover:bg-green-600">
                    Add Task
                  </button>
                </div>
              </form>

              {tasksLoading ? (
                <p>Loading tasks...</p>
              ) : (
                <div className="space-y-4">
                  {tasksData?.tasks.map((task: any) => (
                    <div key={task.id} className="p-4 border rounded">
                      <h3 className="font-semibold text-lg">{task.title}</h3>
                      <p className="text-gray-600 mt-2">{task.description}</p>
                      <div className="flex justify-between items-center mt-3 text-sm">
                        <span className="text-gray-500">By: {task.authorEmail}</span>
                        
                        {/* --- PERUBAHAN TAMPILAN STATUS (Dropdown) --- */}
                        <select 
                          value={task.status} 
                          onChange={(e) => handleStatusChange(e, task.id)}
                          className={`px-2 py-0.5 rounded text-xs font-medium border-gray-300 ${
                            task.status === 'COMPLETED' ? 'bg-green-100 text-green-800 border-green-200' :
                            task.status === 'IN_PROGRESS' ? 'bg-yellow-100 text-yellow-800 border-yellow-200' :
                            'bg-gray-100 text-gray-800 border-gray-200'
                          }`}
                        >
                          <option value="PENDING">Pending</option>
                          <option value="IN_PROGRESS">In Progress</option>
                          <option value="COMPLETED">Completed</option>
                        </select>
                        {/* -------------------------------------- */}

                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}