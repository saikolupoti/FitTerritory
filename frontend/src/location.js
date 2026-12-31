// Where the person is now, for centring maps. Recording has its own GPS tracking.

// Beyond this a position is a guess from Wi-Fi or the internet address, not GPS.
export const ROUGH_METERS = 200;

// The latest position seen on any page, so the next map opens there. Kept in memory only.
let latest = null;
export const lastPlace = () => latest;

// Reports the first position at once, then every update until the returned function is called.
export function watchMe(onFix, onError, geo = globalThis.navigator?.geolocation) {
  if (!geo) { onError({ code: 0 }); return () => {}; }
  let last = null;
  let stopped = false;
  const accept = ({ coords, timestamp }) => {
    const fix = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, time: timestamp || Date.now() };
    if (![fix.lat, fix.lng, fix.accuracy].every(Number.isFinite)) return;
    // Phones sometimes slip back to a rough guess; keep the good position for a while.
    if (last && fix.accuracy > ROUGH_METERS && fix.accuracy > last.accuracy * 2 && fix.time - last.time < 60000) return;
    last = latest = fix;
    onFix(fix);
  };
  const id = geo.watchPosition(accept, (error) => { if (!last) onError(error); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  // GPS can need many seconds. Show the position the phone already has until GPS answers.
  geo.getCurrentPosition?.((position) => { if (!stopped && !last) accept(position); }, () => {},
    { enableHighAccuracy: false, maximumAge: 30000, timeout: 10000 });
  return () => { stopped = true; geo.clearWatch(id); };
}

export function locationProblem(error) {
  if (error?.code === 1) return 'Location is turned off for this site. Allow it in your browser settings to see where you are.';
  if (error?.code === 0) return 'This browser cannot share your location.';
  return 'Your location could not be found yet. Check that location is turned on for this device.';
}

export function roughNote(fix) {
  if (fix.accuracy <= ROUGH_METERS) return '';
  const range = fix.accuracy >= 1000 ? `${Math.round(fix.accuracy / 1000)} km` : `${Math.round(fix.accuracy / 100) * 100} m`;
  return `This device only knows your location to within about ${range}. For an exact spot, use a phone with precise location on.`;
}
