import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { daysLeft, ordinal } from '../progress';
import Icon from './Icon';
import { SkeletonRows } from './Skeleton';

// This week's points in a group of up to 30, so everybody has a chance.
export default function WeeklyGroup() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setErr(''); setData(null);
    api.weeklyGroup().then((value) => {
      if (!Array.isArray(value?.entries)) throw new Error('The server returned incomplete information.');
      if (active) setData(value);
    }).catch((error) => { if (active) setErr(error.message || 'Unable to load your group.'); });
    return () => { active = false; };
  }, [reload]);

  if (err) return <div className="stack"><div className="error" role="alert">{err}</div>
    <button className="secondary" onClick={() => setReload((value) => value + 1)}><Icon name="refresh" /> Try again</button></div>;
  if (!data) return <SkeletonRows count={5} label="Loading your group..." />;

  const { entries, lastWeek } = data;
  const me = entries.find((entry) => entry.userId === user?.userId);
  const ahead = me && entries.filter((entry) => entry.points > me.points).at(-1);
  return <>
    {me ? <div className="group-head">
      <strong>{entries.length === 1 ? "You're the first one here" : `You're ${ordinal(me.rank)} of ${entries.length}`}</strong>
      <span>{daysLeft()}{ahead ? `. ${(ahead.points - me.points + 1).toLocaleString()} points to pass ${ahead.username}.` : entries.length === 1 ? '. Others join with their first walk of the week.' : '. Stay ahead!'}</span>
    </div> : <div className="empty-activity"><Icon name="trophy" size={40} />
      <h2>Join this week's group</h2>
      <p>Your first walk of the week puts you in a group of up to 30 players. Everyone starts from zero on Monday.</p>
      <button onClick={() => nav('/record', { state: { activityType: 0 } })}><Icon name="walk" /> Start a walk</button>
    </div>}
    {lastWeek && <p className="notice">Last week you came {ordinal(lastWeek.rank)} of {lastWeek.players} with {lastWeek.points.toLocaleString()} points.</p>}
    {me && <ol className="rows">
      {entries.map((entry) => <li key={entry.userId}>
        <Link to={`/map?player=${entry.userId}`} className={`row-button ${entry === me ? 'me' : ''}`}
          title={entry === me ? 'Show your bases on the map' : `Show ${entry.username}'s bases on the map`}>
          <span className="place">{entry.rank}</span>
          <span className="grow"><strong>{entry === me ? `${entry.username} (you)` : entry.username}</strong>
            {entry.city && <span>{entry.city}</span>}</span>
          <b>{entry.points.toLocaleString()}</b>
          <Icon name="chevron-right" size={18} />
        </Link></li>)}
    </ol>}
  </>;
}
