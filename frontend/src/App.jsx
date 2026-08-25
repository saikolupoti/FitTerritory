import { Navigate, Route, Routes, NavLink, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from './auth.jsx';
import { useTheme } from './theme.jsx';
import { api } from './api';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Home from './pages/Home.jsx';
import MapView from './pages/MapView.jsx';
import Record from './pages/Record.jsx';
import MyBases from './pages/MyBases.jsx';
import Notifications from './pages/Notifications.jsx';
import Profile from './pages/Profile.jsx';

function RequireAuth({ children }) {
  const { isAuthed } = useAuth();
  const loc = useLocation();
  if (!isAuthed) return <Navigate to="/login" state={{ from: loc }} replace />;
  return children;
}

function Shell({ children }) {
  const { user, logout } = useAuth();
  const { mode, effective, cycle } = useTheme();
  const [unread, setUnread] = useState(0);

  const themeIcon = mode === 'auto' ? '🌗' : mode === 'light' ? '☀️' : '🌙';
  const themeLabel = mode === 'auto' ? `Auto (${effective})` : mode.charAt(0).toUpperCase() + mode.slice(1);

  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        const list = await api.notifications(true);
        if (active) setUnread(Array.isArray(list) ? list.length : 0);
      } catch { /* ignore */ }
    }
    poll();
    const id = setInterval(poll, 20000);
    return () => { active = false; clearInterval(id); };
  }, []);

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">Fit<span>Territory</span></div>
        <div className="user">
          <span className="who">{user?.username}</span>
          <NavLink to="/alerts" className="ghost topbar-alerts" title="Alerts" aria-label="Alerts">
            <span className="ico">🔔</span>
            {unread > 0 && <span className="badge">{unread}</span>}
          </NavLink>
          <button
            className="ghost theme-toggle"
            onClick={cycle}
            title={`Theme: ${themeLabel} — tap to switch`}
            aria-label={`Theme: ${themeLabel}`}
          >
            {themeIcon}
          </button>
          <button className="ghost" onClick={logout}>Logout</button>
        </div>
      </div>

      <div className="content">{children}</div>

      <nav className="bottomnav">
        <NavLink to="/" end className={({ isActive }) => isActive ? 'active' : ''}>
          <span className="ico">🏠</span>Home
        </NavLink>
        <NavLink to="/map" className={({ isActive }) => isActive ? 'active' : ''}>
          <span className="ico">🗺️</span>Map
        </NavLink>
        <NavLink to="/record" className={({ isActive }) => 'record-tab' + (isActive ? ' active' : '')}>
          <span className="rec-fab"><span className="rec-dot" /></span>
          <span className="rec-label">Record</span>
        </NavLink>
        <NavLink to="/bases" className={({ isActive }) => isActive ? 'active' : ''}>
          <span className="ico">🏰</span>Bases
        </NavLink>
        <NavLink to="/profile" className={({ isActive }) => isActive ? 'active' : ''}>
          <span className="ico">👤</span>Profile
        </NavLink>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/" element={<RequireAuth><Shell><Home /></Shell></RequireAuth>} />
      <Route path="/map" element={<RequireAuth><Shell><MapView /></Shell></RequireAuth>} />
      <Route path="/record" element={<RequireAuth><Shell><Record /></Shell></RequireAuth>} />
      <Route path="/bases" element={<RequireAuth><Shell><MyBases /></Shell></RequireAuth>} />
      <Route path="/profile" element={<RequireAuth><Shell><Profile /></Shell></RequireAuth>} />
      <Route path="/alerts" element={<RequireAuth><Shell><Notifications /></Shell></RequireAuth>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
