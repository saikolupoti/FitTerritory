import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { BADGES, newlyEarned } from '../progress';
import Icon from './Icon';

// Badges and records from the activity that was just saved. Extra praise only: if it cannot
// be loaded, the result card is complete without it.
export default function NewlyEarned({ result, brief = false }) {
  const { user } = useAuth();
  const [news, setNews] = useState(null);

  useEffect(() => {
    let active = true;
    const key = `ft-badges-${user?.userId}`;
    api.progress().then((progress) => {
      let seen = null;
      try { seen = JSON.parse(localStorage.getItem(key)); } catch { /* treated as a new device */ }
      const found = newlyEarned(progress, result, Array.isArray(seen) ? seen : null);
      if (!active) return;
      setNews(found);
      try { localStorage.setItem(key, JSON.stringify(found.now)); }
      catch (error) { console.warn('Badges may be announced again.', error.name); }
    }).catch((error) => console.warn('New badges could not be checked.', error.message));
    return () => { active = false; };
  }, [result, user?.userId]);

  if (!news || (!news.longest && news.badges.length === 0)) return null;
  if (brief) { // one line, so the map stays in view
    const names = news.badges.map((key) => BADGES[key].title);
    const first = names.length ? BADGES[news.badges[0]] : null;
    return (
      <div className="duel" role="status">
        <span className="face mine"><Icon name={first?.icon || 'distance'} size={22} /></span>
        <div><strong>{names.length > 1 ? `${names.length} new badges` : first ? `New badge: ${first.title}` : 'Personal best'}</strong>
          <span>{[names.length > 1 ? names.join(', ') : first?.hint, news.longest && 'Your longest one yet'].filter(Boolean).join('. ')}</span></div>
      </div>
    );
  }
  return (
    <ul className="news" aria-label="New">
      {news.longest && <li><Icon name="distance" /><span><strong>Personal best</strong> Your longest one yet</span></li>}
      {news.badges.map((key) => <li key={key}><Icon name={BADGES[key].icon} /><span><strong>New badge</strong> {BADGES[key].title}</span></li>)}
    </ul>
  );
}
