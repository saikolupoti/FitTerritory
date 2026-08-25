import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';

const AuthContext = createContext(null);

const USER_KEY = 'ft_user';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // If we have a token but stale/no user, we still trust the token; user object is optional.
    setReady(true);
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
    <AuthContext.Provider value={{ user, ready, isAuthed, login, register, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
