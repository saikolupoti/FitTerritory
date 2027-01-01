import maplibregl from 'maplibre-gl';
import { metresAround } from './land.js';
import { TILT, glassItems, glassLand } from './landMap.js';
import { basemapStyle } from './mapConfig.js';
import { publicRoute } from './shareImage.js';

// A short video of a walk: the route draws itself, then the land rises and turns green.
// Like the picture, it only draws the parts of a route that lie inside the person's land, and
// never the start or the finish.
const W = 720, H = 1280, SCALE = 4 / 3, SECONDS = 8, DRAWN = 4.4, FILLED = 5.9;
const FORMATS = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
const FONT = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

const ready = (map) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('The map took too long to load. Check your connection and try again.')), 20_000);
  map.once('idle', () => { clearTimeout(timer); resolve(); });
});
const picture = (source) => {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.getContext('2d').drawImage(source, 0, 0, W, H);
  return canvas;
};

// Two still pictures of the map, without and with the land, and where the route lies on them.
async function scenes(lines, bases, userId) {
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:-9999px;top:0;width:${W / SCALE}px;height:${H / SCALE}px;`;
  box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  let map;
  try {
    map = new maplibregl.Map({ container: box, style: basemapStyle('light'), center: lines[0][0], zoom: 14, pitch: TILT,
      interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: SCALE, canvasContextAttributes: { preserveDrawingBuffer: true } });
    map.on('error', (event) => console.warn('Part of the map for the video could not load.', event.error?.message));
    await new Promise((resolve) => { map.once('style.load', resolve); });
    const bounds = new maplibregl.LngLatBounds();
    [...lines.flat(), ...bases.flatMap((base) => base.boundary)].forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, { padding: { top: 150, bottom: 300, left: 36, right: 36 }, maxZoom: 16.5, pitch: TILT, bearing: 10, duration: 0 });
    await ready(map);
    const before = picture(map.getCanvas());
    const paths = lines.map((line) => line.map((point) => { const { x, y } = map.project(point); return [x * SCALE, y * SCALE]; }));
    glassLand(map, 'land', glassItems(bases, userId), { height: 1.35, opacity: 0.78 });
    await ready(map);
    return { before, after: picture(map.getCanvas()), paths };
  } finally {
    map?.remove();
    box.remove();
  }
}

export async function makeReplay({ activity, bases, userId, title, facts, show, signal }) {
  const lines = publicRoute(activity.route, activity.routeBreaks, bases, 200 * (1 + Math.random()));
  const near = (base) => {
    const { to } = metresAround(base.boundary[0]), ring = base.boundary.map(to);
    const [xs, ys] = [0, 1].map((k) => ring.map((p) => p[k]));
    return lines.some((line) => line.some((point) => { const [x, y] = to(point);
      return x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys); }));
  };
  const land = bases.filter((base) => base.boundary?.length >= 4 && near(base));
  if (!lines.length || !land.length) throw new Error('This walk has no land of yours to show in a video. The picture still works.');
  const { before, after, paths } = await scenes(lines, land, userId);
  const logo = new Image(); logo.src = '/icons/logo-small.png';
  await logo.decode().catch(() => {});
  if (signal.aborted) return null;

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  [[0, .72], [.16, 0], [.6, 0], [.82, .82], [1, .94]].forEach(([at, dark]) => shade.addColorStop(at, `rgba(6, 38, 18, ${dark})`));
  const count = paths.reduce((sum, path) => sum + path.length, 0);
  const text = (value, x, y, weight, size, color = '#fff') => {
    ctx.fillStyle = color;
    do ctx.font = `${weight} ${size}px ${FONT}`; while (ctx.measureText(value).width > W - x - 40 && (size -= 2) > 16);
    ctx.fillText(value, x, y);
  };
  function draw(seconds) {
    const walked = Math.min(1, seconds / DRAWN), filled = Math.max(0, Math.min(1, (seconds - DRAWN) / (FILLED - DRAWN)));
    ctx.drawImage(before, 0, 0);
    if (filled > 0) { // the land comes up from the bottom of the picture
      const edge = H * (1 - filled);
      ctx.drawImage(after, 0, edge, W, H - edge, 0, edge, W, H - edge);
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const [color, width] of [['#fff', 15], ['#fc4c02', 9]]) {
      let left = Math.max(2, Math.round(count * walked));
      ctx.strokeStyle = color; ctx.lineWidth = width;
      for (const path of paths) {
        const part = path.slice(0, left);
        left -= path.length;
        if (part.length > 1) { ctx.beginPath(); part.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p)); ctx.stroke(); }
        if (left <= 0) break;
      }
    }
    ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
    if (logo.naturalWidth) ctx.drawImage(logo, 40, 40, 60, 60);
    text('FitTerritory', 114, 83, 800, 36);
    text(filled >= 1 ? title : walked < 1 ? 'Walking my loop...' : 'Claiming it...', 40, H - 190, 850, 62);
    text(facts, 40, H - 128, 600, 32);
    text(window.location.host, 40, H - 66, 500, 24, '#cfe3d6');
    text('© OpenMapTiles © OpenStreetMap', 40, H - 30, 400, 18, '#cfe3d6');
  }

  draw(0);
  const type = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 4_000_000 });
  const parts = [];
  recorder.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
  const stopped = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = () => reject(new Error('The video could not be made on this phone. The picture still works.')); });
  show(canvas);
  recorder.start(500);
  await new Promise((resolve) => {
    const start = performance.now();
    const timer = setInterval(() => {
      const seconds = (performance.now() - start) / 1000;
      if (signal.aborted || seconds >= SECONDS) { clearInterval(timer); resolve(); return; }
      draw(seconds);
    }, 1000 / 30);
  });
  recorder.stop();
  await stopped;
  if (signal.aborted) return null;
  const mp4 = type.includes('mp4');
  const blob = new Blob(parts, { type: mp4 ? 'video/mp4' : 'video/webm' });
  if (blob.size < 1000) throw new Error('The video could not be made on this phone. The picture still works.');
  return new File([blob], `fitterritory.${mp4 ? 'mp4' : 'webm'}`, { type: blob.type });
}
