// GPS cleaning for recorded walks and runs.
//
// Phone GPS wanders by several metres, so a raw track zig-zags and "moves" while
// its owner stands still. Two stages clean it:
//   createGpsTracker  live: one reading at a time, drives the map while recording
//   cleanRoute        on finish: sees the whole recording, so it smooths each point
//                     using what came before AND after it, and is more accurate
// Neither can remove an error the phone repeats for minutes (tall buildings).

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

const DEFAULTS = {
  maxAccuracy: 40, // metres: drop readings fuzzier than this
  maxJumpSpeed: 12, // m/s: nobody on foot moves this fast (the server agrees)
  lockReadings: 3, // consecutive readings that must agree before a route starts
  minMove: 4, // metres between kept points
  gapSeconds: 60, // no signal for longer than this (some phones update only every 40 s)...
  gapMeters: 50, // ...and further than this is a gap, not a straight line
  accuracyScale: 0.7, // reported accuracy is a radius; the filter needs per-axis error
  walkAgility: 0.25, // how sharply speed can change (m²/s³); higher follows corners
  runAgility: 2.4,
  walkPace: 1.9, // m/s: up to here people walk...
  runPace: 2.5, // ...and from here they run; in between is a bit of both
  paceWindowMs: 10000, // look this far each side to tell which
  liveDrift: 3, // m/s: how quickly the live position may follow new readings
  stillWindowMs: 15000, // look this far each side when deciding someone stands still
  stillSpeed: 0.4, // m/s: phone-measured speed below this supports "standing still"
  movingSpeed: 0.7, // m/s: seeing this proves the phone really measures speed
};

const options = (opts) => ({
  ...DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, value]) => value != null)),
});

// Signal was lost (or recording paused) while the person moved somewhere else.
export function isGap(a, b, opts = {}) {
  const cfg = options(opts);
  return (b.t - a.t) / 1000 > cfg.gapSeconds && haversine(a.lat, a.lng, b.lat, b.lng) > cfg.gapMeters;
}

// Indexes where a new stretch of route begins after a gap.
export function findBreaks(points, opts = {}) {
  const breaks = [];
  for (let i = 1; i < points.length; i++) if (isGap(points[i - 1], points[i], opts)) breaks.push(i);
  return breaks;
}

// Split [lng, lat] coordinates (or points) at those indexes.
export function splitAtBreaks(items, breaks = []) {
  const edges = [0, ...(breaks || []).filter((i) => i > 0 && i < items.length), items.length];
  return edges.slice(1).map((end, i) => items.slice(edges[i], end));
}

export function routeMeters(points, breaks = []) {
  let meters = 0;
  for (const part of splitAtBreaks(points, breaks)) {
    for (let i = 1; i < part.length; i++) meters += haversine(part[i - 1].lat, part[i - 1].lng, part[i].lat, part[i].lng);
  }
  return meters;
}

// Decides which raw readings are believable. Returns the readings released by this
// one: none, itself, or the first few together once they agree on where we are.
function createGate(cfg) {
  let waiting = [];
  let last = null;
  const tooFast = (a, b) =>
    haversine(a.lat, a.lng, b.lat, b.lng) / Math.max(0.5, (b.t - a.t) / 1000) > cfg.maxJumpSpeed;

  return (r) => {
    if (![r.lat, r.lng, r.accuracy, r.t].every(Number.isFinite) ||
        Math.abs(r.lat) > 90 || Math.abs(r.lng) > 180 || r.accuracy <= 0 || r.t <= 0) {
      return { released: [], reason: 'invalid-reading' };
    }
    let previous = last || waiting[waiting.length - 1];
    if (previous && r.t <= previous.t) return { released: [], reason: 'stale-reading' };
    if (r.accuracy > cfg.maxAccuracy) return { released: [], reason: 'low-accuracy' };

    if (last) {
      if (!isGap(last, r, cfg)) {
        if (tooFast(last, r)) return { released: [], reason: 'jump' };
        last = r;
        return { released: [r] };
      }
      last = null; // signal was lost or paused, perhaps for a drive: start afresh here
      previous = null;
    }
    // The first fix after switching GPS on is often far away. Start only when
    // several readings agree, and forget earlier ones that do not.
    if (previous && tooFast(previous, r)) waiting = [];
    waiting.push(r);
    if (waiting.length < cfg.lockReadings) return { released: [], reason: 'locking' };
    last = r;
    const released = waiting;
    waiting = [];
    return { released };
  };
}

// Is this reading taken while standing still? `around` are its neighbours in time.
// GPS wander stays inside a small circle; walking does not, even at a U-turn.
function isStill(around, speedWorks, cfg) {
  if (around.length < 5) return false;
  const span = around[around.length - 1].t - around[0].t;
  if (span < cfg.stillWindowMs * 0.8) return false;
  let x = 0, y = 0, accuracy = 0;
  for (const p of around) { x += p.x; y += p.y; accuracy += p.accuracy; }
  x /= around.length; y /= around.length; accuracy /= around.length;
  let spread = 0;
  for (const p of around) spread += (p.x - x) ** 2 + (p.y - y) ** 2;
  spread = Math.sqrt(spread / around.length);

  // Phones measure speed from the signal itself, which is far steadier than position.
  // Some never report it, or always say 0, so rely on it only once it has shown movement.
  const speeds = around.map((p) => p.speed).filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (speedWorks && speeds.length >= around.length / 2) {
    return speeds[speeds.length >> 1] < cfg.stillSpeed && spread < Math.max(4, accuracy);
  }
  return spread < Math.min(7, Math.max(2, accuracy));
}

// Metres east/north of an origin, precise enough at walking scale.
function plane(origin) {
  const perLat = toRad(1) * R;
  const perLng = perLat * Math.cos(toRad(origin.lat));
  return {
    to: (p) => ({ ...p, x: (p.lng - origin.lng) * perLng, y: (p.lat - origin.lat) * perLat }),
    from: (x, y) => ({ lat: origin.lat + y / perLat, lng: origin.lng + x / perLng }),
  };
}

// Kalman filter over position and speed. Both axes share one 2x2 uncertainty [a b; b d].
function createMotionFilter(cfg) {
  let state = null;
  return (p, agility) => {
    const noise = Math.max(1, p.accuracy * cfg.accuracyScale) ** 2;
    if (!state) {
      state = { t: p.t, x: p.x, y: p.y, vx: 0, vy: 0, a: noise, b: 0, d: 4 };
      state.before = { ...state };
      return state;
    }
    const s = state, dt = (p.t - s.t) / 1000;
    const before = {
      x: s.x + dt * s.vx, y: s.y + dt * s.vy, vx: s.vx, vy: s.vy,
      a: s.a + 2 * dt * s.b + dt * dt * s.d + agility * dt ** 3 / 3,
      b: s.b + dt * s.d + agility * dt * dt / 2,
      d: s.d + agility * dt,
    };
    const k = before.a / (before.a + noise), kv = before.b / (before.a + noise);
    const ex = p.x - before.x, ey = p.y - before.y;
    state = {
      t: p.t, before,
      x: before.x + k * ex, y: before.y + k * ey, vx: before.vx + kv * ex, vy: before.vy + kv * ey,
      a: (1 - k) * before.a, b: (1 - k) * before.b, d: before.d - kv * before.b,
    };
    return state;
  };
}

// Simple position-only filter for the live line. It cannot look ahead, and guessing
// a speed from noisy readings makes a live line swing wide, so it does not try.
function createLiveFilter(cfg) {
  let state = null;
  return (p) => {
    const noise = Math.max(1, p.accuracy) ** 2;
    if (!state) state = { t: p.t, x: p.x, y: p.y, a: noise };
    else {
      const a = state.a + (p.t - state.t) / 1000 * cfg.liveDrift ** 2;
      const k = a / (a + noise);
      state = { t: p.t, x: state.x + k * (p.x - state.x), y: state.y + k * (p.y - state.y), a: (1 - k) * a };
    }
    return state;
  };
}

// Run the filter forwards, then backwards (Rauch-Tung-Striebel), so corners are not late.
function smooth(points, agilityAt, cfg) {
  const step = createMotionFilter(cfg);
  const states = points.map((p, i) => step(p, agilityAt(i)));
  const out = new Array(points.length);
  let next = states[states.length - 1];
  out[out.length - 1] = next;
  for (let i = states.length - 2; i >= 0; i--) {
    const s = states[i], f = states[i + 1].before, dt = (points[i + 1].t - points[i].t) / 1000;
    const det = f.a * f.d - f.b * f.b;
    const m = s.a + dt * s.b, n = s.b, o = s.b + dt * s.d, q = s.d;
    const g00 = (m * f.d - n * f.b) / det, g01 = (n * f.a - m * f.b) / det;
    const g10 = (o * f.d - q * f.b) / det, g11 = (q * f.a - o * f.b) / det;
    const dx = next.x - f.x, dy = next.y - f.y, dvx = next.vx - f.vx, dvy = next.vy - f.vy;
    next = {
      x: s.x + g00 * dx + g01 * dvx, y: s.y + g00 * dy + g01 * dvy,
      vx: s.vx + g10 * dx + g11 * dvx, vy: s.vy + g10 * dy + g11 * dvy,
    };
    out[i] = next;
  }
  return out;
}

// People walk and run in one activity. A walk needs strong smoothing, or GPS noise makes it zigzag; a
// run needs less, or its corners are cut. So measure the pace around each point and follow it.
function agilityByPace(points, cfg) {
  const track = smooth(points, () => cfg.walkAgility, cfg);
  const metres = [0];
  for (let i = 1; i < track.length; i++) metres.push(metres[i - 1] + Math.hypot(track[i].x - track[i - 1].x, track[i].y - track[i - 1].y));
  let from = 0, to = 0;
  return points.map((p) => {
    while (points[from].t < p.t - cfg.paceWindowMs) from++;
    while (to < points.length - 1 && points[to + 1].t <= p.t + cfg.paceWindowMs) to++;
    const seconds = (points[to].t - points[from].t) / 1000;
    const pace = seconds > 0 ? (metres[to] - metres[from]) / seconds : 0;
    const running = Math.min(1, Math.max(0, (pace - cfg.walkPace) / (cfg.runPace - cfg.walkPace)));
    return cfg.walkAgility * (cfg.runAgility / cfg.walkAgility) ** running;
  });
}

// Live tracker. Feed it raw readings; it returns a point to add to the route
// (`accepted: true`) or the reason it was skipped, plus the best current position.
export function createGpsTracker(opts = {}) {
  const cfg = options(opts);
  const gate = createGate(cfg);
  let filter, map, lastRaw = null, lastKept = null, recent = [], speedWorks = false;

  return {
    push(r, timeMs = Date.now()) {
      const { released, reason } = gate({ ...r, t: timeMs });
      if (!released.length) return { accepted: false, reason };

      let state;
      for (const reading of released) {
        if (!lastRaw || isGap(lastRaw, reading, cfg)) {
          map = plane(reading);
          filter = createLiveFilter(cfg);
          recent = []; lastKept = null;
        }
        const p = map.to(reading);
        speedWorks ||= reading.speed >= cfg.movingSpeed;
        state = filter(p);
        recent.push(p);
        while (recent[0].t < reading.t - cfg.stillWindowMs) recent.shift();
        lastRaw = reading;
      }

      // Keep the dot where it is while the person stands still.
      if (lastKept && isStill(recent, speedWorks, cfg)) {
        return { accepted: false, reason: 'still', position: map.from(lastKept.x, lastKept.y) };
      }
      const position = map.from(state.x, state.y);
      if (lastKept && Math.hypot(state.x - lastKept.x, state.y - lastKept.y) < cfg.minMove) {
        return { accepted: false, reason: 'jitter', position };
      }
      lastKept = { x: state.x, y: state.y };
      return {
        accepted: true, position,
        point: { ...position, accuracy: Math.min(lastRaw.accuracy, Math.max(1, Math.sqrt(state.a))) },
      };
    },
  };
}

// Clean a finished recording. `readings` are raw {lat, lng, accuracy, speed, t}.
// Returns points {lat, lng, accuracy, speed, t}; use findBreaks for its gaps.
export function cleanRoute(readings, opts = {}) {
  const cfg = options(opts);
  const gate = createGate(cfg);
  const good = readings.flatMap((r) => gate(r).released);
  const speedWorks = good.some((r) => r.speed >= cfg.movingSpeed);
  const route = [];

  for (const part of splitAtBreaks(good, findBreaks(good, cfg))) {
    if (!part.length) continue;
    const map = plane(part[0]);
    const flat = part.map(map.to);
    const agility = agilityByPace(flat, cfg);
    const track = smooth(flat, (i) => agility[i], cfg);

    let from = 0, to = 0, kept = null;
    flat.forEach((p, i) => {
      while (flat[from].t < p.t - cfg.stillWindowMs) from++;
      while (to < flat.length && flat[to].t <= p.t + cfg.stillWindowMs) to++;
      const { x, y } = track[i];
      const isEnd = i === flat.length - 1;
      if (kept) {
        const moved = Math.hypot(x - kept.x, y - kept.y);
        if (moved < (isEnd ? 1 : cfg.minMove) || isStill(flat.slice(from, to), speedWorks, cfg)) return;
      }
      kept = { x, y };
      route.push({ ...map.from(x, y), accuracy: p.accuracy, speed: p.speed, t: p.t });
    });
  }
  return route;
}
