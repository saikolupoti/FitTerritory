import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { useTheme } from '../theme.jsx';

const EMOJIS = ['🏃', '🚶', '🏅', '🔥', '⚡', '🌟', '🐺', '🦅', '🐯', '🚀', '🏔️', '🌊'];
const COLORS = ['#fc4c02', '#16a34a', '#2563eb', '#9333ea', '#e11d48', '#f59e0b', '#0891b2', '#4b5563'];

function fmtArea(sqm) {
  if (!sqm) return '0';
  if (sqm >= 1_000_000) return (sqm / 1_000_000).toFixed(2) + ' km²';
  return Math.round(sqm).toLocaleString() + ' m²';
}
function fmtDate(s) {
  try { return new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); }
  catch { return '—'; }
}
function colorFromName(name) {
  const s = (name || '?').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return COLORS[s % COLORS.length];
}

export default function Profile() {
  const { user, logout, updateUser } = useAuth();
  const { mode, effective, setMode } = useTheme();

  const avKey = `ft-avatar-${user?.userId}`;
  const [avatar, setAvatar] = useState(() => {
    try { return JSON.parse(localStorage.getItem(avKey)) || null; } catch { return null; }
  });

  const [prof, setProf] = useState(null);
  const [stats, setStats] = useState({ bases: 0, area: 0, captures: 0, rank: null });
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [me, mine, ptsB] = await Promise.all([
          api.me().catch(() => null),
          api.myTerritories().catch(() => []),
          api.leaderboard('points', 'global', null, 100).catch(() => null),
        ]);
        if (!active) return;
        setProf(me);
        setName(me?.username || user?.username || '');
        setCity(me?.city || '');
        const bases = Array.isArray(mine) ? mine : [];
        const meRank = ptsB?.entries?.find((e) => e.userId === user?.userId)?.rank ?? null;
        setStats({
          bases: bases.length,
          area: bases.reduce((a, t) => a + (t.areaSqM || 0), 0),
          captures: bases.reduce((a, t) => a + (t.captureCount || 0), 0),
          rank: meRank,
        });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [user?.userId]);

  const color = avatar?.color || colorFromName(prof?.username || user?.username);
  const initial = (prof?.username || user?.username || '?').charAt(0).toUpperCase();

  const points = prof?.totalPoints ?? user?.totalPoints ?? 0;
  const streak = prof?.streakCount ?? 0;

  function saveAvatar(next) {
    setAvatar(next);
    try { localStorage.setItem(avKey, JSON.stringify(next)); } catch { /* ignore */ }
  }

  async function saveProfile() {
    setSaving(true); setErr('');
    try {
      const res = await api.updateProfile({ username: name.trim(), city: city.trim() });
      setProf(res);
      updateUser({ username: res.username });
      setEditing(false);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setSaving(false);
    }
  }

  const themeOptions = useMemo(() => ([
    { key: 'auto', label: `Auto`, icon: '🌗' },
    { key: 'light', label: 'Light', icon: '☀️' },
    { key: 'dark', label: 'Dark', icon: '🌙' },
  ]), []);

  return (
    <div className="wrap stack" style={{ gap: 16 }}>
      <h2 className="title">Profile</h2>

      {/* Identity card */}
      <div className="panel stack" style={{ gap: 14 }}>
        <div className="row" style={{ gap: 16, alignItems: 'center' }}>
          <button
            className="profile-avatar"
            style={{ background: color }}
            onClick={() => setPicking((p) => !p)}
            title="Change avatar"
          >
            {avatar?.emoji || initial}
            <span className="profile-avatar-edit">✎</span>
          </button>
          <div className="grow">
            <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: '-.5px' }}>
              {prof?.username || user?.username}
            </div>
            <div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>
              📍 {prof?.city || 'Unknown city'}
              {stats.rank && <> · 🏅 Rank #{stats.rank}</>}
            </div>
          </div>
          <button className="secondary" onClick={() => setEditing(true)}>Edit</button>
        </div>

        {picking && (
          <div className="avatar-picker stack" style={{ gap: 10 }}>
            <div className="muted" style={{ fontSize: 12, fontWeight: 700 }}>PICK AN EMOJI</div>
            <div className="emoji-row">
              <button
                className={`emoji-opt ${!avatar?.emoji ? 'active' : ''}`}
                onClick={() => saveAvatar({ ...(avatar || {}), emoji: null })}
                title="Use initial"
              >{initial}</button>
              {EMOJIS.map((e) => (
                <button
                  key={e}
                  className={`emoji-opt ${avatar?.emoji === e ? 'active' : ''}`}
                  onClick={() => saveAvatar({ ...(avatar || {}), emoji: e })}
                >{e}</button>
              ))}
            </div>
            <div className="muted" style={{ fontSize: 12, fontWeight: 700 }}>PICK A COLOR</div>
            <div className="emoji-row">
              {COLORS.map((c) => (
                <button
                  key={c}
                  className={`color-opt ${color === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => saveAvatar({ ...(avatar || {}), color: c })}
                />
              ))}
            </div>
            <div className="muted" style={{ fontSize: 11 }}>
              Saved on this device. Photo uploads can be added later.
            </div>
          </div>
        )}
      </div>

      {/* Stats */}
      <div className="stat-grid">
        <div className="stat-box"><span className="ico">⭐</span><b>{loading ? '—' : points}</b><span className="lbl">Points</span></div>
        <div className="stat-box"><span className="ico">🔥</span><b>{loading ? '—' : streak}</b><span className="lbl">Day streak</span></div>
        <div className="stat-box"><span className="ico">🏰</span><b>{loading ? '—' : stats.bases}</b><span className="lbl">Bases</span></div>
        <div className="stat-box"><span className="ico">⚔️</span><b>{loading ? '—' : stats.captures}</b><span className="lbl">Captures</span></div>
        <div className="stat-box"><span className="ico">🗺️</span><b style={{ fontSize: 16 }}>{loading ? '—' : fmtArea(stats.area)}</b><span className="lbl">Area held</span></div>
        <div className="stat-box"><span className="ico">🏅</span><b>{loading ? '—' : (stats.rank ? '#' + stats.rank : '—')}</b><span className="lbl">Global rank</span></div>
      </div>

      {/* Account details */}
      <div className="panel stack" style={{ gap: 0 }}>
        <div className="prof-row"><span className="muted">Email</span><b>{prof?.email || '—'}</b></div>
        <div className="prof-row"><span className="muted">City</span><b>{prof?.city || '—'}</b></div>
        <div className="prof-row"><span className="muted">Member since</span><b>{prof ? fmtDate(prof.createdAt) : '—'}</b></div>
      </div>

      {/* Appearance */}
      <div className="panel stack" style={{ gap: 10 }}>
        <div className="muted" style={{ fontWeight: 700, fontSize: 13 }}>APPEARANCE</div>
        <div className="theme-seg">
          {themeOptions.map((o) => (
            <button
              key={o.key}
              className={mode === o.key ? 'active' : ''}
              onClick={() => setMode(o.key)}
            >
              <span>{o.icon}</span> {o.label}
            </button>
          ))}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>
          {mode === 'auto' ? `Auto follows the clock — currently ${effective}.` : `Forced ${mode} mode.`}
        </div>
      </div>

      <button className="danger" onClick={logout}>Log out</button>

      {/* Edit modal */}
      {editing && (
        <div className="result-overlay" onClick={() => !saving && setEditing(false)}>
          <div className="result-modal stack" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <b style={{ fontSize: 18 }}>Edit profile</b>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>DISPLAY NAME</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
            </label>
            <label className="stack" style={{ gap: 4 }}>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>CITY</span>
              <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Hyderabad" />
            </label>
            {err && <div className="error">{err}</div>}
            <div className="row" style={{ gap: 8 }}>
              <button className="secondary grow" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
              <button className="grow" onClick={saveProfile} disabled={saving || name.trim().length < 2}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
