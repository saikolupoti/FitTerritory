import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { UNCOUNTED, formatDuration } from '../activityPresentation';
import Icon from '../components/Icon.jsx';
import RouteThumb from '../components/RouteThumb.jsx';
import 'maplibre-gl/dist/maplibre-gl.css'; // here, so it stays before the theme styles
import LoadGuard from '../components/LoadGuard.jsx';
import useHere from '../components/useHere.js';
import { isFriend, useFriends } from '../friends';
import { findTargets, landSize, metresText } from '../land';
import { HomeMap } from '../mapPages';
import { daysLeft, ordinal } from '../progress';
import Guide, { guideKey } from '../components/Guide.jsx';
import { SkeletonBlock, SkeletonRows } from '../components/Skeleton.jsx';
import ProgressCard from '../components/ProgressCard.jsx';
import WeekGoal from '../components/WeekGoal.jsx';
import RecordingRecoveryNotice from '../components/RecordingRecoveryNotice.jsx';
import '../home.css';

const pending = () => ({ status: 'loading', data: null });
const initialData = () => ({
  profile: pending(), summary: pending(), territories: pending(), activities: pending(), group: pending(),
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

const landMap = <div className="map-fill" />;
const face = (name) => (name || '?')[0].toUpperCase();

// The one thing to do next: a rival's land to take, or new land to claim.
function TargetCard({ target, known, isNew, more, onMore, where, onStart }) {
  const friend = target && isFriend(target.base.ownerUserId);
  const owner = target?.base.ownerUsername || 'a rival';
  const [title, detail] = !known ? ['Finding your next target...', 'Looking at the land around you.']
    : target ? [`Take ${owner}'s land`, `${target.within ? "You're standing on it." : target.fromBase ? `${metresText(target.away)} from your base.` : `${metresText(target.away)} away.`} ${landSize(target.base.areaSqM)} to win.`]
      : isNew ? ['Claim your first land', "Walk any loop near you. What's inside becomes yours."]
        : ['Grow your land', 'No rival land to take nearby. Walk a new loop beside yours.'];
  return (
    <section className="target-card" aria-label="Today's target">
      <div className="target-top" aria-live="polite">
        <span className={`face ${friend ? 'friend' : target ? '' : 'mine'}`} aria-hidden="true">{target ? face(target.base.ownerUsername) : <Icon name="loop" size={26} />}</span>
        <div><small>Today's target</small><h2>{title}</h2><p>{detail}</p></div>
        {more && <button type="button" className="ghost icon-button" onClick={onMore} aria-label="Show another target"><Icon name="refresh" /></button>}
      </div>
      {where.canAsk && <button type="button" className="home-text-button target-ask" onClick={where.ask}><Icon name="location" size={18} /> Use my location to find land near me</button>}
      {where.problem && <p className="target-problem" role="status">{where.problem}</p>}
      <div className="target-go">
        <button type="button" onClick={onStart}><Icon name="play" size={22} /> Start</button>
      </div>
    </section>
  );
}

// The nearest person in this week's group: the one to pass, or the one behind.
function RivalRow({ entries, me }) {
  const ahead = entries.filter((entry) => entry.points > me.points).at(-1);
  const behind = ahead ? null : entries.find((entry) => entry !== me);
  const other = ahead || behind;
  if (!other) return null;
  const gap = Math.abs(other.points - me.points), points = `${gap.toLocaleString()} ${gap === 1 ? 'point' : 'points'}`;
  return (
    <Link to="/leaderboard" state={{ weekly: true }} className="rival-row">
      <span className="face" aria-hidden="true">{face(other.username)}</span>
      <span className="grow"><strong>{gap === 0 ? `${other.username} is level with you` : `${other.username} is ${points} ${ahead ? 'ahead' : 'behind'}`}</strong>
        <span>{ahead ? gap <= 300 ? 'One good walk could put you in front' : `${daysLeft()} to catch up` : 'Keep walking to stay in front'}</span></span>
      <Icon name="chevron-right" size={18} />
    </Link>
  );
}

// Land of someone who has not walked for a long time becomes free; one walk keeps it.
function FadingNote({ freeOn }) {
  const left = Math.ceil((new Date(freeOn) - Date.now()) / 86_400_000);
  return (
    <Link className="home-note" to="/record">
      <span className="note-icon" aria-hidden="true"><Icon name="clock" size={24} /></span>
      <span className="grow"><strong>Your land is fading</strong>
        <span>{left > 1 ? `Take a walk within ${left} days to keep it.` : 'Take a walk today to keep it.'}</span></span>
      <Icon name="chevron-right" size={18} />
    </Link>
  );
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
  useFriends(); // shown again when they arrive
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
      ['group', () => api.weeklyGroup().then((value) => requireList(value?.entries))],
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
  const recent = activities.data?.slice(0, 3);
  const start = () => nav('/record');
  const entries = resources.group.data;
  const me = entries?.find((entry) => entry.userId === user?.userId);

  // Land around the person, or around their newest base while their location is unknown.
  const where = useHere();
  const { here, settled } = where;
  const landKnown = territories.status !== 'loading';
  const centre = here || (settled && mine?.[0] ? { lat: mine[0].centerLat, lng: mine[0].centerLng } : null);
  const area = centre && landKnown ? `${centre.lat.toFixed(2)},${centre.lng.toFixed(2)}` : ''; // about 1 km
  const [near, setNear] = useState(null);
  useEffect(() => {
    if (!area) return;
    let active = true;
    api.nearbyTerritories(centre.lat, centre.lng, 5000).then(requireList).then(
      (list) => { if (active) setNear(list); },
      (error) => { console.warn('Land nearby could not be loaded.', error.message); if (active) setNear((before) => before || []); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, refresh]);

  const own = useMemo(() => mine || [], [mine]);
  const bases = useMemo(() => [...new Map([...own, ...(near || [])].map((base) => [base.id, base])).values()], [own, near]);
  const placeLng = centre?.lng, placeLat = centre?.lat, fromBase = !here;
  const targets = useMemo(() => (placeLat === undefined ? [] : findTargets(near || [], user?.userId, [placeLng, placeLat])
    .map((target) => ({ ...target, fromBase, within: target.within && !fromBase }))), [near, user?.userId, placeLng, placeLat, fromBase]);
  const [turn, setTurn] = useState(0);
  const target = targets.length ? targets[turn % targets.length] : null;
  const known = landKnown && settled && (near !== null || !centre);
  const noLand = territories.status === 'ready' && own.length === 0;

  return (
    <main className="home2">
      <h1 className="sr-only">Home</h1>
      <section className={`home2-map ${!target ? 'open' : isFriend(target.base.ownerUserId) ? 'friend' : 'rival'}`} aria-label="Land near you">
        <LoadGuard className="home-map-problem"><HomeMap bases={bases} mine={own} userId={user?.userId} here={here} target={target} example={known && noLand && !target} waiting={landMap} /></LoadGuard>
        {own.length > 0 && <Link to="/bases" className="map-chip"><strong>{landSize(own.reduce((sum, base) => sum + (base.areaSqM || 0), 0))}</strong>
          <span>is yours, {own.length.toLocaleString()} {own.length === 1 ? 'base' : 'bases'}</span></Link>}
      </section>
      <div className="home2-body">
      <TargetCard target={target} known={known} isNew={noLand} more={targets.length > 1} onMore={() => setTurn((value) => value + 1)} where={where} onStart={start} />
      <RecordingRecoveryNotice key={user.userId} userId={user.userId} />
      {profile.data?.landFreeOn && own.length > 0 && <FadingNote freeOn={profile.data.landFreeOn} />}
      <ResourceNotice resource={summary.status === 'error' ? summary : profile} label="Your progress" retry={retry} waiting={<SkeletonBlock height={90} label="Loading your progress..." />} />

      {summary.status === 'ready' && profile.status === 'ready' && <section className="home-stats" aria-label="Your numbers">
        <div><strong>{distance(today.todayDistanceMeters)}</strong><span>km today</span></div>
        <div><strong>{profile.data.totalPoints.toLocaleString()}</strong><span>points</span></div>
        <Link to="/leaderboard" state={{ weekly: true }}><strong>{me ? ordinal(me.rank) : '\u2013'}</strong><span>this week</span></Link>
      </section>}

      {profile.data?.streak && profile.data.level && <ProgressCard profile={profile.data} today={today?.todayDistanceMeters} />}

      <WeekGoal key={user.userId} userId={user.userId} refresh={refresh} />

      {me && <RivalRow entries={entries} me={me} />}
      {territories.status === 'error' && <ResourceNotice resource={territories} label="Your land" retry={retry} />}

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
                        <span>{formatDuration(activity.durationSeconds)}
                          {!Number.isNaN(date.getTime()) && <> &middot; <time dateTime={date.toISOString()}>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time></>}</span>
                        {activity.rejectCode && <span className="uncounted">{UNCOUNTED[activity.rejectCode] || 'Not counted'}</span>}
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
