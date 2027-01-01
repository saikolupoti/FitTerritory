import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';

// How this week stands against one rival, when both are in the same weekly group.
export default function WeekDuel({ rival }) {
  const { user } = useAuth();
  const [pair, setPair] = useState(null);
  useEffect(() => {
    let active = true;
    api.weeklyGroup().then(({ entries }) => {
      const me = entries.find((entry) => entry.userId === user?.userId), them = entries.find((entry) => entry.username === rival);
      if (active && me && them) setPair({ me, them, gap: me.points - them.points });
    }).catch((error) => console.warn('The weekly group could not be checked.', error.message));
    return () => { active = false; };
  }, [rival, user?.userId]);
  if (!pair) return null;
  const { me, them, gap } = pair, points = `${Math.abs(gap).toLocaleString()} ${Math.abs(gap) === 1 ? 'point' : 'points'}`;
  return (
    <div className="duel">
      <span className="face mine" aria-hidden="true">{me.username[0].toUpperCase()}</span>
      <div><strong>You and {them.username}</strong>
        <span>{gap === 0 ? 'Level on points this week' : gap > 0 ? `You lead by ${points} this week` : `You're ${points} behind this week`}</span></div>
      <span className="face" aria-hidden="true">{them.username[0].toUpperCase()}</span>
    </div>
  );
}
