import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { timeAgo } from '../activityPresentation';
import Icon from '../components/Icon.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';

export default function Notifications() {
  const nav = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true); setErr('');
    try {
      const list = await api.notifications(false);
      setItems(Array.isArray(list) ? list : []);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  async function readOne(id) {
    try {
      await api.markRead(id);
      setItems((prev) => prev.map((n) => n.id === id ? { ...n, isRead: true } : n));
    } catch (ex) { setErr(ex.message); }
  }

  const placeOf = (alert) => (/^Friend/.test(alert.type) ? '/leaderboard' : alert.territoryId ? `/map?base=${alert.territoryId}` : '');
  function open(alert) {
    if (!alert.isRead) readOne(alert.id);
    if (placeOf(alert)) nav(placeOf(alert));
  }

  async function readAll() {
    try {
      await api.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (ex) { setErr(ex.message); }
  }

  const unread = items.filter((n) => !n.isRead).length;

  return (
    <div className="wrap stack">
      <div className="row page-head">
        <h1 className="title grow">Alerts</h1>
        {unread > 0 && <button className="ghost" onClick={readAll}>Mark all read</button>}
      </div>

      {loading && <SkeletonRows label="Loading your alerts..." />}
      {err && <div className="notice error" role="alert">{err} <button className="ghost" onClick={load}>Retry</button></div>}
      {!loading && !err && items.length === 0 && <div className="empty-activity">
        <Icon name="check" size={40} /><h2>You are all caught up</h2>
        <p>We will tell you here when someone takes ground from your bases.</p>
      </div>}

      <ul className="rows">
        {items.map((n) => {
          const usable = !n.isRead || placeOf(n);
          const Row = usable ? 'button' : 'div';
          return <li key={n.id}>
            <Row className={`row-button alert-row ${n.isRead ? '' : 'unread'}`} onClick={usable ? () => open(n) : undefined}>
              <span className="alert-icon"><Icon name={/Captured/.test(n.type) ? 'bases' : /^Friend/.test(n.type) ? 'users' : 'info'} size={22} /></span>
              <span className="grow"><strong>{n.title}</strong><span>{n.body}</span>
                <time dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time></span>
              {!n.isRead && <span className="dot" role="img" aria-label="Unread" />}
            </Row>
          </li>;
        })}
      </ul>
      <Link className="button-link clear" to="/settings"><Icon name="settings" /> Notifications on your phone</Link>
    </div>
  );
}
