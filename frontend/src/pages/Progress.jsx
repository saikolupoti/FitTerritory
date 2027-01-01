import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { formatDuration } from '../activityPresentation';
import { BADGES, earned, weekCompare } from '../progress';
import Icon from '../components/Icon.jsx';
import { LevelBar, StreakLine } from '../components/ProgressCard.jsx';
import ShareCard from '../components/ShareCard.jsx';
import { SkeletonBlock } from '../components/Skeleton.jsx';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const km = (meters) => (meters / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 });

export default function Progress() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [reload, setReload] = useState(0);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    let active = true;
    setErr('');
    api.progress().then((value) => {
      if (!value?.level || !Array.isArray(value.badges)) throw new Error('The server returned incomplete information.');
      if (active) setData(value);
    }).catch((error) => { if (active) setErr(error.message || 'Unable to load your progress.'); });
    return () => { active = false; };
  }, [reload]);

  const isLast = params.get('week') === 'last';
  const show = (last) => setParams(last ? { week: 'last' } : {}, { replace: true });

  return (
    <div className="wrap stack progress-page">
      <h1 className="title">Your progress</h1>
      {err && <div className="stack"><div className="error" role="alert">{err}</div>
        <button className="secondary" onClick={() => setReload((value) => value + 1)}><Icon name="refresh" /> Try again</button></div>}
      {!data && !err && <><SkeletonBlock height={170} label="Loading your progress..." /><SkeletonBlock height={320} label="Loading your week..." /></>}
      {data && <Loaded data={data} isLast={isLast} show={show} onShare={() => setSharing(true)} />}
      {sharing && data && <ShareCard week={isLast ? data.lastWeek : data.thisWeek} onClose={() => setSharing(false)}
        title={isLast ? 'My last week' : 'My week so far'} />}
    </div>
  );
}

function Loaded({ data, isLast, show, onShare }) {
  const { level, streak, bests } = data;
  const week = isLast ? data.lastWeek : data.thisWeek;
  const most = Math.max(...week.days, 1);
  const compare = isLast ? null : weekCompare(data.thisWeek.distanceMeters, data.lastWeekByNowMeters);
  const count = data.badges.filter(earned).length;
  return <>
    <section className="progress-card" aria-label="Streak and level">
      <div className="level-link">
        <span className="level-number" aria-hidden="true">{level.number}</span>
        <span className="grow"><strong>Level {level.number}</strong><LevelBar level={level} />
          <span>{level.points.toLocaleString()} points. {(level.next - level.points).toLocaleString()} more to level {level.number + 1}.</span></span>
      </div>
      <StreakLine streak={streak} />
    </section>

    <section className="week-card" aria-labelledby="week-title">
      <div className="week-head">
        <h2 id="week-title" className="section-heading">Your week</h2>
        <div className="tabs" role="group" aria-label="Choose a week">
          <button className={isLast ? '' : 'active'} aria-pressed={!isLast} onClick={() => show(false)}>This week</button>
          <button className={isLast ? 'active' : ''} aria-pressed={isLast} onClick={() => show(true)}>Last week</button>
        </div>
      </div>
      <p className="week-total"><strong>{km(week.distanceMeters)}</strong> km</p>
      {compare && <p className="muted">{compare}</p>}
      <ol className="week-bars">
        {week.days.map((meters, i) => <li key={DAYS[i]} aria-label={`${DAYS[i]}: ${km(meters)} km`}>
          <span>{meters > 0 ? km(meters) : ''}</span>
          <i className={meters > 0 ? 'on' : ''} style={{ height: `${meters > 0 ? Math.max(8, meters / most * 100) : 3}px` }} />
          <small>{DAYS[i]}</small></li>)}
      </ol>
      {week.activities > 0
        ? <div className="week-foot"><span>{week.activities} {week.activities === 1 ? 'activity' : 'activities'} in {formatDuration(week.durationSeconds)}</span>
          <button onClick={onShare}><Icon name="share" size={18} /> Share my week</button></div>
        : <p className="muted">{isLast ? 'No walks last week.' : 'No walks yet this week.'}</p>}
    </section>

    <section aria-labelledby="bests-title">
      <h2 id="bests-title" className="section-heading">Personal bests</h2>
      {data.totalActivities === 0 ? <p className="muted">Your records appear after your first walk.</p> : <dl className="bests">
        <div><dt>Longest distance</dt><dd>{(bests.longestMeters / 1000).toFixed(2)} <small>km</small></dd></div>
        <div><dt>Longest time</dt><dd>{formatDuration(bests.longestSeconds)}</dd></div>
        <div><dt>Fastest pace</dt><dd>{bests.fastestSecondsPerKm ? <>{formatDuration(bests.fastestSecondsPerKm)} <small>/km</small></> : <small>After 1 km</small>}</dd></div>
        <div><dt>Best streak</dt><dd>{streak.best} <small>{streak.best === 1 ? 'day' : 'days'}</small></dd></div>
      </dl>}
    </section>

    <section aria-labelledby="badges-title">
      <h2 id="badges-title" className="section-heading">Badges <small>{count} of {data.badges.length}</small></h2>
      <ul className="badges">
        {data.badges.filter((badge) => BADGES[badge.key]).map((badge) => {
          const { title, hint, icon, unit } = BADGES[badge.key];
          const done = earned(badge);
          const value = unit ? Math.floor(badge.value * 10) / 10 : badge.value;
          return <li key={badge.key} className={done ? 'done' : ''}>
            <span className="badge-icon"><Icon name={icon} size={26} /></span>
            <strong>{title}</strong>
            <span>{hint}</span>
            {done ? <span className="badge-state"><Icon name="check" size={14} /> Earned</span>
              : <span className="badge-state">{value.toLocaleString()} of {badge.target}{unit ? ` ${unit}` : ''}</span>}
          </li>;
        })}
      </ul>
    </section>
  </>;
}
