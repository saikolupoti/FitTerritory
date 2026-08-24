import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import Leaderboard from './Leaderboard.jsx';

const empty = {
  points: 0, pointsRank: null,
  distance: 0, distanceRank: null,
  bases: 0, basesRank: null,
  area: 0, captures: 0, city: null, streak: 0,
};

function fmtArea(sqm) {
  if (!sqm) return '0';
  if (sqm >= 1_000_000) return (sqm / 1_000_000).toFixed(2) + ' km²';
  return Math.round(sqm).toLocaleString() + ' m²';
}

export default function Home() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [s, setS] = useState(empty);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [mine, ptsB, distB, baseB, prof] = await Promise.all([
          api.myTerritories().catch(() => []),
          api.leaderboard('points', 'global', null, 100).catch(() => null),
          api.leaderboard('distance', 'global', null, 100).catch(() => null),
          api.leaderboard('bases', 'global', null, 100).catch(() => null),
          api.me().catch(() => null),
        ]);
        const findMe = (b) => b?.entries?.find((e) => e.userId === user?.userId);
        const mePts = findMe(ptsB);
        const meDist = findMe(distB);
        const meBase = findMe(baseB);
        const bases = Array.isArray(mine) ? mine : [];
        if (active) setS({
          points: mePts?.value ?? user?.totalPoints ?? 0,
          pointsRank: mePts?.rank ?? null,
          distance: meDist?.value ?? 0,
          distanceRank: meDist?.rank ?? null,
          bases: meBase?.value ?? bases.length,
          basesRank: meBase?.rank ?? null,
          area: bases.reduce((a, t) => a + (t.areaSqM || 0), 0),
          captures: bases.reduce((a, t) => a + (t.captureCount || 0), 0),
          city: mePts?.city || meDist?.city || meBase?.city || prof?.city || null,
          streak: prof?.streakCount ?? 0,
        });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [user?.userId]);

  const initial = (user?.username || '?').charAt(0).toUpperCase();

  return (
    <div className="wrap stack" style={{ gap: 16 }}>
      {/* Profile hero */}
      <div className="hero">
        <div className="hero-top">
          <div className="row" style={{ gap: 14 }}>
            <div className="avatar">{initial}</div>
            <div>
              <div className="hero-name">{user?.username}</div>
              <div style={{ color: 'rgba(255,255,255,.9)', fontSize: 13, fontWeight: 600 }}>
                📍 {s.city || 'Unknown city'}
                {s.pointsRank && <> · 🏅 Rank #{s.pointsRank}</>}
                {s.streak > 0 && <> · 🔥 {s.streak}-day streak</>}
              </div>
            </div>
          </div>
          <div className="hero-emoji">🏃</div>
        </div>
        <button className="record" style={{ width: '100%' }} onClick={() => nav('/record')}>
          <span className="rec-dot" />Start a walk
        </button>
      </div>

      {/* Full stat grid */}
      <div className="stat-grid">
        <div className="stat-box">
          <span className="ico">⭐</span>
          <b>{loading ? '—' : s.points}</b>
          <span className="lbl">Points</span>
          {s.pointsRank && <span className="rk">#{s.pointsRank}</span>}
        </div>
        <div className="stat-box">
          <span className="ico">📏</span>
          <b>{loading ? '—' : s.distance.toFixed(1)}</b>
          <span className="lbl">Distance (km)</span>
          {s.distanceRank && <span className="rk">#{s.distanceRank}</span>}
        </div>
        <div className="stat-box">
          <span className="ico">🏰</span>
          <b>{loading ? '—' : s.bases}</b>
          <span className="lbl">Bases owned</span>
          {s.basesRank && <span className="rk">#{s.basesRank}</span>}
        </div>
        <div className="stat-box">
          <span className="ico">🗺️</span>
          <b style={{ fontSize: 18 }}>{loading ? '—' : fmtArea(s.area)}</b>
          <span className="lbl">Area held</span>
        </div>
        <div className="stat-box">
          <span className="ico">⚔️</span>
          <b>{loading ? '—' : s.captures}</b>
          <span className="lbl">Captures</span>
        </div>
        <div className="stat-box">
          <span className="ico">🔥</span>
          <b>{loading ? '—' : s.streak}</b>
          <span className="lbl">Day streak</span>
        </div>
        <div className="stat-box">
          <span className="ico">🏙️</span>
          <b style={{ fontSize: 16 }}>{loading ? '—' : (s.city || '—')}</b>
          <span className="lbl">Home city</span>
        </div>
      </div>

      {/* Leaderboard */}
      <Leaderboard embedded />
    </div>
  );
}
