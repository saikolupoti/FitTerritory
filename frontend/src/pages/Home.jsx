import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { formatDuration } from '../activityPresentation';
import Icon from '../components/Icon.jsx';
import RouteThumb from '../components/RouteThumb.jsx';
import TerritoryPreview from '../components/TerritoryPreview.jsx';
import Guide, { guideKey } from '../components/Guide.jsx';
import { SkeletonBlock, SkeletonRows } from '../components/Skeleton.jsx';
import ProgressCard from '../components/ProgressCard.jsx';
import WeekGoal from '../components/WeekGoal.jsx';
import RecordingRecoveryNotice from '../components/RecordingRecoveryNotice.jsx';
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

function ResourceNotice({ resource, label, retry, waiting }) {
  if (resource.status === 'loading') return waiting;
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
  const [guide, setGuide] = useState(false);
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
    // Coming back to the app refreshes quietly: what is on screen stays until the new data is here.
    setResources((previous) => Object.fromEntries(Object.entries(previous)
      .map(([key, value]) => [key, value.status === 'error' ? pending() : value])));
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
  const isNew = today?.totalActivities === 0;
  useEffect(() => {
    if (!isNew) return;
    try { if (!localStorage.getItem(guideKey(user.userId))) setGuide(true); }
    catch (error) { console.warn('Storage is unavailable, so the guide is not shown.', error.name); }
  }, [isNew, user.userId]);
  function closeGuide() {
    setGuide(false);
    try { localStorage.setItem(guideKey(user.userId), 'seen'); }
    catch (error) { console.warn('The guide may be shown again.', error.name); }
  }
  const mine = territories.data;
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const recent = activities.data?.slice(0, 3);
  const start = (activityType) => nav('/record', { state: { activityType } });

  return (
    <main className="home-page">
      <section className="home-hero" aria-label="Today">
        <div className="home-hero-top"><h1>Hello, {user?.username || 'explorer'}</h1><time>{dateLabel}</time></div>
        <div className={summary.status === 'ready' ? undefined : 'home-hero-loading'}>
          {summary.status === 'loading' && <SkeletonBlock height={90} label="Loading today's progress..." />}
          {summary.status === 'error' && <p>Today's progress is unavailable.</p>}
          {summary.status === 'ready' && <>
            <strong className="home-distance">{distance(today.todayDistanceMeters)}<small>km today</small></strong>
            <p className="home-hero-detail">{today.todayActivities === 0 ? 'No walks yet today.'
              : `${formatDuration(today.todayDurationSeconds)} over ${today.todayActivities} ${today.todayActivities === 1 ? 'activity' : 'activities'}`}</p>
          </>}
        </div>
        <div className="home-start">
          <button type="button" className="walk" onClick={() => start(0)}><Icon name="walk" size={24} /> Start a walk</button>
          <button type="button" className="run" onClick={() => start(1)} aria-label="Start a run"><Icon name="run" size={24} /> Run</button>
        </div>
      </section>

      <RecordingRecoveryNotice key={user.userId} userId={user.userId} />
      <ResourceNotice resource={summary.status === 'error' ? summary : profile} label="Your progress" retry={retry} waiting={<SkeletonBlock height={90} label="Loading your progress..." />} />

      {profile.status === 'ready' && <section className="home-stats" aria-label="Your progress">
        <div><strong>{profile.data.streakCount.toLocaleString()}</strong><span>day streak</span></div>
        <div><strong>{profile.data.totalPoints.toLocaleString()}</strong><span>points</span></div>
        <Link to="/bases"><strong>{mine ? mine.length.toLocaleString() : '\u2013'}</strong><span>{mine?.length === 1 ? 'base' : 'bases'}</span></Link>
      </section>}

      {profile.data?.streak && profile.data.level && <ProgressCard profile={profile.data} />}

      <WeekGoal key={user.userId} userId={user.userId} refresh={refresh} />

      <div className="home-main-grid">
        <section className="home-section" aria-labelledby="home-territory-title">
          <div className="home-section-heading"><h2 id="home-territory-title">Your territory</h2><Link to="/map">Open map</Link></div>
          <ResourceNotice resource={territories} label="Your territory" retry={retry} waiting={<SkeletonBlock height="clamp(260px, 38dvh, 380px)" label="Loading your territory..." />} />
          {territories.status === 'ready' && <div className="home-map">
            <TerritoryPreview territories={mine} userId={user?.userId} />
            {mine.length > 0 && <div className="home-map-label">
              <strong>{area(mine.reduce((sum, territory) => sum + (territory.areaSqM || 0), 0))}</strong><span>held by you</span>
            </div>}
          </div>}
        </section>

        <section className="home-section" aria-labelledby="home-recent-title">
          <div className="home-section-heading"><h2 id="home-recent-title">Latest activities</h2>
            {recent?.length > 0 && <Link to="/bases" state={historyState}>See all</Link>}</div>
          <ResourceNotice resource={activities} label="Latest activities" retry={retry} waiting={<SkeletonRows label="Loading latest activities..." />} />
          {activities.status === 'ready' && (recent.length ? (
            <ol className="home-activity-list">
              {recent.map((activity) => {
                const date = new Date(activity.endTime || activity.startTime);
                return (
                  <li key={activity.id}>
                    <Link className="home-activity" to="/bases" state={historyState}>
                      <span className="home-route-thumbnail"><RouteThumb coords={activity.route} breaks={activity.routeBreaks} size={60} height={60} stroke={2.5} /></span>
                      <span className="home-activity-copy">
                        <strong>{distance(activity.distanceMeters)} km</strong>
                        <span>{activity.activityType === 1 ? 'Run' : 'Walk'} &middot; {formatDuration(activity.durationSeconds)}
                          {!Number.isNaN(date.getTime()) && <> &middot; <time dateTime={date.toISOString()}>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time></>}</span>
                      </span>
                      <Icon name="chevron-right" size={18} />
                    </Link>
                  </li>
                );
              })}
            </ol>
          ) : <div className="home-empty-activity"><h3>No activities yet</h3><p>Your routes will appear here after your first walk.</p></div>)}
          {summary.status === 'ready' && today.totalActivities > 0 && <p className="home-total">
            All time: {distance(today.totalDistanceMeters)} km over {today.totalActivities.toLocaleString()} {today.totalActivities === 1 ? 'activity' : 'activities'}</p>}
        </section>
      </div>
      {guide && <Guide onClose={closeGuide} onStart={() => { closeGuide(); start(0); }} />}
    </main>
  );
}
