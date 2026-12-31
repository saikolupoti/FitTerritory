import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { formatDuration } from '../activityPresentation';
import Icon from '../components/Icon.jsx';
import RouteThumb from '../components/RouteThumb.jsx';
import TerritoryPreview from '../components/TerritoryPreview.jsx';
import RecordingRecoveryNotice from '../components/RecordingRecoveryNotice.jsx';
import Leaderboard from './Leaderboard.jsx';
import '../home.css';

const pending = () => ({ status: 'loading', data: null });
const initialData = () => ({
  profile: pending(), summary: pending(), territories: pending(), activities: pending(),
});
const historyState = { tab: 'walks' };

function localDay() {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

function requireNumbers(value, fields) {
  if (!value || fields.some((field) => !Number.isFinite(value[field]) || value[field] < 0)) {
    throw new Error('The server returned incomplete information.');
  }
  return value;
}

function requireList(value) {
  if (!Array.isArray(value)) throw new Error('The server returned an unexpected list.');
  return value;
}

function distance(meters) {
  return (meters / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function area(sqm) {
  return sqm >= 1_000_000
    ? `${(sqm / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 })} km\u00b2`
    : `${Math.round(sqm).toLocaleString()} m\u00b2`;
}

function ResourceNotice({ resource, label, retry }) {
  if (resource.status === 'loading') {
    return <p className="home-loading" role="status">Loading {label.toLowerCase()}...</p>;
  }
  if (resource.status !== 'error') return null;
  return (
    <div className="home-error" role="alert">
      <Icon name="alert" size={18} />
      <div><strong>{label} could not be loaded.</strong><p>{resource.message}</p></div>
      <button type="button" className="home-text-button" onClick={retry}>Retry</button>
    </div>
  );
}

export default function Home() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [resources, setResources] = useState(initialData);
  const [refresh, setRefresh] = useState(0);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const retry = () => setRefresh((value) => value + 1);

  useEffect(() => {
    let currentDay = localDay().from;
    const refreshVisible = () => {
      if (document.visibilityState !== 'visible') return;
      currentDay = localDay().from;
      setRefresh((value) => value + 1);
    };
    const timer = window.setInterval(() => {
      if (localDay().from !== currentDay) refreshVisible();
    }, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const { from, to } = localDay();
    setResources(initialData());
    const queries = [
      ['profile', () => api.me().then((value) => requireNumbers(value, ['totalPoints', 'streakCount']))],
      ['summary', () => api.activitySummary(from, to).then((value) => requireNumbers(value, [
        'todayDistanceMeters', 'todayDurationSeconds', 'todayActivities', 'totalDistanceMeters', 'totalActivities',
      ]))],
      ['territories', () => api.myTerritories().then(requireList)],
      ['activities', () => api.myActivities(3).then(requireList)],
    ];
    // Each section settles independently; a failed map request must not hide today's activity.
    for (const [key, query] of queries) {
      Promise.resolve().then(query).then(
        (data) => {
          if (active) setResources((previous) => ({ ...previous, [key]: { status: 'ready', data } }));
        },
        (error) => {
          if (active) setResources((previous) => ({
            ...previous,
            [key]: { status: 'error', data: null, message: error instanceof Error ? error.message : 'Please try again.' },
          }));
        },
      );
    }
    return () => { active = false; };
  }, [user?.userId, refresh]);

  const { profile, summary, territories, activities } = resources;
  const today = summary.data;
  const mine = territories.data;
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const recent = activities.data?.slice(0, 3);

  return (
    <main className="home-page">
      <header className="home-greeting">
        <div>
          <p className="home-overline">A little further, every day</p>
          <h1>Hello, {user?.username || 'explorer'}.</h1>
          <p className="home-intro">Make a little time for the world outside.</p>
        </div>
        <div className="home-start-actions">
          <button type="button" className="home-primary-button" onClick={() => nav('/record', { state: { activityType: 0 } })}>
            <Icon name="walk" size={21} /> Start a walk <Icon name="arrow-right" size={18} />
          </button>
          <Link className="home-run-link" to="/record" state={{ activityType: 1 }}>
            Prefer a run? <span>Start a run <Icon name="arrow-right" size={14} /></span>
          </Link>
        </div>
      </header>

      <RecordingRecoveryNotice key={user.userId} userId={user.userId} />

      <section className="home-today home-card" aria-labelledby="home-today-title">
        <div className="home-section-heading">
          <h2 id="home-today-title">Your day so far</h2>
          <span className="home-date">{dateLabel}</span>
        </div>
        <ResourceNotice resource={summary} label="Today's progress" retry={retry} />
        {summary.status === 'ready' && (
          <>
            <dl className="home-progress">
              <div><dt><Icon name="distance" size={17} /> Distance</dt><dd>{distance(today.todayDistanceMeters)} <span>km</span></dd></div>
              <div><dt><Icon name="clock" size={17} /> Activity time</dt><dd>{formatDuration(today.todayDurationSeconds)}</dd></div>
              <div><dt><Icon name="walk" size={17} /> Activities</dt><dd>{today.todayActivities.toLocaleString()}</dd></div>
            </dl>
            {today.todayActivities === 0 && <p className="home-gentle-note">A fresh day. Your next walk is a good place to start.</p>}
          </>
        )}
      </section>

      <div className="home-main-grid">
        <section className="home-territory home-card" aria-labelledby="home-territory-title">
          <div className="home-section-heading home-card-heading">
            <div><p className="home-overline">Your corner of the world</p><h2 id="home-territory-title">Ground you've made yours</h2></div>
            <span className="home-heading-icon" aria-hidden="true"><Icon name="map" size={23} /></span>
          </div>
          <ResourceNotice resource={territories} label="Your territories" retry={retry} />
          {territories.status === 'ready' && (
            <>
              <TerritoryPreview territories={mine} userId={user?.userId} />
              <div className="home-territory-footer">
                <div><strong>{mine.length.toLocaleString()} {mine.length === 1 ? 'base' : 'bases'}</strong>
                  <span>{area(mine.reduce((sum, territory) => sum + (territory.areaSqM || 0), 0))} owned</span></div>
                <Link className="home-outline-link" to="/map">View map <Icon name="arrow-right" size={16} /></Link>
              </div>
            </>
          )}
        </section>

        <section className="home-recent home-card" aria-labelledby="home-recent-title">
          <div className="home-section-heading home-card-heading">
            <div><p className="home-overline">One step after another</p><h2 id="home-recent-title">Recent activity</h2></div>
          </div>
          <ResourceNotice resource={activities} label="Recent activities" retry={retry} />
          {activities.status === 'ready' && (
            recent.length ? (
              <ol className="home-activity-list">
                {recent.map((activity) => {
                  const timestamp = activity.endTime || activity.startTime;
                  const date = new Date(timestamp);
                  const dateValid = timestamp && !Number.isNaN(date.getTime());
                  return (
                    <li key={activity.id}>
                      <Link className="home-activity" to="/bases" state={historyState}>
                        <span className="home-route-thumbnail"><RouteThumb coords={activity.route} breaks={activity.routeBreaks} size={64} height={64} stroke={2.5} /></span>
                        <span className="home-activity-copy">
                          <strong>{activity.activityType === 1 ? 'Run' : 'Walk'}</strong>
                          <span>{distance(activity.distanceMeters)} km <span aria-hidden="true">&middot;</span> {formatDuration(activity.durationSeconds)}</span>
                          {dateValid && <time dateTime={date.toISOString()}>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>}
                        </span>
                        <Icon name="chevron-right" size={17} />
                      </Link>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="home-empty-activity">
                <Icon name="route" size={28} />
                <h3>Your story starts with a walk</h3>
                <p>Your recorded routes will appear here. No perfect pace needed.</p>
              </div>
            )
          )}
          <Link className="home-history-link" to="/bases" state={historyState}>All activities <Icon name="arrow-right" size={16} /></Link>
        </section>
      </div>

      <section className="home-lifetime" aria-labelledby="home-lifetime-title">
        <div className="home-lifetime-heading"><Icon name="activity" size={20} /><h2 id="home-lifetime-title">The bigger picture</h2></div>
        <ResourceNotice resource={profile} label="Points and streak" retry={retry} />
        <div className="home-lifetime-values">
          {summary.status === 'ready' && <>
            <p><strong>{distance(today.totalDistanceMeters)} km</strong><span>all-time distance</span></p>
            <p><strong>{today.totalActivities.toLocaleString()}</strong><span>total activities</span></p>
          </>}
          {profile.status === 'ready' && <>
            <p><strong>{profile.data.totalPoints.toLocaleString()}</strong><span>total points</span></p>
            <p><strong>{profile.data.streakCount.toLocaleString()} {profile.data.streakCount === 1 ? 'day' : 'days'}</strong><span>current streak</span></p>
          </>}
        </div>
      </section>

      <details className="home-leaderboard home-card" onToggle={(event) => setLeaderboardOpen(event.currentTarget.open)}>
        <summary>
          <span className="home-heading-icon"><Icon name="trophy" size={21} /></span>
          <span><strong>A little friendly competition</strong><span>Explore the community leaderboard</span></span>
          <Icon name="chevron-right" size={19} />
        </summary>
        {leaderboardOpen && <div className="home-leaderboard-content"><Leaderboard embedded /></div>}
      </details>
    </main>
  );
}
