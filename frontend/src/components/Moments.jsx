import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { loadFriends } from '../friends';
import { keepInvite, takeInvite } from '../invite';
import { pushState, turnPushOn } from '../push';
import Icon from './Icon';
import Modal from './Modal';

const ASK = 'ft-ask-push'; // set when land was won: now there is something to lose
export const wonLand = () => { try { sessionStorage.setItem(ASK, '1'); } catch { /* not asked then */ } };
const initial = (name) => (name || '?')[0].toUpperCase();

// Shown over Home, one at a time and never during a walk: a new friend, or the question
// whether to send notifications. `alerts` are the unread ones.
export default function Moments({ user, alerts, onRead }) {
  const nav = useNavigate();
  const [friend, setFriend] = useState(null); // { title, body, name }
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const seen = useRef(new Set());
  const asked = `ft-asked-push-${user.userId}`;

  useEffect(() => {
    const code = takeInvite();
    if (code) {
      api.joinFriend(code).then(({ username }) => {
        setFriend({ name: username, title: `You and ${username} are friends!`, body: "You can now see each other's land in gold." });
        loadFriends(user.userId);
      }).catch((error) => {
        if (!(error instanceof TypeError)) { setNote(error.message); return; }
        keepInvite(code); // no connection
        setNote('There is no connection now. We will add your friend the next time you open Home.');
      });
    }
    try {
      if (sessionStorage.getItem(ASK) && !localStorage.getItem(asked) && pushState(user.userId) === 'off') setAsking(true);
      sessionStorage.removeItem(ASK);
    } catch { /* not asked */ }
  }, [user.userId, asked]);

  useEffect(() => {
    const news = alerts.find((alert) => /^Friend(Joined|Accepted)$/.test(alert.type) && !seen.current.has(alert.id));
    if (!news || friend) return;
    seen.current.add(news.id);
    setFriend({ name: news.title.replace(/^You and | are friends!$/g, ''), title: news.title, body: `${news.body} Their land is gold on your map.` });
    loadFriends(user.userId);
    api.markRead(news.id).then(onRead).catch((error) => console.warn('The alert could not be marked as read.', error.message));
  }, [alerts, friend, onRead, user.userId]);

  function answered() {
    try { localStorage.setItem(asked, '1'); } catch { /* asked again after the next win */ }
    setAsking(false);
  }
  async function turnOn() {
    setBusy(true);
    try { if (await turnPushOn(user.userId) !== 'on') setNote('Notifications stay off. You can turn them on in Profile.'); }
    catch (error) { setNote(`Notifications could not be turned on: ${error.message}`); }
    setBusy(false);
    answered();
  }

  if (friend) return (
    <Modal title={friend.title} bare onClose={() => setFriend(null)} className="moment">
      <div className="two-faces" aria-hidden="true"><span className="face mine">{initial(user.username)}</span><span className="face friend">{initial(friend.name)}</span></div>
      <h2>{friend.title}</h2><p>{friend.body}</p>
      <div className="dialog-actions"><button className="secondary" onClick={() => setFriend(null)}>Later</button>
        <button onClick={() => { setFriend(null); nav('/leaderboard'); }}>See friends</button></div>
    </Modal>);
  if (asking) return (
    <Modal title="Know when your land is taken" bare onClose={answered} className="moment left">
      <span className="face" aria-hidden="true"><Icon name="bell" size={28} /></span>
      <h2>Know when your land is taken</h2>
      <p>We send a message when someone takes your land, so you can win it back. At most 3 a day, and never at night.</p>
      <div className="dialog-actions"><button className="secondary" onClick={answered} disabled={busy}>Not now</button>
        <button onClick={turnOn} disabled={busy}>{busy ? 'Turning on...' : 'Turn on'}</button></div>
    </Modal>);
  if (note) return <Modal title="FitTerritory" onClose={() => setNote('')} className="moment left"><p role="status">{note}</p>
    <div className="dialog-actions"><button onClick={() => setNote('')}>OK</button></div></Modal>;
  return null;
}
