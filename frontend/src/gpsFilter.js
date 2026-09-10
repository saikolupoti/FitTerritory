// GPS smoothing + outlier rejection for live recording.
//
// Real phone GPS near buildings is noisy (30-65 m accuracy), which makes raw
// tracks zig-zag. Strava-style apps clean the signal before drawing it. This
// module does three things, in order, for every reading:
//   1. Hard-reject readings with very poor reported accuracy.
//   2. Reject "teleport" outliers that imply an impossible speed.
//   3. Smooth the rest with a 1-D Kalman filter that trusts accurate readings
//      more than fuzzy ones. Then a small min-move gate drops jitter so we
//      don't pile up vertices while standing still.

const R = 6371000;
const toRad = (d) => (d * Math.PI) / 180;

export function haversine(aLat, aLng, bLat, bLng) {
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, Math.max(0, s))));
}

// Canonical 1-D lat/lng Kalman filter (constant-position model with process
// noise). `q` is how many metres per second we expect the user to move, which
// sets how quickly the filter is allowed to follow new readings.
class KalmanLatLng {
  constructor(qMetresPerSecond = 3) {
    this.q = qMetresPerSecond;
    this.variance = -1; // < 0 means "not initialised yet"
    this.lat = 0;
    this.lng = 0;
    this.timestamp = 0;
  }

  process(lat, lng, accuracy, timeMs) {
    const acc = Math.max(1, accuracy || 1);
    if (this.variance < 0) {
      this.timestamp = timeMs;
      this.lat = lat;
      this.lng = lng;
      this.variance = acc * acc;
    } else {
      const dt = (timeMs - this.timestamp) / 1000;
      if (dt > 0) {
        this.variance += dt * this.q * this.q;
        this.timestamp = timeMs;
      }
      const k = this.variance / (this.variance + acc * acc);
      this.lat += k * (lat - this.lat);
      this.lng += k * (lng - this.lng);
      this.variance = (1 - k) * this.variance;
    }
    return { lat: this.lat, lng: this.lng, accuracy: Math.sqrt(this.variance) };
  }
}

const DEFAULTS = {
  maxAccuracy: 45, // metres — drop readings fuzzier than this
  maxJumpSpeed: 15, // m/s (~54 km/h) — reject teleport outliers
  minMove: 3, // metres — ignore sub-jitter movement between kept points
  q: 3, // Kalman process noise (m/s)
};

// Create a stateful tracker. Feed it raw readings; it returns either a cleaned,
// smoothed point to append (`accepted: true`) or a reason to skip it.
export function createGpsTracker(opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const kalman = new KalmanLatLng(cfg.q);
  let lastRaw = null; // last reading that passed the gates (for jump check)
  let lastKept = null; // last smoothed point we actually emitted

  return {
    /**
     * @param {{lat,lng,accuracy,speed}} r  raw reading
     * @param {number} timeMs  reading timestamp (ms)
     * @returns {{accepted:boolean, point?:{lat,lng,accuracy}, reason?:string}}
     */
    push(r, timeMs = Date.now()) {
      if (![r.lat, r.lng, r.accuracy, timeMs].every(Number.isFinite) ||
          Math.abs(r.lat) > 90 || Math.abs(r.lng) > 180 || r.accuracy <= 0 || timeMs <= 0) {
        return { accepted: false, reason: 'invalid-reading' };
      }
      if (lastRaw && timeMs <= lastRaw.t) {
        return { accepted: false, reason: 'stale-reading' };
      }
      if (r.accuracy > cfg.maxAccuracy) {
        return { accepted: false, reason: 'low-accuracy' };
      }

      if (lastRaw) {
        const d = haversine(lastRaw.lat, lastRaw.lng, r.lat, r.lng);
        const dt = Math.max(0.5, (timeMs - lastRaw.t) / 1000);
        if (d / dt > cfg.maxJumpSpeed) {
          return { accepted: false, reason: 'jump' };
        }
      }
      lastRaw = { lat: r.lat, lng: r.lng, t: timeMs };

      const s = kalman.process(r.lat, r.lng, r.accuracy, timeMs);

      if (lastKept) {
        const moved = haversine(lastKept.lat, lastKept.lng, s.lat, s.lng);
        if (moved < cfg.minMove) {
          // Update the smoothed position but don't emit a near-duplicate vertex.
          return { accepted: false, reason: 'jitter' };
        }
      }
      lastKept = { lat: s.lat, lng: s.lng };
      return { accepted: true, point: { lat: s.lat, lng: s.lng, accuracy: s.accuracy } };
    },
  };
}
