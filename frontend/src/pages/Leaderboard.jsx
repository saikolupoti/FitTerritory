import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import BaseTabs from '../components/BaseTabs.jsx';
import Friends from '../components/Friends.jsx';
import Icon from '../components/Icon.jsx';
import { SkeletonRows } from '../components/Skeleton.jsx';
import WeeklyGroup from '../components/WeeklyGroup.jsx';

const METRICS = [
  { key: 'points', label: 'Points', unit: '' },
  { key: 'distance', label: 'Distance', unit: 'km' },
  { key: 'bases', label: 'Bases', unit: '' },
];

export default function Leaderboard() {
  const location = useLocation();
  const [view, setView] = useState(location.state?.weekly === true ? 'weekly' : 'friends'); // weekly when opened from Home
  return (
    <div className="wrap stack">
      <h1 className="title">Leaderboard</h1>
      <BaseTabs active="board" />
      <div className="theme-seg board-views" role="group" aria-label="Leaderboard view">
        {[['friends', 'Friends'], ['weekly', 'Weekly group'], ['all', 'All time']].map(([key, label]) => (
          <button key={key} className={view === key ? 'active' : ''} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>))}
      </div>
      {view === 'friends' ? <Friends /> : view === 'weekly' ? <WeeklyGroup /> : <AllTime />}
    </div>
  );
}

function AllTime() {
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
  const score = (entry) => `${metric === 'distance' ? entry.value.toFixed(2) : entry.value.toLocaleString()}${unit ? ` ${unit}` : ''}`;
  const entries = data?.entries || [];
  const podium = entries.length >= 3 ? entries.slice(0, 3) : [];
  const link = (entry) => ({
    key: `${entry.userId}-${entry.rank}`,
    to: `/map?player=${entry.userId}`,
    title: entry.userId === user?.userId ? 'Show your bases on the map' : `Show ${entry.username}'s bases on the map`,
  });

  return (
    <>
      <div className="board-filters">
        <div className="scope" role="group" aria-label="Rank by">
          {METRICS.map((m) => (
            <button key={m.key} className={metric === m.key ? 'active' : ''} aria-pressed={metric === m.key}
              aria-label={`Rank by ${m.label.toLowerCase()}`} onClick={() => setMetric(m.key)}>{m.label}</button>
          ))}
        </div>
        <div className="area" role="group" aria-label="Leaderboard area">
          <button className={scope === 'global' ? 'active' : ''} aria-pressed={scope === 'global'} onClick={() => setScope('global')}>Everyone</button>
          <button className={scope === 'city' ? 'active' : ''} aria-pressed={scope === 'city'} onClick={() => setScope('city')}>
            {scope === 'city' && data?.city ? data.city : 'My city'}</button>
        </div>
      </div>

      {loading && <SkeletonRows count={5} label="Loading leaderboard..." />}
      {err && <div className="stack"><div className="error" role="alert">{err}</div>
        <button className="secondary" onClick={() => setReload((value) => value + 1)}><Icon name="refresh" /> Try again</button>
      </div>}

      {data && data.metric === metric && data.scope === scope && !loading && <>
        {entries.length === 0 && <div className="empty-activity"><Icon name="trophy" size={40} />
          <h2>No one here yet</h2>
          <p>{scope === 'city' && !data.city ? 'Set your city in Profile to see its leaderboard.' : 'Record a walk to be the first.'}</p>
        </div>}
        {podium.length > 0 && <ol className="podium" aria-label="Top three">
          {podium.map((entry, index) => {
            const { key, ...to } = link(entry);
            return <li key={key} className={`place-${index + 1}`}><Link {...to}>
              <span className="initial">{entry.username.charAt(0).toUpperCase()}</span>
              <b>{entry.userId === user?.userId ? 'You' : entry.username}</b>
              <span className="score">{score(entry)}</span>
              <span className="step">{entry.rank}</span>
            </Link></li>;
          })}
        </ol>}
        <ol className="rows">
          {entries.slice(podium.length).map((entry) => {
            const { key, ...to } = link(entry);
            const isMe = entry.userId === user?.userId;
            return <li key={key}><Link {...to} className={`row-button ${isMe ? 'me' : ''}`}>
              <span className="place">{entry.rank}</span>
              <span className="grow"><strong>{isMe ? `${entry.username} (you)` : entry.username}</strong>
                {entry.city && <span>{entry.city}</span>}</span>
              <b>{score(entry)}</b>
              <Icon name="chevron-right" size={18} />
            </Link></li>;
          })}
        </ol>
        {entries.length > 0 && <p className="list-note">Tap a player to see their area on the map.</p>}
      </>}
    </>
  );
}
