import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './lib/api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check for existing JWT token on mount
    const token = localStorage.getItem('jwtToken');
    if (token) {
      api('/api/auth/me')
        .then((d) => setUser(d.user))
        .catch(() => {
          // Token invalid, clear it
          localStorage.removeItem('jwtToken');
          setUser(null);
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (username, password) => {
    const d = await api('/api/auth/login', { method: 'POST', body: { username, password } });
    
    // Store JWT token in localStorage
    if (d.token) {
      localStorage.setItem('jwtToken', d.token);
    }
    
    setUser(d.user);
    return d;
  };
  
  const logout = async () => {
    // Remove JWT token from localStorage
    localStorage.removeItem('jwtToken');
    setUser(null);
    
    // Optional: Call logout endpoint to invalidate token on server
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      // Even if logout fails, we've already cleared local token
      console.log('Logout endpoint failed:', err);
    }
  };

  return <AuthCtx.Provider value={{ user, loading, login, logout, setUser }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
