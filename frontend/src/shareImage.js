import { haversine, splitAtBreaks } from './gpsFilter.js';

// Pictures leave the app, so they show less than the app does: no map, no place names, and
// only the parts of a route that lie inside bases, which other players can already see.

function inside([x, y], ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const inBase = (point, base) => inside(point, base.boundary) && !(base.holes || []).some((hole) => inside(point, hole));

// The stretches of a route that may be drawn. `trim` metres at both ends are always left
// out, even when an older base covers the place where the person started.
export function publicRoute(route, breaks, bases, trim) {
  const usable = (bases || []).filter((base) => base.boundary?.length >= 4);
  const stretches = splitAtBreaks(route || [], breaks || []).map((part) => {
    const out = part.slice(0, 1);
    for (let i = 1; i < part.length; i++) {
      const [a, b] = [part[i - 1], part[i]];
      const steps = Math.max(1, Math.ceil(haversine(a[1], a[0], b[1], b[0]) / 5));
      for (let s = 1; s <= steps; s++) out.push([a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps]);
    }
    return out;
  });
  const step = (part, i) => (i ? haversine(part[i - 1][1], part[i - 1][0], part[i][1], part[i][0]) : 0);
  const total = stretches.reduce((sum, part) => sum + part.reduce((s, _, i) => s + step(part, i), 0), 0);
  const shown = [];
  let walked = 0;
  for (const part of stretches) {
    let run = [];
    part.forEach((point, i) => {
      walked += step(part, i);
      if (walked >= trim && walked <= total - trim && usable.some((base) => inBase(point, base))) run.push(point);
      else { if (run.length > 1) shown.push(run); run = []; }
    });
    if (run.length > 1) shown.push(run);
  }
  return shown;
}

const load = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('A picture could not be loaded.'));
  image.src = src;
});

// facts: [{ value, label }], the first is the big one.
// days: seven distances, Monday first, drawn as bars in place of a route.
export async function shareImage({ title, facts, route, breaks, bases, days }) {
  const W = 1080, H = 1350, art = 800;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#14110f';
  ctx.fillRect(0, 0, W, H);

  // How much is cut differs every time, so several pictures of one walk do not add up.
  const lines = publicRoute(route, breaks, bases, 200 * (1 + Math.random()));
  const shown = (bases || []).filter((base) => lines.some((line) => line.some((point) => inBase(point, base))));
  if (days) {
    const most = Math.max(...days, 1);
    ctx.textAlign = 'center';
    days.forEach((meters, i) => {
      const [x, height] = [84 + i * 134, meters > 0 ? Math.max(28, meters / most * 420) : 14];
      ctx.fillStyle = meters > 0 ? (meters === most ? '#fc4c02' : '#22b054') : '#3a342f';
      ctx.beginPath(); ctx.roundRect(x, 690 - height, 108, height, 14); ctx.fill();
      ctx.font = '600 32px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
      ctx.fillStyle = '#b8aea1'; ctx.fillText('MTWTFSS'[i], x + 54, 742);
      if (meters > 0) { ctx.fillStyle = '#fff'; ctx.fillText((meters / 1000).toFixed(1), x + 54, 672 - height); }
    });
    ctx.textAlign = 'start';
  } else if (shown.length) {
    const glow = ctx.createRadialGradient(W / 2, art / 2, 40, W / 2, art / 2, 620);
    glow.addColorStop(0, 'rgba(22, 163, 74, .3)');
    glow.addColorStop(1, 'rgba(22, 163, 74, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    const all = shown.flatMap((base) => base.boundary);
    const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const cos = Math.cos((y0 + y1) / 2 * Math.PI / 180);
    const scale = Math.min(840 / ((x1 - x0) * cos), 560 / (y1 - y0));
    const at = ([x, y]) => [W / 2 + (x - (x0 + x1) / 2) * cos * scale, 460 - (y - (y0 + y1) / 2) * scale];
    const trace = (points) => points.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...at(p)));
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const base of shown) {
      ctx.beginPath();
      for (const ring of [base.boundary, ...(base.holes || [])]) { trace(ring); ctx.closePath(); }
      ctx.fillStyle = 'rgba(34, 176, 84, .42)';
      ctx.fill('evenodd');
      ctx.strokeStyle = '#3ddc7f'; ctx.lineWidth = 6;
      ctx.stroke();
    }
    for (const [color, width] of [['#fff', 22], ['#fc4c02', 13]]) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      for (const line of lines) { ctx.beginPath(); trace(line); ctx.stroke(); }
    }
  } else {
    const picture = await load('/images/city-wide.webp');
    const scale = Math.max(W / picture.width, art / picture.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, art); ctx.clip();
    ctx.drawImage(picture, (W - picture.width * scale) / 2, (art - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
    ctx.restore();
    const fade = ctx.createLinearGradient(0, art - 260, 0, art);
    fade.addColorStop(0, 'rgba(20, 17, 15, 0)');
    fade.addColorStop(1, '#14110f');
    ctx.fillStyle = fade;
    ctx.fillRect(0, art - 260, W, 261);
  }

  const font = (weight, size) => { ctx.font = `${weight} ${size}px -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`; };
  const logo = await load('/icons/logo-small.png');
  ctx.drawImage(logo, 60, 56, 76, 76);
  font(800, 46); ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('FitTerritory', 156, 111);

  font(700, 44); ctx.fillStyle = '#ff9a66';
  ctx.fillText(title, 60, 880);
  const [main, ...rest] = facts;
  font(850, 170); ctx.fillStyle = '#fff';
  ctx.fillText(main.value, 54, 1040);
  const wide = ctx.measureText(main.value).width;
  font(700, 60);
  ctx.fillText(main.label, 54 + wide + 22, 1040);
  rest.slice(0, 3).forEach((fact, i) => {
    font(800, 58); ctx.fillStyle = '#fff';
    ctx.fillText(fact.value, 60 + i * 330, 1160);
    font(500, 34); ctx.fillStyle = '#b8aea1';
    ctx.fillText(fact.label, 60 + i * 330, 1208);
  });
  font(500, 34); ctx.fillStyle = '#b8aea1';
  ctx.fillText(window.location.host, 60, 1296);

  return new Promise((resolve, reject) => canvas.toBlob((blob) =>
    (blob ? resolve(blob) : reject(new Error('The picture could not be made.'))), 'image/png'));
}
