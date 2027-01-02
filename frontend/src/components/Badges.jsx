import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { BADGES, badgeProgress, earned, nextBadge } from '../progress';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import { SkeletonBlock } from './Skeleton.jsx';

function Medals({ keys }) {
  return <ul className="medals">
    {keys.map((key) => <li key={key}><span className="badge-icon"><Icon name={BADGES[key].icon} size={26} /></span>{BADGES[key].title}</li>)}
  </ul>;
}

// Earned badges on the player's own profile, with the one they are closest to.
export function ProfileBadges({ userId }) {
  const [badges, setBadges] = useState(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false); setBadges(null);
    api.progress().then((value) => {
      if (!Array.isArray(value?.badges)) throw new Error('The server returned incomplete information.');
      if (active) setBadges(value.badges.filter((badge) => BADGES[badge.key]));
    }).catch((error) => { console.warn('Badges could not be loaded.', error.message); if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId, reload]);

  const mine = badges?.filter(earned).map((badge) => badge.key) || [];
  const next = badges && nextBadge(badges);
  return <section className="profile-badges" aria-labelledby="profile-badges-title">
    <div className="badges-head">
      <h2 id="profile-badges-title" className="section-heading">Badges {badges && <small>{mine.length} of {badges.length}</small>}</h2>
      <Link to="/progress">See all</Link>
    </div>
    {failed ? <div className="badges-failed"><span>Your badges could not be loaded.</span>
      <button className="secondary" onClick={() => setReload((value) => value + 1)}><Icon name="refresh" /> Try again</button></div>
      : !badges ? <SkeletonBlock height={110} label="Loading your badges..." />
        : mine.length > 0 ? <Medals keys={mine} /> : <p>Your first badge is one walk away.</p>}
    {next && <div className="next-badge">
      <span><b>Next: {BADGES[next.key].title}</b>{BADGES[next.key].hint}</span><span>{badgeProgress(next)}</span>
      <progress max={next.target} value={next.value} aria-label={`Progress to ${BADGES[next.key].title}`} />
    </div>}
  </section>;
}

// Another player's badges, on their map. Extra information only: the map works without it.
export function PlayerBadges({ userId, name }) {
  const [found, setFound] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setFound(null); setOpen(false);
    api.playerBadges(userId).then((value) => { if (active && Array.isArray(value?.earned)) setFound(value.earned.filter((key) => BADGES[key])); })
      .catch((error) => console.warn('Badges could not be loaded.', error.message));
    return () => { active = false; };
  }, [userId]);

  if (!found?.length) return null;
  return <>
    <button type="button" className="player-badges" onClick={() => setOpen(true)}>
      <span className="medal-stack" aria-hidden="true">{found.slice(-3).map((key) => <span key={key} className="badge-icon"><Icon name={BADGES[key].icon} size={15} /></span>)}</span>
      {found.length} {found.length === 1 ? 'badge' : 'badges'}
    </button>
    {open && <Modal title={`${name}'s badges`} onClose={() => setOpen(false)}><Medals keys={found} /></Modal>}
  </>;
}
