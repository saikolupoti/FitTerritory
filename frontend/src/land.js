// Plain geometry and choices about land. Points are [lng, lat]; sums are done in local metres.
const PER_DEGREE = 111195;

// Converts to and from metres around one point.
export function metresAround([lng, lat]) {
  const perLng = PER_DEGREE * Math.max(0.01, Math.cos(lat * Math.PI / 180));
  return {
    to: ([x, y]) => [(x - lng) * perLng, (y - lat) * PER_DEGREE],
    from: ([x, y]) => [lng + x / perLng, lat + y / PER_DEGREE],
  };
}

export function inside([x, y], ring) {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) result = !result;
  }
  return result;
}

// The nearest spot on the edge of an area, and how far it is in metres.
export function nearestEdge(place, boundary) {
  const local = metresAround(place);
  const ring = boundary.map(local.to);
  let best = { away: Infinity, at: null };
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], dx = ring[i][0] - ax, dy = ring[i][1] - ay;
    const part = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const spot = [ax + part * dx, ay + part * dy], away = Math.hypot(...spot);
    if (away < best.away) best = { away, at: spot };
  }
  return { away: best.away, at: best.at && local.from(best.at), within: inside([0, 0], ring) };
}

const perimeter = (boundary) => {
  const ring = boundary.map(metresAround(boundary[0]).to);
  return ring.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - ring[i][0], p[1] - ring[i][1]), 0);
};

const PROTECTED_MS = 3600_000; // the server protects land for an hour after it was claimed
const MAX_AWAY = 5000, MAX_AROUND = 12_000;

// Rivals' land worth walking to, the shortest outing first: there, around it, and back.
export function findTargets(bases, userId, place, now = Date.now()) {
  return bases.filter((base) => base.ownerUserId !== userId && base.boundary?.length >= 4
    && !(now - Date.parse(base.capturedAt) < PROTECTED_MS))
    .map((base) => ({ base, ...nearestEdge(place, base.boundary), around: perimeter(base.boundary) }))
    .filter((target) => target.away <= MAX_AWAY && target.around <= MAX_AROUND)
    .sort((a, b) => (2 * a.away + a.around) - (2 * b.away + b.around));
}

// A spot well inside an area for its label. The middle can lie outside a curved area.
export function labelSpot(boundary) {
  const local = metresAround(boundary[0]);
  const ring = boundary.map(local.to);
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best = null, room = -1;
  for (let i = 1; i < 14; i++) for (let j = 1; j < 14; j++) {
    const spot = [x0 + (x1 - x0) * i / 14, y0 + (y1 - y0) * j / 14];
    if (!inside(spot, ring)) continue;
    const free = Math.min(...ring.map((p) => Math.hypot(p[0] - spot[0], p[1] - spot[1])));
    if (free > room) { room = free; best = spot; }
  }
  return best ? local.from(best) : boundary[0];
}

// The part of an area on one side of a straight line: where x * way[0] + y * way[1] <= edge.
export function cut(rings, edge, way) {
  const side = (p) => p[0] * way[0] + p[1] * way[1] - edge;
  return rings.map((ring) => {
    const out = [];
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i], b = ring[i + 1], x = side(a), y = side(b);
      if (x <= 0) out.push(a);
      if ((x <= 0) !== (y <= 0)) out.push([a[0] + (b[0] - a[0]) * x / (x - y), a[1] + (b[1] - a[1]) * x / (x - y)]);
    }
    return out.length >= 3 ? [...out, out[0]] : null;
  }).filter(Boolean);
}

// Where the edge of the colour sweeping over an area is when `part` (0 to 1) of the way across.
export function sweepEdge(ring, part, along) {
  const all = ring.map((p) => p[along]);
  return Math.min(...all) + (Math.max(...all) - Math.min(...all)) * part;
}
export const sweep = (rings, part, along = 1) => cut(rings, sweepEdge(rings[0], part, along), along ? [0, 1] : [1, 0]);

// A thin band along the edge of an area, as one small quad for each straight piece. Corners
// closer together than `width` are joined, because the difference cannot be seen.
export function rimOf(ring, width) {
  const local = metresAround(ring[0]);
  const all = ring.map(local.to);
  const points = [all[0]];
  for (let i = 1; i < all.length; i++) {
    const last = points[points.length - 1];
    if (i === all.length - 1 || Math.hypot(all[i][0] - last[0], all[i][1] - last[1]) >= width) points.push(all[i]);
  }
  return points.slice(1).flatMap((b, i) => {
    const a = points[i], long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!long) return [];
    const x = (b[0] - a[0]) / long * width / 2, y = (b[1] - a[1]) / long * width / 2;
    const quad = [[a[0] - x - y, a[1] - y + x], [a[0] - x + y, a[1] - y - x], [b[0] + x + y, b[1] + y - x], [b[0] + x - y, b[1] + y + x]];
    return [[...quad, quad[0]].map(local.from)];
  });
}

// Two slanted streaks across an area, like light on glass.
export function shineOf(rings) {
  const local = metresAround(rings[0][0]);
  const own = rings.map((ring) => ring.map(local.to)), way = [0.8, 0.6];
  const all = own[0].map((p) => p[0] * way[0] + p[1] * way[1]);
  const low = Math.min(...all), long = Math.max(...all) - low;
  return [[0.3, 0.46], [0.52, 0.57]].map(([from, to]) => {
    const upTo = cut(own, low + long * to, way);
    return upTo.length ? cut(upTo, -(low + long * from), way.map((v) => -v)) : [];
  }).filter((band) => band.length).map((band) => band.map((ring) => ring.map(local.from)));
}

// A rival's land that a walk just changed, as it was before.
export function takenLand(before, after, rivalName, won) {
  const now = new Map(after.map((base) => [base.id, base]));
  const box = (ring) => [0, 1].map((k) => ring.map((p) => p[k])).map((v) => [Math.min(...v), Math.max(...v)]);
  const wonBox = box(won);
  return before.filter((base) => base.ownerUsername === rivalName && base.boundary?.length >= 4
    && Math.abs((now.get(base.id)?.areaSqM ?? 0) - base.areaSqM) >= 1
    && box(base.boundary).every(([low, high], k) => low <= wonBox[k][1] && high >= wonBox[k][0]));
}

export const landSize = (sqm) => (sqm >= 1_000_000
  ? `${(sqm / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 })} km²` : `${Math.round(sqm).toLocaleString()} m²`);
// Rounded, for estimates.
export const aboutSize = (sqm) => landSize(sqm >= 10_000 ? Math.round(sqm / 1000) * 1000 : Math.round(sqm / 100) * 100);
export const metresText = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
