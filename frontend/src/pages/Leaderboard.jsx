import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';

const METRICS = [
  { key: 'points', label: '⭐ Points', unit: '' },
  { key: 'distance', label: '📏 Distance', unit: 'km' },
  { key: 'bases', label: '🏰 Bases', unit: '' },
];

export default function Leaderboard({ embedded = false }) {
  const { user } = useAuth();
  const [metric, setMetric] = useState('points');
  const [scope, setScope] = useState('global');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => { load(); }, [metric, scope]);

  async function load() {
    setLoading(true); setErr('');
    try {
      const res = await api.leaderboard(metric, scope, null, 20);
      setData(res);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  const unit = METRICS.find((m) => m.key === metric)?.unit || '';

  return (
    <div className={embedded ? 'stack' : 'wrap stack'}>
      <div>
        <h2 className="title" style={embedded ? { fontSize: 20 } : undefined}>Leaderboard</h2>
        {!embedded && <p className="subtitle">See who rules the streets.</p>}
      </div>

      <div className="tabs">
        {METRICS.map((m) => (
          <button key={m.key} className={metric === m.key ? 'active' : ''} onClick={() => setMetric(m.key)}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="tabs">
        <button className={scope === 'global' ? 'active' : ''} onClick={() => setScope('global')}>🌍 Global</button>
        <button className={scope === 'city' ? 'active' : ''} onClick={() => setScope('city')}>🏙️ My City</button>
      </div>

      {loading && <div className="muted">Loading…</div>}
      {err && <div className="error">{err}</div>}

      {data && (
        <div className="stack">
          {data.city && <div className="muted">City: {data.city}</div>}
          {data.entries.length === 0 && <div className="panel center muted">No entries yet.</div>}
          {data.entries.map((e) => {
            const isMe = e.userId === user?.userId;
            const rankClass = e.rank <= 3 ? `rank g${e.rank}` : 'rank';
            return (
              <div key={`${e.userId}-${e.rank}`} className="item" style={isMe ? { borderColor: 'var(--accent)' } : undefined}>
                <div className={rankClass}>{e.rank}</div>
                <div className="grow">
                  <b>{e.username}{isMe ? ' (you)' : ''}</b>
                  <div className="muted" style={{ fontSize: 12 }}>{e.city || '—'}</div>
                </div>
                <b>{metric === 'distance' ? e.value.toFixed(2) : e.value}{unit ? ` ${unit}` : ''}</b>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
