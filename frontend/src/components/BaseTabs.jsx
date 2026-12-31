import { useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';

const TABS = [
  { key: 'bases', label: 'Bases', icon: 'bases', to: '/bases' },
  { key: 'walks', label: 'Activities', icon: 'route', to: '/bases', state: { tab: 'walks' } },
  { key: 'board', label: 'Leaderboard', icon: 'trophy', to: '/leaderboard' },
];

// The three views under "Bases". The leaderboard keeps its own address.
export default function BaseTabs({ active }) {
  const nav = useNavigate();
  return (
    <div className="tabs base-tabs" role="group" aria-label="View bases, activities or leaderboard">
      {TABS.map((tab) => (
        <button key={tab.key} className={active === tab.key ? 'active' : ''} aria-pressed={active === tab.key}
          onClick={() => { if (active !== tab.key) nav(tab.to, { state: tab.state, replace: true }); }}>
          <Icon name={tab.icon} size={18} /> {tab.label}
        </button>
      ))}
    </div>
  );
}
