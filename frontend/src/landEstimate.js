import clipping from 'polygon-clipping';
import { labelSpot, metresAround } from './land.js';

const MIN_AREA = 2000;
const areaOf = (ring) => Math.abs(ring.slice(1).reduce((sum, p, i) => sum + ring[i][0] * p[1] - p[0] * ring[i][1], 0) / 2);

// Roughly what a walk wins if it goes back to its start from here: the space inside, without
// the hidden area around the start. Only a guide while walking; the server decides the real base.
export function landEstimate(points, hiddenRadius) {
  if (points.length < 3) return null;
  const step = Math.ceil(points.length / 200);
  const kept = points.filter((_, i) => i % step === 0 || i === points.length - 1).map((p) => [p.lng, p.lat]);
  const local = metresAround(kept[0]);
  const ring = kept.map(local.to).map((p) => p.map((v) => Math.round(v * 10) / 10));
  const circle = Array.from({ length: 48 }, (_, i) => [hiddenRadius * Math.cos(i / 24 * Math.PI), hiddenRadius * Math.sin(i / 24 * Math.PI)]);
  let parts;
  try { parts = hiddenRadius > 0 ? clipping.difference([ring], [circle]) : clipping.union([ring]); }
  catch (error) { console.warn('The land you could win cannot be shown.', error.message); return null; }
  const sized = parts.map((rings) => ({ rings, area: areaOf(rings[0]) - rings.slice(1).reduce((sum, hole) => sum + areaOf(hole), 0) }))
    .sort((a, b) => b.area - a.area)[0];
  if (!sized || sized.area < MIN_AREA) return null;
  const rings = sized.rings.map((r) => r.map(local.from));
  return { area: sized.area, rings, label: labelSpot(rings[0]) };
}
