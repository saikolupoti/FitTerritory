import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { timeAgo } from '../activityPresentation';
import { loadFriends } from '../friends';
import { inviteLink } from '../invite';
import { isUnnamed } from '../names';
import { daysLeft } from '../progress';
import Icon from './Icon';
import LandArt from './LandArt';
import Modal from './Modal';
import { SkeletonRows } from './Skeleton';

const face = (name) => (name || '?')[0].toUpperCase();
const plural = (count, one, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

function InviteSheet({ username, onClose }) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const load = (renew) => {
    setError(''); setNote('');
    return api.invite(renew).then((result) => { setCode(result.code); if (renew) setNote('New link made. The old one no longer works.'); })
      .catch((problem) => setError(problem.message));
  };
  useEffect(() => { load(false); }, []);
  const link = code && inviteLink(code);

  async function copy() {
    try { await navigator.clipboard.writeText(link); setNote('Link copied.'); }
    catch { setNote('Press and hold the link to copy it.'); }
  }
  async function share() {
    if (!navigator.share) { copy(); return; }
    try { await navigator.share({ title: 'FitTerritory', text: `${username} challenges you! Walk a loop and win the land inside it.`, url: link }); }
    catch (problem) { if (problem.name !== 'AbortError') copy(); }
  }
  return (
    <Modal title="Invite a friend" onClose={onClose} className="invite-sheet">
      <div className="challenge"><LandArt /><h3>{username} challenges you!</h3><p>Walk a loop. Win the land inside it.</p></div>
      {error && <div className="notice error" role="alert">{error} <button className="ghost" onClick={() => load(false)}>Retry</button></div>}
      <div className="invite-link"><Icon name="link" /><span>{link ? link.replace(/^https?:\/\//, '') : 'Making your link...'}</span>
        <button type="button" className="ghost" onClick={copy} disabled={!link}>Copy</button></div>
      <button type="button" onClick={share} disabled={!link}><Icon name="share" /> Share with a friend</button>
      <p className="sheet-note" role="status">{note || 'You become friends as soon as they join. Your location is never in the link.'}</p>
      <button type="button" className="text-button" onClick={() => load(true)} disabled={!link}>Make a new link and stop the old one</button>
    </Modal>
  );
}

function FriendSheet({ friend, onClose, onChanged }) {
  const nav = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function end(block) {
    setBusy(true); setError('');
    try { await (block ? api.blockPlayer(friend.userId) : api.removeFriend(friend.userId)); onChanged(); onClose(); }
    catch (problem) { setError(problem.message); setBusy(false); }
  }
  return (
    <Modal title={friend.username} onClose={onClose} className="friend-sheet">
      <div className="friend-head"><span className="face friend" aria-hidden="true">{face(friend.username)}</span>
        <p>{[friend.city, `Level ${friend.level}`, plural(friend.bases, 'base')].filter(Boolean).join(' \u00b7 ')}
          <span>Friends since {new Date(friend.since).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span></p></div>
      <div className="versus"><div><b className="mine">{friend.takenFrom.toLocaleString()}</b><span>You took from {friend.username}</span></div>
        <i>vs</i><div><b>{friend.lostTo.toLocaleString()}</b><span>{friend.username} took from you</span></div></div>
      {friend.lastLostAt && <p className="last-lost"><span>{friend.username} took {friend.lastLostName && !isUnnamed(friend.lastLostName) ? friend.lastLostName : 'your land'} {timeAgo(friend.lastLostAt).toLowerCase()}</span>
        {friend.lastLostBaseId && <button type="button" className="text-button" onClick={() => nav(`/map?base=${friend.lastLostBaseId}`)}>See it</button>}</p>}
      {error && <div className="notice error" role="alert">{error}</div>}
      {asking ? <div className="ask-end" role="group" aria-label={`Stop being friends with ${friend.username}`}>
        <p>Remove ends the friendship. Block also stops new requests from {friend.username}. They still play on the same map.</p>
        <div className="dialog-actions"><button className="secondary" disabled={busy} onClick={() => end(false)}>Remove</button>
          <button className="secondary danger" disabled={busy} onClick={() => end(true)}>Block</button></div>
        <button type="button" className="text-button" onClick={() => setAsking(false)}>Keep as friend</button>
      </div> : <>
        <div className="dialog-actions">
          <button className="secondary" onClick={() => nav(`/map?player=${friend.userId}`)}><Icon name="map" /> Show land</button>
          <button onClick={() => nav('/record', { state: { activityType: 0 } })}><Icon name="walk" /> {friend.lastLostAt ? 'Win it back' : 'Start a walk'}</button></div>
        <button type="button" className="text-button" onClick={() => setAsking(true)}>Remove or block</button></>}
    </Modal>
  );
}

// Friends, ranked by this week's points.
export default function Friends() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [reload, setReload] = useState(0);
  const [inviting, setInviting] = useState(false);
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const shown = useRef(false);

  useEffect(() => {
    let active = true;
    setErr('');
    api.friends().then((value) => {
      if (!Array.isArray(value?.friends)) throw new Error('The server returned incomplete information.');
      if (active) { shown.current = true; setData(value); }
    }).catch((error) => { if (active) setErr(error.message || 'Unable to load your friends.'); });
    return () => { active = false; };
  }, [reload]);

  const changed = () => { setReload((value) => value + 1); loadFriends(user.userId); };
  async function act(id, work, said) {
    setBusy(id); setErr(''); setNote('');
    try { await work(); setNote(said); changed(); }
    catch (error) { setErr(error.message); }
    finally { setBusy(''); }
  }

  const me = data && { userId: user.userId, username: user.username, bases: data.myBases, weekPoints: data.myWeekPoints, me: true };
  const board = data ? [...data.friends, me].sort((a, b) => b.weekPoints - a.weekPoints || (a.me ? -1 : b.me ? 1 : 0)) : [];
  const rank = (entry) => 1 + board.filter((other) => other.weekPoints > entry.weekPoints).length;

  return <>
    <section className="invite-card"><div><h2>Play with your friends</h2><p>Invite someone nearby and fight for the same streets.</p></div>
      <button type="button" onClick={() => setInviting(true)}><Icon name="plus" size={22} /> Invite a friend</button></section>
    {err && <div className="notice error" role="alert">{err} <button className="ghost" onClick={() => setReload((value) => value + 1)}>Retry</button></div>}
    {note && <p className="notice" role="status">{note}</p>}
    {!data && !err && <SkeletonRows count={4} label="Loading your friends..." />}
    {data && <>
      {data.incoming.length > 0 && <section className="friend-card" aria-label="Friend requests">
        {data.incoming.map((person) => <div className="friend-row" key={person.userId}>
          <span className="face friend" aria-hidden="true">{face(person.username)}</span>
          <div className="grow"><strong>{person.username} wants to be friends</strong>{person.city && <span>Plays in {person.city}</span>}</div>
          <button type="button" disabled={busy === person.userId} onClick={() => act(person.userId, () => api.addFriend(person.userId), `You and ${person.username} are friends!`)}>Accept</button>
          <button type="button" className="ghost icon-button" disabled={busy === person.userId} aria-label={`Decline ${person.username}`}
            onClick={() => act(person.userId, () => api.removeFriend(person.userId), 'Request declined. They are not told.')}><Icon name="close" /></button>
        </div>)}
      </section>}
      {data.friends.length > 0 ? <section className="friend-card" aria-label="Friends this week">
        <div className="friend-heading"><h2>This week</h2><span>{daysLeft()}</span></div>
        <ol>{board.map((entry) => {
          const inside = <><span className="place">{rank(entry)}</span><span className={`face ${entry.me ? 'mine' : 'friend'}`} aria-hidden="true">{face(entry.username)}</span>
            <span className="grow"><strong>{entry.me ? `${entry.username} (you)` : entry.username}</strong><span>{plural(entry.bases, 'base')}</span></span>
            <b>{entry.weekPoints.toLocaleString()}</b></>;
          return <li key={entry.userId}>{entry.me ? <div className="friend-row">{inside}</div>
            : <button type="button" className="friend-row" onClick={() => setOpen(entry)}>{inside}</button>}</li>;
        })}</ol></section>
        : <p className="list-note">No friends yet. Send your link, or open a player's map from the leaderboard and tap Add friend.</p>}
      {data.sent.length > 0 && <p className="list-note">Waiting for an answer from {data.sent.map((person) => person.username).join(', ')}.</p>}
      {data.blocked.length > 0 && <details className="blocked"><summary>Blocked players ({data.blocked.length})</summary>
        {data.blocked.map((person) => <div className="friend-row" key={person.userId}><strong className="grow">{person.username}</strong>
          <button type="button" className="secondary" disabled={busy === person.userId} onClick={() => act(person.userId, () => api.unblockPlayer(person.userId), `${person.username} is unblocked.`)}>Unblock</button></div>)}</details>}
    </>}
    {inviting && <InviteSheet username={user.username} onClose={() => setInviting(false)} />}
    {open && <FriendSheet friend={open} onClose={() => setOpen(null)} onChanged={changed} />}
  </>;
}
