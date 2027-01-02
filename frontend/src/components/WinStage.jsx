import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { api } from '../api';
import { feel } from '../feel';
import { isFriend } from '../friends';
import { useAuth } from '../auth.jsx';
import { formatDuration, formatPace, keptText, winStory } from '../activityPresentation';
import { cut, labelSpot, sweep, sweepEdge, takenLand } from '../land';
import { TILT, glassItems, glassLand, landTag, removeLand, showBases } from '../landMap';
import { setRouteData } from '../mapConfig';
import CountUp, { lessMotion } from './CountUp';
import Icon from './Icon';
import Modal from './Modal';
import NewlyEarned from './NewlyEarned';
import WeekDuel from './WeekDuel';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Calls step(0 to 1) until the time is up. Returns the frames drawn each second.
function animate(ms, stopped, step) {
  return new Promise((resolve) => {
    const start = performance.now();
    let frames = 0, drawn = 0;
    requestAnimationFrame(function tick(now) {
      const part = Math.min(1, Math.max(0, now - start) / ms);
      frames++;
      if (stopped()) { resolve(60); return; }
      if (part === 1 || now - drawn > 40) { drawn = now; step(part); }
      if (part < 1) requestAnimationFrame(tick); else resolve(frames * 1000 / ms);
    });
  });
}

// A win, shown on the map behind: the walk (or the rival's land), the land turning green, the result.
// `stage` comes from the recording page: its map, the land known before the walk was saved, and how
// to load and show the land as it is now.
export default function WinStage({ result, coords, stage, onClose, onShare }) {
  const { user } = useAuth();
  const { map, before, fetchLand, showLand } = stage;
  const story = winStory(result);
  const [step, setStep] = useState(() => (lessMotion() || !map?.style ? 'done' : 'first'));
  const [taken, setTaken] = useState(0);
  const sheetRef = useRef(null);
  const doneRef = useRef(null);
  const skipRef = useRef(() => {});
  const reframeRef = useRef(() => {});
  const breaks = result.routeBreaks || [];
  const area = result.territory.areaSqM;

  useEffect(() => {
    if (!map?.style) return;
    let ended = false, skipped = lessMotion(), flat = false, base = null, tag = null, points = coords, now = null;
    const wonItems = () => glassItems([{ ...base, ownerUserId: user?.userId }], user?.userId);
    const stopped = () => ended || skipped || !map.style;
    const view = { pitch: 48, bearing: story.rival ? -14 : 12 };

    const frame = (bottom, duration) => {
      if (ended || !map.style || !points.length) return;
      const bounds = new maplibregl.LngLatBounds();
      points.forEach((point) => bounds.extend(point));
      const height = map.getContainer().clientHeight, width = map.getContainer().clientWidth;
      const card = sheetRef.current;
      const beside = card && card.offsetWidth < width * 0.6;
      const low = Math.min(card && !beside ? card.offsetHeight + 34 : bottom, height * 0.66);
      map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
      map.fitBounds(bounds, { ...view, duration, maxZoom: 17, padding: {
        top: Math.max(20, Math.min(180, height * 0.21, height - low - 110)), bottom: low, left: 26, right: beside ? card.offsetWidth + 50 : 26 } });
    };
    const finish = async (latest) => {
      if (ended) return;
      setStep('done');
      await wait(30); // the card is laid out now
      if (ended || !map.style) return;
      setRouteData(map, coords, { breaks });
      removeLand(map, 'old-land');
      tag?.remove();
      showLand(latest);
      now = latest;
      if (latest && base) showBases(map, latest.filter((land) => land.id !== base.id), user?.userId); // shown higher, below
      if (base) {
        glassLand(map, 'new-land', wonItems(), { height: 1.35, opacity: 0.78, flat });
        tag = landTag(map, labelSpot(base.boundary), { mark: (user?.username || 'Y')[0].toUpperCase(), text: 'Yours', mine: true });
        points = [...coords, ...base.boundary];
      }
      frame(0, lessMotion() ? 0 : 900);
    };

    async function play() {
      const loading = (async () => {
        const won = await api.territory(result.territory.territoryId);
        if (!(won?.boundary?.length >= 4)) return null;
        return [won, await fetchLand({ lat: won.centerLat, lng: won.centerLng }).catch(() => null)];
      })().catch((error) => { console.warn('The new base could not be shown on the map.', error.message); return null; });
      await new Promise(requestAnimationFrame);
      if (!story.rival && !skipped) setRouteData(map, coords.slice(0, 1));
      frame(map.getContainer().clientHeight * 0.25, 0);

      const old = [];
      const settle = (loaded) => {
        if (!loaded) return;
        base = loaded[0];
        if (story.rival && loaded[1]) old.push(...takenLand(before, loaded[1], result.territory.previousOwnerUsername, base.boundary));
      };
      if (story.rival && !stopped()) {
        setRouteData(map, []);
        settle(await Promise.race([loading, wait(4000)]));
        if (!stopped() && old.length) {
          points = [...coords, ...old.flatMap((land) => land.boundary)];
          frame(map.getContainer().clientHeight * 0.25, 0);
          setTaken(old.reduce((sum, land) => sum + land.areaSqM, 0));
          showBases(map, before.filter((land) => !old.includes(land)), user?.userId);
          glassLand(map, 'old-land', glassItems(old), { height: 1.2, opacity: 0.78 });
          tag = landTag(map, labelSpot(old[0].boundary), { mark: story.rival[0].toUpperCase(), text: story.rival, friend: isFriend(old[0].ownerUserId) });
        }
        flat = await animate(1500, stopped, () => {}) < 8;
      } else if (!stopped()) {
        flat = await animate(1700, stopped, (part) => {
          const count = Math.max(1, Math.round(coords.length * part));
          setRouteData(map, coords.slice(0, count), { breaks: breaks.filter((index) => index < count) });
        }) < 8;
      }
      if (!base) settle(await Promise.race([loading, wait(4000)]));
      if (!stopped() && base) {
        setRouteData(map, coords, { breaks });
        if (flat && old.length) { removeLand(map, 'old-land'); glassLand(map, 'old-land', glassItems(old), { flat }); }
        tag?.remove();
        setStep('fill');
        const { rings } = wonItems()[0], along = story.rival ? 0 : 1;
        const all = result.territory.overlapPercentage >= 99;
        await animate(1500, stopped, (part) => {
          const done = Math.max(0.02, 1 - (1 - part) ** 2), shown = sweep(rings, done, along);
          if (shown.length) glassLand(map, 'new-land', [{ rings: shown, mine: true }], { height: 1.35, opacity: 0.78, flat });
          if (!all || flat || !old.length) return; // what is left of the rival's land, next to the green
          const left = glassItems(old).map((item) => ({ ...item, rings: cut(item.rings, -sweepEdge(rings[0], done, along), along ? [0, -1] : [-1, 0]) }));
          glassLand(map, 'old-land', left.filter((item) => item.rings.length));
        });
      }
      removeLand(map, 'new-land');
      const loaded = await Promise.race([loading, wait(4000)]);
      if (loaded) base = loaded[0];
      await finish(loaded?.[1]);
    }

    skipRef.current = () => { skipped = true; };
    play().catch((error) => { console.warn('The win could not be played.', error); setStep('done'); });
    const resize = () => frame(map.getContainer().clientHeight * 0.25, 0);
    reframeRef.current = () => frame(0, lessMotion() ? 0 : 500);
    window.addEventListener('resize', resize);
    return () => {
      ended = true;
      window.removeEventListener('resize', resize);
      tag?.remove();
      if (!map.style) return;
      removeLand(map, 'old-land'); removeLand(map, 'new-land');
      if (now) showBases(map, now, user?.userId); else showLand();
      setRouteData(map, coords, { breaks });
      map.jumpTo({ pitch: TILT, bearing: 0 });
    };
    // One win is played once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  const played = useRef(false);
  useEffect(() => {
    if (step === 'first' || played.current) return;
    played.current = true;
    feel('win');
  }, [step]);

  useEffect(() => {
    if (step !== 'done') return;
    doneRef.current?.focus({ preventScroll: true });
    // Badges and the rival's points arrive a little later and make the card taller.
    let height = sheetRef.current.offsetHeight;
    const observer = new ResizeObserver(() => {
      if (!sheetRef.current || Math.abs(sheetRef.current.offsetHeight - height) < 8) return;
      height = sheetRef.current.offsetHeight;
      reframeRef.current();
    });
    observer.observe(sheetRef.current);
    return () => observer.disconnect();
  }, [step]);

  const done = step === 'done';
  const scene = done ? story.done : step === 'fill' ? story.fill : story.first;
  const note = [result.isClosedRoute && 'Loop bonus included.', result.streakCount > 1 && `${result.streakCount} days in a row.`].filter(Boolean).join(' ');
  return (
    <Modal title="Activity saved" bare onClose={onClose} className={`win-stage ${done ? 'done' : ''} ${story.rival && !done ? 'rival' : ''}`}>
      {done && <div className="confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
      <div className={`win-head ${scene.title.length > 26 ? 'long' : ''}`} aria-live="polite"><p>{scene.detail}</p><h2>{scene.title}</h2></div>
      {!done && <button type="button" className="win-skip" onClick={() => skipRef.current()}>
        <span className="win-count">{step === 'fill' ? <><strong><CountUp value={Math.round(area)} ms={1500} /></strong><span>m² yours so far</span></>
          : story.rival ? taken > 0 && <><strong>{Math.round(taken).toLocaleString()}</strong><span>m² in {story.rival}'s hands</span></>
            : <><strong>{(result.distanceMeters / 1000).toFixed(2)}</strong><span>km walked</span></>}</span>
        <small>Tap to skip</small>
      </button>}
      {done && <section className="win-sheet" ref={sheetRef} aria-label="Result">
        <div className="win-numbers">
          <div><strong>+<CountUp value={result.pointsEarned} /></strong><span>points</span></div>
          <div><strong><CountUp value={Math.round(area)} /></strong><span>{result.territory.action === 'Created' ? 'm² of new land' : `m² in ${result.territory.territoryName}`}</span></div>
        </div>
        <NewlyEarned result={result} brief />
        {result.territory.repeatRival && <div className="duel repeat">
          <span className="face plain" aria-hidden="true"><Icon name="shield" size={22} /></span>
          <div><strong>The land is yours</strong><span>You already got takeover points from {result.territory.previousOwnerUsername || 'this rival'} today, so this walk earns walking points only. They start again tomorrow.</span></div>
        </div>}
        {story.rival && !result.territory.repeatRival && <WeekDuel rival={result.territory.previousOwnerUsername} />}
        <dl className="result-metrics three">
          <div><dt>Distance</dt><dd>{(result.distanceMeters / 1000).toFixed(2)} <small>km</small></dd></div>
          <div><dt>Time</dt><dd>{formatDuration(result.durationSeconds)}</dd></div>
          <div><dt>Pace</dt><dd>{formatPace(result.durationSeconds, result.distanceMeters)} <small>/km</small></dd></div>
        </dl>
        {keptText(result.territory) && <p className="win-note kept">{keptText(result.territory)}</p>}
        {result.note && <p className="win-note">{result.note}</p>}
        {note && <p className="win-note">{note}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" ref={doneRef} onClick={onClose}>Done</button>
          {coords.length >= 2 && <button type="button" onClick={onShare}><Icon name="share" size={20} /> Share</button>}
        </div>
      </section>}
    </Modal>
  );
}
