import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import Icon from '../components/Icon.jsx';

const METRICS = [
  { key: 'points', label: 'Points', icon: 'trophy', unit: '' },
  { key: 'distance', label: 'Distance', icon: 'distance', unit: 'km' },
  { key: 'bases', label: 'Bases', icon: 'bases', unit: '' },
];

export default function Leaderboard({ embedded = false }) {
  const { user } = useAuth();
  const [metric, setMetric] = useState('points');
  const [scope, setScope] = useState('global');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true); setErr(''); setData(null);
      try {
        const res = await api.leaderboard(metric, scope, null, 20);
        if (active) setData({ ...res, metric, scope });
      } catch (ex) {
        if (active) setErr(ex.message || 'Unable to load the leaderboard.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [metric, scope, reload]);

  const unit = METRICS.find((m) => m.key === metric)?.unit || '';

  return (
    <div className={embedded ? 'stack' : 'wrap stack'}>
      <div>
        <h2 className="title" style={embedded ? { fontSize: 20 } : undefined}>Leaderboard</h2>
        {!embedded && <p className="subtitle">A little friendly competition, one outing at a time.</p>}
      </div>

      <div className="tabs" role="group" aria-label="Leaderboard metric">
        {METRICS.map((m) => (
          <button key={m.key} className={metric === m.key ? 'active' : ''} aria-pressed={metric === m.key} onClick={() => setMetric(m.key)}>
            <Icon name={m.icon} size={16} /> {m.label}
          </button>
        ))}
      </div>
      <div className="tabs" role="group" aria-label="Leaderboard area">
        <button className={scope === 'global' ? 'active' : ''} aria-pressed={scope === 'global'} onClick={() => setScope('global')}><Icon name="map" size={16} /> Global</button>
        <button className={scope === 'city' ? 'active' : ''} aria-pressed={scope === 'city'} onClick={() => setScope('city')}><Icon name="location" size={16} /> My city</button>
      </div>

      {loading && <div className="muted" role="status">Loading leaderboard...</div>}
      {err && <div className="stack"><div className="error" role="alert">{err}</div>
        <button className="secondary" onClick={() => setReload((value) => value + 1)}><Icon name="refresh" /> Try again</button>
      </div>}

      {data && data.metric === metric && data.scope === scope && !loading && (
        <div className="stack">
          {data.city && <div className="muted">City: {data.city}</div>}
          {data.entries.length === 0 && <div className="panel center muted">
            {scope === 'city' && !data.city ? 'Set your city in Profile to see its leaderboard.' : 'No entries yet.'}
          </div>}
          {data.entries.map((e) => {
            const isMe = e.userId === user?.userId;
            const rankClass = e.rank <= 3 ? `rank g${e.rank}` : 'rank';
            return (
              <Link key={`${e.userId}-${e.rank}`} to={`/map?player=${e.userId}`} className="item leaderboard-entry"
                title={isMe ? 'Show your bases on the map' : `Show ${e.username}'s bases on the map`} style={isMe ? { borderColor: 'var(--primary)', background: 'var(--primary-soft)' } : undefined}>
                <div className={rankClass}>{e.rank}</div>
                <div className="grow">
                  <b>{e.username}{isMe ? ' (you)' : ''}</b>
                  <div className="muted" style={{ fontSize: 12 }}>{e.city || '—'}</div>
                </div>
                <b>{metric === 'distance' ? e.value.toFixed(2) : e.value}{unit ? ` ${unit}` : ''}</b>
                <Icon name="chevron-right" size={16} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
