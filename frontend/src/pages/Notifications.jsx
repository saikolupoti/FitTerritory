import { useEffect, useState } from 'react';
import { api } from '../api';

function fmtDate(s) {
  try { return new Date(s).toLocaleString(); } catch { return s; }
}

export default function Notifications() {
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

  async function readAll() {
    try {
      await api.markAllRead();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch (ex) { setErr(ex.message); }
  }

  const unread = items.filter((n) => !n.isRead).length;

  return (
    <div className="wrap stack">
      <div className="row">
        <div className="grow">
          <h2 className="title">Notifications</h2>
          <p className="subtitle">{unread} unread</p>
        </div>
        {unread > 0 && <button className="secondary" onClick={readAll}>Mark all read</button>}
      </div>

      {loading && <div className="muted">Loading…</div>}
      {err && <div className="error">{err}</div>}
      {!loading && items.length === 0 && (
        <div className="panel center muted">No notifications yet.</div>
      )}

      {items.map((n) => (
        <div
          key={n.id}
          className={`panel notif ${n.isRead ? '' : 'unread'}`}
          onClick={() => !n.isRead && readOne(n.id)}
          style={{ cursor: n.isRead ? 'default' : 'pointer' }}
        >
          <div className="row">
            {!n.isRead && <span className="dot" />}
            <b className="grow">{n.title}</b>
            <span className="muted" style={{ fontSize: 12 }}>{fmtDate(n.createdAt)}</span>
          </div>
          <div className="muted" style={{ marginTop: 4 }}>{n.body}</div>
        </div>
      ))}
    </div>
  );
}
