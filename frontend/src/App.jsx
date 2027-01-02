import { Link, Navigate, Route, Routes, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from './auth.jsx';
import { useTheme } from './theme.jsx';
import { api } from './api';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Home from './pages/Home.jsx';
import Forgot from './pages/Forgot.jsx';
import Deleted from './pages/Deleted.jsx';
import Invited from './pages/Invited.jsx';
import Settings from './pages/Settings.jsx';
import Outbox from './components/Outbox.jsx';
import Moments from './components/Moments.jsx';
import { useLoadFriends } from './friends';
import { syncPush } from './push';
import { MapView, Record, fetchMapPages } from './mapPages';
import './map-screens.css'; // here, not with the pages, so it stays before the theme styles
import Leaderboard from './pages/Leaderboard.jsx';
import MyBases from './pages/MyBases.jsx';
import Notifications from './pages/Notifications.jsx';
import Profile from './pages/Profile.jsx';
import Progress from './pages/Progress.jsx';
import Icon from './components/Icon.jsx';
import useSlideMenu from './components/useSlideMenu.js';
import LoadGuard from './components/LoadGuard.jsx';

function RequireAuth({ children }) {
  const { isAuthed } = useAuth();
  const loc = useLocation();
  if (!isAuthed) return <Navigate to="/login" state={{ from: loc }} replace />;
  return children;
}

// Which of the five phone tabs the lens rests on. Record is always lit, so it has none.
const TABS = { '/': 0, '/map': 1, '/bases': 3, '/leaderboard': 3, '/profile': 4 };
const SLIDE = ['/', '/map', '/record', '/bases', '/profile'];

// An empty map while the map's code is on its way.
const emptyMap = <div className="map-page" role="status" aria-label="Loading map" />;

function Shell({ children }) {
  const { mode, effective, cycle } = useTheme();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const nav = useNavigate();
  const [alerts, setAlerts] = useState([]); // the unread ones
  const unread = alerts.length;
  const menuRef = useSlideMenu(SLIDE, TABS[pathname] ?? (pathname === '/record' ? 2 : undefined));

  const themeIcon = mode === 'auto' ? 'auto' : mode === 'light' ? 'sun' : 'moon';
  const themeLabel = mode === 'auto' ? `Auto (${effective})` : mode.charAt(0).toUpperCase() + mode.slice(1);

  const poll = useCallback(async () => {
    try {
      const list = await api.notifications(true);
      setAlerts(Array.isArray(list) ? list : []);
    } catch (error) {
      console.warn('Unable to refresh the unread alert count.', error);
    }
  }, []);
  useEffect(() => {
    poll();
    const id = setInterval(poll, 20000);
    return () => clearInterval(id);
  }, [poll]);

  // A notification was tapped while the app was open. It never leaves a walk being recorded.
  useEffect(() => {
    const opened = (event) => {
      if (typeof event.data?.open === 'string' && /^\/(?!\/)/.test(event.data.open) && window.location.pathname !== '/record') nav(event.data.open);
    };
    navigator.serviceWorker?.addEventListener('message', opened);
    return () => navigator.serviceWorker?.removeEventListener('message', opened);
  }, [nav]);

  useEffect(fetchMapPages, []);

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="FitTerritory home"><img src="/icons/logo-small.png" alt="" width="34" height="34" />Fit<span>Territory</span></NavLink>
        <div className="user">
          <NavLink to="/leaderboard" className="ghost topbar-alerts topbar-board icon-button" title="Leaderboard" aria-label="Leaderboard">
            <Icon name="trophy" />
          </NavLink>
          <NavLink to="/alerts" className="ghost topbar-alerts icon-button" title="Alerts"
            aria-label={unread > 0 ? `Alerts, ${unread} unread` : 'Alerts'}>
            <Icon name="bell" />
            {unread > 0 && <span className="badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
          </NavLink>
          <button
            className="ghost theme-toggle icon-button"
            onClick={cycle}
            title={`Theme: ${themeLabel} — tap to switch`}
            aria-label={`Theme: ${themeLabel}. Switch theme`}
          >
            <Icon name={themeIcon} />
          </button>
        </div>
      </header>

      <div className="content"><LoadGuard key={pathname}>{children}</LoadGuard></div>
      {pathname === '/' && <Moments key={user.userId} user={user} alerts={alerts} onRead={poll} />}

      <nav className="bottomnav" ref={menuRef} aria-label="Main navigation" data-tab={TABS[pathname] ?? 'none'} style={{ '--tab': TABS[pathname] ?? 2 }}>
        <Link to="/" className="nav-brand" aria-hidden="true" tabIndex={-1}><img src="/icons/logo-small.png" alt="" width="34" height="34" />Fit<span>Territory</span></Link>
        <NavLink to="/" end className={({ isActive }) => isActive ? 'active' : ''}>
          <Icon name="home" size={24} /><span className="nav-label">Home</span>
        </NavLink>
        <NavLink to="/map" className={({ isActive }) => isActive ? 'active' : ''}>
          <Icon name="map" size={24} /><span className="nav-label">Map</span>
        </NavLink>
        <NavLink to="/record" className={({ isActive }) => 'record-tab' + (isActive ? ' active' : '')}>
          <span className="rec-fab"><Icon name="record" size={24} /></span>
          <span className="nav-label rec-label">Record</span>
        </NavLink>
        <NavLink to="/bases" className={({ isActive }) => isActive ? 'active' : pathname === '/leaderboard' ? 'holds-board' : ''}>
          <Icon name="bases" size={24} /><span className="nav-label">Bases</span>
        </NavLink>
        <NavLink to="/leaderboard" className={({ isActive }) => 'nav-board' + (isActive ? ' active' : '')}>
          <Icon name="trophy" size={24} /><span className="nav-label">Leaderboard</span>
        </NavLink>
        <NavLink to="/profile" className={({ isActive }) => isActive ? 'active' : ''}>
          <Icon name="user" size={24} /><span className="nav-label">Profile</span>
        </NavLink>
      </nav>
    </div>
  );
}

export default function App() {
  const { user, isAuthed } = useAuth();
  const userId = isAuthed ? user.userId : null;
  useLoadFriends(userId);
  useEffect(() => {
    if (userId) syncPush(userId).catch((error) => console.warn('Notifications could not be renewed.', error.message));
  }, [userId]);
  return (<>
    {userId && <Outbox key={userId} userId={userId} />}
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot" element={<Forgot />} />
      <Route path="/deleted" element={<Deleted />} />
      <Route path="/j/:code" element={<Invited />} />

      <Route path="/" element={<RequireAuth><Shell><Home key={user?.userId} /></Shell></RequireAuth>} />
      <Route path="/map" element={<RequireAuth><Shell><LoadGuard key="map"><MapView waiting={emptyMap} /></LoadGuard></Shell></RequireAuth>} />
      <Route path="/record" element={<RequireAuth><Shell><LoadGuard key="record"><Record key={user?.userId} waiting={emptyMap} /></LoadGuard></Shell></RequireAuth>} />
      <Route path="/leaderboard" element={<RequireAuth><Shell><Leaderboard /></Shell></RequireAuth>} />
      <Route path="/bases" element={<RequireAuth><Shell><MyBases /></Shell></RequireAuth>} />
      <Route path="/profile" element={<RequireAuth><Shell><Profile /></Shell></RequireAuth>} />
      <Route path="/progress" element={<RequireAuth><Shell><Progress key={user?.userId} /></Shell></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><Shell><Settings key={user?.userId} /></Shell></RequireAuth>} />
      <Route path="/alerts" element={<RequireAuth><Shell><Notifications /></Shell></RequireAuth>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </>);
}
