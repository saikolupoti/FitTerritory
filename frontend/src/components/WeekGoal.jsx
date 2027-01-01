import { useEffect, useState } from 'react';
import { api } from '../api';
import { GOAL_MAX, GOAL_MIN, readGoal, weekDays } from '../week';
import Modal from './Modal';
import { SkeletonBlock } from './Skeleton';
import Wheel from './Wheel';

const km = (value) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });

// The server adds up one day at a time. Earlier days are asked for again only after a new
// activity, because these requests share a limit with saving a walk.
let earlier = { key: '', meters: 0 };
async function weekMeters(userId) {
  const days = weekDays().map(([from, to]) => [from.toISOString(), to.toISOString()]);
  const today = await api.activitySummary(...days.pop());
  const key = `${userId} ${new Date().toDateString()} ${today.totalActivities}`;
  if (earlier.key !== key) {
    const past = await Promise.all(days.map((day) => api.activitySummary(...day)));
    earlier = { key, meters: past.reduce((sum, day) => sum + day.todayDistanceMeters, 0) };
  }
  const sum = earlier.meters + today.todayDistanceMeters;
  if (!Number.isFinite(sum)) { earlier = { key: '', meters: 0 }; throw new Error('The server returned incomplete information.'); }
  return sum;
}

// Distance since Monday against a goal kept on this device.
export default function WeekGoal({ userId, refresh }) {
  const [meters, setMeters] = useState(null);
  const [failed, setFailed] = useState(false);
  const [goal, setGoal] = useState(() => readGoal(userId));
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState(goal);

  useEffect(() => {
    let active = true;
    weekMeters(userId).then((sum) => { if (active) { setMeters(sum); setFailed(false); } },
      () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId, refresh]);

  function choose(value) {
    setGoal(value);
    setChoosing(false);
    try { localStorage.setItem(`ft-goal-${userId}`, String(value)); }
    catch (error) { console.warn('The weekly goal was not saved on this device.', error.name); }
  }

  if (failed && meters === null) return null; // Home already says when progress cannot be loaded
  if (meters === null) return <SkeletonBlock height={104} label="Loading your week..." />;
  const done = meters / 1000;
  const part = Math.min(1, done / goal);
  const round = 2 * Math.PI * 30;

  return (
    <section className="week-goal" aria-label="This week">
      <svg viewBox="0 0 72 72" width="72" height="72" aria-hidden="true" className={part === 1 ? 'reached' : ''}>
        <circle cx="36" cy="36" r="30" />
        {part > 0 && <circle className="part" cx="36" cy="36" r="30" strokeDasharray={`${part * round} ${round}`} />}
        <text x="36" y="37" textAnchor="middle" dominantBaseline="middle">{Math.floor(part * 100)}%</text>
      </svg>
      <div className="grow">
        <strong>{km(done)} of {goal} km</strong>
        <span>{part === 1 ? 'Weekly goal reached. Well done!' : `${km(Math.max(0.1, goal - done))} km to go this week`}</span>
      </div>
      <button className="ghost" onClick={() => { setPicked(goal); setChoosing(true); }} aria-label="Change weekly goal">Change</button>
      {choosing && <Modal title="Weekly goal" onClose={() => setChoosing(false)}>
        <p className="muted">How far do you want to go each week?</p>
        <Wheel min={GOAL_MIN} max={GOAL_MAX} value={picked} unit="km" label="Kilometres a week" onChange={setPicked} />
        <button onClick={() => choose(picked)}>Set {picked} km a week</button>
      </Modal>}
    </section>
  );
}
