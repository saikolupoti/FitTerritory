export function formatDuration(seconds = 0) {
  const value = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  const remainder = String(value % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

export function formatPace(seconds, meters) {
  if (meters < 5 || seconds <= 0) return '--';
  const pace = seconds / (meters / 1000);
  return Number.isFinite(pace) ? formatDuration(pace) : '--';
}

// "2 hours ago" for the last week, then a plain date.
export function timeAgo(value, now = Date.now()) {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return 'Date unavailable';
  const minutes = Math.floor((now - time) / 60000);
  const say = (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'} ago`;
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return say(minutes, 'minute');
  if (minutes < 1440) return say(Math.floor(minutes / 60), 'hour');
  if (minutes < 10080) return say(Math.floor(minutes / 1440), 'day');
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Saved, but worth nothing, by the server's reject code.
export const UNCOUNTED = {
  fast: 'Too fast to count',
  gps: 'This GPS looks wrong',
};

export function territoryOutcome(result) {
  if (result.status === 'Rejected' && result.rejectCode) {
    return { label: UNCOUNTED[result.rejectCode] || 'Not counted', icon: result.rejectCode === 'fast' ? 'activity' : 'alert',
      title: UNCOUNTED[result.rejectCode] || 'Activity not counted',
      description: "This is saved in your activities, but it can't win land." };
  }
  if (result.status === 'Rejected') {
    return { label: 'Not counted', title: 'Activity not counted', icon: 'alert',
      description: result.rejectReason || 'The recorded route did not meet the activity requirements.' };
  }
  if (result.isReplay) {
    return { label: 'Already saved', title: 'Your activity is already saved', icon: 'check',
      description: 'It was saved the first time, so no points were added twice.' };
  }
  const outcomes = {
    Created: { label: 'Created', title: 'You claimed new ground!', icon: 'bases',
      description: 'This area is yours now.' },
    Defended: { label: 'Updated', title: 'Your base is stronger!', icon: 'shield',
      description: 'This walk joined a base you already had.' },
    Captured: { label: 'Captured', title: 'You took ground from a rival!', icon: 'bases',
      description: result.territory?.previousOwnerUsername ? `Taken from ${result.territory.previousOwnerUsername}.` : 'This area is yours now.' },
    Shared: { label: 'Shared', title: 'You are sharing this ground', icon: 'user',
      description: 'Someone else claimed here moments ago, so you both keep it.' },
  };
  if (result.territory) {
    return outcomes[result.territory.action] || {
      label: 'Updated', title: 'Your territory was updated', icon: 'check',
      description: 'Your activity has been saved and the territory result confirmed.',
    };
  }
  return { label: 'No claim', title: 'Saved, but no base this time', icon: 'route',
    description: result.note || 'A longer route has a better chance. The first and last 100 m or so stay hidden and are not claimed.' };
}

// Players whose land stayed inside a giant loop, or '' when there were none.
export function keptText(land) {
  if (!land?.keptOwners) return '';
  const name = land.keptOwnerUsername || 'A player', others = land.keptOwners - 1;
  return others ? `${name} and ${others} ${others === 1 ? 'other' : 'others'} keep their land inside your giant loop. Walk a smaller loop around it to win it.`
    : `${name} keeps the base inside your giant loop. Walk a smaller loop around it to win it.`;
}

// The three moments of a win: what there was, the change, and the result.
export function winStory(result) {
  const { action, overlapPercentage, previousOwnerUsername } = result.territory;
  const end = result.isClosedRoute ? 'loop' : 'route';
  const first = { detail: 'Your walk', title: result.isClosedRoute ? 'You walked a loop' : 'You walked a new route' };
  const fill = { detail: 'Filling your land', title: 'Claiming it' };
  if (action === 'Captured') {
    const rival = previousOwnerUsername || 'A rival', them = previousOwnerUsername || 'a rival', all = overlapPercentage >= 99.5;
    return { rival, first: { detail: `${rival} held this land`, title: `${rival}'s land` },
      fill: { detail: 'Taking it over', title: "It's turning green" },
      done: all ? { detail: `${rival} lost it. You won it.`, title: `You took ${them}'s land!` }
        : { detail: 'Part of their land is yours now.', title: `You took ground from ${them}!` } };
  }
  if (action === 'Defended') return { rival: null, first, fill: { detail: 'Joining your land', title: 'Making it stronger' },
    done: { detail: 'This walk joined a base you already had.', title: 'Your land is stronger!' } };
  if (action === 'Shared') return { rival: null, first, fill,
    done: { detail: 'Someone else claimed here moments ago, so you both keep it.', title: 'You share this land' } };
  return { rival: null, first, fill, done: { detail: `Your ${end} turned into land.`, title: 'This land is yours!' } };
}
