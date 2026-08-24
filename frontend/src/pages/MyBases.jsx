import { useEffect, useState } from 'react';
import { api } from '../api';

function fmtDate(s) {
  try { return new Date(s).toLocaleString(); } catch { return s; }
}

export default function MyBases() {
  const [bases, setBases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [history, setHistory] = useState({}); // id -> items

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true); setErr('');
    try {
      const list = await api.myTerritories();
      setBases(Array.isArray(list) ? list : []);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  async function toggle(id) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (!history[id]) {
      try {
        const h = await api.territoryHistory(id);
        setHistory((prev) => ({ ...prev, [id]: h || [] }));
      } catch {
        setHistory((prev) => ({ ...prev, [id]: [] }));
      }
    }
  }

  return (
    <div className="wrap stack">
      <div>
        <h2 className="title">My Bases</h2>
        <p className="subtitle">Territories you currently own.</p>
      </div>

      {loading && <div className="muted">Loading…</div>}
      {err && <div className="error">{err}</div>}
      {!loading && bases.length === 0 && (
        <div className="panel center muted">
          No bases yet. Walk a closed loop on the Map to claim your first one! 🚶
        </div>
      )}

      {bases.map((b) => (
        <div key={b.id} className="panel stack" style={{ gap: 10 }}>
          <div className="row">
            <div className="grow">
              <b>{b.name}</b>
              <div className="muted" style={{ fontSize: 13 }}>
                {b.city || 'Unknown city'} · {b.distanceBand} km band
              </div>
            </div>
            <span className="pill">{Math.round(b.areaSqM).toLocaleString()} m²</span>
          </div>
          <div className="row" style={{ gap: 16 }}>
            <div className="stat"><b>{b.captureCount}</b><span>captures</span></div>
            <div className="stat"><b>{fmtDate(b.capturedAt).split(',')[0]}</b><span>claimed</span></div>
            <button className="ghost" style={{ marginLeft: 'auto' }} onClick={() => toggle(b.id)}>
              {openId === b.id ? 'Hide history' : 'History'}
            </button>
          </div>

          {openId === b.id && (
            <div className="stack" style={{ gap: 6 }}>
              {(history[b.id] || []).length === 0 && <div className="muted">No history.</div>}
              {(history[b.id] || []).map((h) => (
                <div key={h.id} className="item" style={{ padding: 10 }}>
                  <span className="pill">{h.action}</span>
                  <div className="grow" style={{ fontSize: 13 }}>
                    {h.action === 'Captured' && h.previousOwnerUsername
                      ? <>{h.newOwnerUsername} took it from {h.previousOwnerUsername} ({h.overlapPercentage}%)</>
                      : <>{h.newOwnerUsername}</>}
                  </div>
                  <span className="muted" style={{ fontSize: 12 }}>{fmtDate(h.capturedAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
