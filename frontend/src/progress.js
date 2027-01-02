// Words for what the server reports about streaks, levels, badges and weeks.

const days = (count) => `${count}\u2011day streak`;
const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

// `today`: metres walked today. Under the daily distance, the day does not count yet.
export function streakText({ count, state, nextRestDay, dailyMeters = 250 }, today = 0) {
  const rest = nextRestDay ? `Next rest day from ${day(nextRestDay)}.` : 'One rest day is ready if you miss a day.';
  if (state === 'safe') return { title: `${days(count)}. Done for today!`, detail: rest };
  const left = Math.ceil(dailyMeters - today);
  if (today >= 1 && left > 0) return { title: count ? `${left} m more keeps your streak` : `${left} m more starts a streak`,
    detail: `Walk ${dailyMeters} m in a day.`, urgent: true, part: today / dailyMeters };
  if (state === 'due') return { title: `Walk today to keep your ${days(count)}`, detail: rest, urgent: true };
  if (state === 'resting') return { title: `Walk today to keep your ${days(count)}`, detail: 'Your rest day covered yesterday. Today it needs a walk.', urgent: true };
  return { title: 'Start a streak today', detail: `Walk ${dailyMeters} m a day, on days in a row. One missed day a week is fine.` };
}

export const BADGES = {
  'first-walk': { title: 'First steps', hint: 'Finish a walk or run', icon: 'walk' },
  'first-base': { title: 'Landowner', hint: 'Claim a base', icon: 'bases' },
  'first-loop': { title: 'Full circle', hint: 'Close a loop', icon: 'loop' },
  'first-capture': { title: 'Raider', hint: 'Take ground from a rival', icon: 'shield' },
  'long-5': { title: '5 km walker', hint: '5 km in one go', icon: 'route', unit: 'km' },
  'long-10': { title: '10 km walker', hint: '10 km in one go', icon: 'route', unit: 'km' },
  'streak-7': { title: 'One week', hint: '7-day streak', icon: 'flame' },
  'streak-30': { title: 'One month', hint: '30-day streak', icon: 'flame' },
  'total-25': { title: '25 km', hint: '25 km in total', icon: 'distance', unit: 'km' },
  'total-100': { title: '100 km', hint: '100 km in total', icon: 'distance', unit: 'km' },
  'total-500': { title: '500 km', hint: '500 km in total', icon: 'distance', unit: 'km' },
  'captures-10': { title: 'Conqueror', hint: 'Take ground 10 times', icon: 'trophy' },
};
export const earned = (badge) => badge.value >= badge.target;

// The badge that is closest to being earned, or undefined when there are none left.
export function nextBadge(badges) {
  return badges.filter((badge) => BADGES[badge.key] && !earned(badge))
    .sort((a, b) => b.value / b.target - a.value / a.target)[0];
}

export function badgeProgress({ key, value, target }) {
  const { unit } = BADGES[key];
  return `${(unit ? Math.floor(value * 10) / 10 : value).toLocaleString()} of ${target}${unit ? ` ${unit}` : ''}`;
}

// This week against the same moment last week, so a Monday is not compared with a full week.
export function weekCompare(now, before) {
  const gap = (now - before) / 1000;
  if (before <= 0) return null;
  if (Math.abs(gap) < 0.1) return 'Level with this time last week';
  return `${Math.abs(gap).toFixed(1)} km ${gap > 0 ? 'ahead of' : 'behind'} this time last week`;
}

export function ordinal(n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;
}

export function daysLeft(now = new Date()) {
  const left = 7 - ((now.getDay() + 6) % 7);
  return left === 1 ? 'Ends tonight' : `${left} days left`;
}

// What this activity just earned. `seen` is the list saved after the last one, or null on a new device.
export function newlyEarned(progress, result, seen) {
  const now = progress.badges.filter(earned).map((badge) => badge.key).filter((key) => BADGES[key]);
  const badges = seen ? now.filter((key) => !seen.includes(key)) : progress.totalActivities === 1 ? now : [];
  const longest = progress.totalActivities > 1 && result.distanceMeters >= 500
    && Math.abs(progress.bests.longestMeters - result.distanceMeters) < 0.5;
  return { now, badges, longest };
}
