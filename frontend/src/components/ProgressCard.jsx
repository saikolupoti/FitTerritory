import { Link } from 'react-router-dom';
import { streakText } from '../progress';
import Icon from './Icon';

export function LevelBar({ level }) {
  const part = (level.points - level.from) / (level.next - level.from);
  return <div className="level-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, part * 100)}%` }} /></div>;
}

export function StreakLine({ streak, today }) {
  const text = streakText(streak, today);
  return (
    <div className={`streak-line ${text.urgent ? 'urgent' : ''} ${streak.count > 0 ? 'lit' : ''}`}>
      <Icon name="flame" size={30} />
      <div className="grow"><strong>{text.title}</strong><span>{text.detail}</span>
        {text.part !== undefined && <div className="level-bar" role="progressbar" aria-label="Distance today" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(text.part * 100)}><i style={{ width: `${Math.max(4, text.part * 100)}%` }} /></div>}</div>
    </div>
  );
}

// Home: is my streak safe today, and how far to the next level.
export default function ProgressCard({ profile, today }) {
  const { streak, level } = profile;
  // On Mondays, point at last week while it is fresh.
  const last = profile.lastActivityDate && new Date(`${profile.lastActivityDate}T00:00:00`);
  const recap = new Date().getDay() === 1 && last && (Date.now() - last) < 8 * 86400_000;
  return (
    <section className="progress-card" aria-label="Streak and level">
      <StreakLine streak={streak} today={today} />
      <Link to={recap ? '/progress?week=last' : '/progress'} className="level-link">
        <span className="level-number" aria-hidden="true">{level.number}</span>
        <span className="grow"><strong>Level {level.number}</strong>
          <LevelBar level={level} />
          <span>{recap ? 'Your week is ready to look back on' : `${(level.next - level.points).toLocaleString()} points to level ${level.number + 1}`}</span></span>
        <Icon name="chevron-right" size={18} />
      </Link>
    </section>
  );
}
