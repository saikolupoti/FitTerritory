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

export function territoryOutcome(result) {
  if (result.status === 'Rejected') {
    return { label: 'Not counted', title: 'Activity not counted', icon: 'alert',
      description: result.rejectReason || 'The recorded route did not meet the activity requirements.' };
  }
  if (result.isReplay) {
    return { label: 'Already saved', title: 'Your activity is already saved', icon: 'check',
      description: 'The earlier save succeeded. No new rewards were added by this retry. Open your bases to see current ownership.' };
  }
  const outcomes = {
    Created: { label: 'Created', title: 'Your walk claimed new ground', icon: 'bases',
      description: 'Your accepted route is now part of your territory.' },
    Defended: { label: 'Updated', title: 'Your territory is up to date', icon: 'shield',
      description: 'Your route joined an existing base. Ground you already own stays yours.' },
    Captured: { label: 'Captured', title: 'You captured territory', icon: 'bases',
      description: 'Ownership has changed. Your previous walking points stay yours.' },
    Shared: { label: 'Shared', title: 'You are sharing this ground', icon: 'user',
      description: 'This claim overlaps a recently claimed base. Both claims remain visible.' },
  };
  if (result.territory) {
    return outcomes[result.territory.action] || {
      label: 'Updated', title: 'Your territory was updated', icon: 'check',
      description: 'Your activity has been saved and the territory result confirmed.',
    };
  }
  return { label: 'No claim', title: 'Walk saved. No territory claimed.', icon: 'route',
    description: result.note || 'This activity did not create a territory. Open routes can claim ground too; a loop is not required.' };
}
