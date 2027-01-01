import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api.js';

// Who is a friend, shared by the maps and lists. Land of friends is gold.
const nobody = Object.freeze({ userId: null, friends: new Set(), incoming: new Set(), sent: new Set() });
let known = nobody, loading = null;
const listeners = new Set();
const tell = (next) => { known = next; listeners.forEach((listener) => listener()); };

export const isFriend = (userId) => known.friends.has(userId);

export function loadFriends(userId) {
  if (known.userId !== userId && known !== nobody) tell(nobody); // another account on this phone
  const request = loading = api.friendIds().then((ids) => {
    if (request !== loading || !Array.isArray(ids?.friends)) return;
    tell({ userId, friends: new Set(ids.friends), incoming: new Set(ids.incoming), sent: new Set(ids.sent) });
  }).catch((error) => console.warn('Friends could not be loaded.', error.message));
  return request;
}

const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export const useFriends = () => useSyncExternalStore(subscribe, () => known);

// Loads them once per account, and again when the app comes back to the screen.
export function useLoadFriends(userId) {
  useEffect(() => {
    if (!userId) return;
    loadFriends(userId);
    const again = () => { if (document.visibilityState === 'visible') loadFriends(userId); };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [userId]);
}
