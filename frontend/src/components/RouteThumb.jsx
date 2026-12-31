import { splitAtBreaks } from '../gpsFilter.js';

// Lightweight SVG thumbnail of a walked route — no map tiles, no cost.
// Normalises [lng,lat] coords into the SVG box (with a margin) and draws the
// path with a soft casing under an orange line, plus start/end
// dots. Used on the finish card and in walk history.

export default function RouteThumb({ coords = [], size = 180, height, stroke = 4, closeLoop = false, breaks = [] }) {
  const h = height || size;
  const pad = stroke + 6;

  if (!coords || coords.length < 2) {
    return (
      <svg width={size} height={h} className="route-thumb" viewBox={`0 0 ${size} ${h}`} role="img" aria-label="No recorded route">
        <rect x="0" y="0" width={size} height={h} rx="12" className="route-thumb-bg" />
        <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle" className="route-thumb-empty">
          no track
        </text>
      </svg>
    );
  }

  const xs = coords.map((c) => c[0]);
  const ys = coords.map((c) => c[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);

  // Preserve aspect ratio so the shape isn't stretched. Latitude grows upward,
  // so flip Y. Longitude spacing shrinks with latitude (cos), approximate it.
  const cosLat = Math.cos(((minY + maxY) / 2) * Math.PI / 180) || 1;
  const spanX = Math.max((maxX - minX) * cosLat, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const scale = Math.min((size - 2 * pad) / spanX, (h - 2 * pad) / spanY);
  const offX = (size - spanX * scale) / 2;
  const offY = (h - spanY * scale) / 2;

  const project = (c) => {
    const x = offX + (c[0] - minX) * cosLat * scale;
    const y = h - (offY + (c[1] - minY) * scale); // flip Y
    return [x, y];
  };

  const pts = coords.map(project);
  if (closeLoop) pts.push(pts[0]);
  const d = splitAtBreaks(pts, breaks).map((part) => part
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')).join(' ');
  const start = pts[0];
  const end = pts[pts.length - 1];

  return (
    <svg width={size} height={h} className="route-thumb" viewBox={`0 0 ${size} ${h}`} role="img" aria-label="Recorded activity route">
      <rect x="0" y="0" width={size} height={h} rx="12" className="route-thumb-bg" />
      <path d={d} className="route-thumb-casing" fill="none"
        strokeWidth={stroke + 3} strokeLinejoin="round" strokeLinecap="round" />
      <path d={d} className="route-thumb-line" fill="none"
        strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={start[0]} cy={start[1]} r={stroke + 1} className="route-thumb-start" />
      <circle cx={end[0]} cy={end[1]} r={stroke + 1} className="route-thumb-end" />
    </svg>
  );
}
