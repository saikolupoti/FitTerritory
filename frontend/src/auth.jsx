import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';

const AuthContext = createContext(null);

const USER_KEY = 'ft_user';

function readCachedUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    const value = raw ? JSON.parse(raw) : null;
    if (value !== null && (!value || typeof value.userId !== 'string')) throw new Error('Invalid cached account.');
    return value;
  } catch (error) {
    console.warn('Unable to restore the cached account; sign in again.', error.name);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(readCachedUser);
  const [ready, setReady] = useState(false);
  const [sessionMessage, setSessionMessage] = useState('');

  useEffect(() => {
    const expire = () => {
      localStorage.removeItem(USER_KEY);
      setUser(null);
      setSessionMessage('Your session expired. Sign in again. Any saved unfinished recording stays on this device for the same account.');
    };
    const synchronize = event => {
      if (event.key === USER_KEY || event.key === 'ft_token' || event.key === null) {
        setUser(getToken() ? readCachedUser() : null);
      }
    };
    window.addEventListener('ft-auth-expired', expire);
    window.addEventListener('storage', synchronize);
    setReady(true);
    return () => {
      window.removeEventListener('ft-auth-expired', expire);
      window.removeEventListener('storage', synchronize);
    };
  }, []);

  function persist(auth) {
    // auth = { userId, token, username, totalPoints }
    setToken(auth.token);
    const u = {
      userId: auth.userId,
      username: auth.username,
      totalPoints: auth.totalPoints,
    };
    localStorage.setItem(USER_KEY, JSON.stringify(u));
    setUser(u);
    setSessionMessage('');
  }

  async function login(email, password) {
    const auth = await api.login({ email, password });
    persist(auth);
    return auth;
  }

  async function register(username, email, password, city) {
    const auth = await api.register({ username, email, password, city });
    persist(auth);
    return auth;
  }

  function logout() {
    setToken(null);
    localStorage.removeItem(USER_KEY);
    setUser(null);
    setSessionMessage('');
  }

  // Merge a partial update into the cached user (e.g. after editing the profile).
  function updateUser(patch) {
    setUser((prev) => {
      const next = { ...(prev || {}), ...patch };
      localStorage.setItem(USER_KEY, JSON.stringify(next));
      return next;
    });
  }

  const isAuthed = !!getToken() && !!user;

  return (
    <AuthContext.Provider value={{ user, ready, isAuthed, login, register, accept: persist, logout, updateUser, sessionMessage }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
