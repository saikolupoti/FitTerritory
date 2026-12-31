// Small outline of a base, drawn from its boundary. No map tiles needed.
export default function BaseThumb({ boundary, holes = [], size = 64 }) {
  const usable = Array.isArray(boundary) && boundary.length >= 4;
  let path = '';
  if (usable) {
    const xs = boundary.map((point) => point[0]);
    const ys = boundary.map((point) => point[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const cosLat = Math.cos(((minY + maxY) / 2) * Math.PI / 180) || 1;
    const width = (maxX - minX) * cosLat, height = maxY - minY;
    const scale = (size - 20) / Math.max(width, height, 1e-9);
    const project = ([x, y]) => `${((size - width * scale) / 2 + (x - minX) * cosLat * scale).toFixed(1)} ${
      ((size - height * scale) / 2 + (maxY - y) * scale).toFixed(1)}`;
    path = [boundary, ...(holes || [])].map((ring) => `M${ring.map(project).join('L')}Z`).join('');
  }
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="base-thumb" aria-hidden="true">
      <rect width={size} height={size} rx="16" />
      {usable ? <path d={path} fillRule="evenodd" /> : <circle cx={size / 2} cy={size / 2} r={size / 6} />}
    </svg>
  );
}
