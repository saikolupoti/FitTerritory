import { api } from './api.js';
import { findBreaks, haversine, routeMeters } from './gpsFilter.js';

// Sending a finished walk to the server, from the recording page or later by the Outbox.
// Every step can be repeated: the server counts one recording once, whoever sends it again.

// The walk never reached the server, so sending it again later can work.
export const notReached = (error) => !error?.fromServer && (error instanceof TypeError) || [502, 503, 504].includes(error?.status);

// Continue is offered this soon and this close to where the walk stopped.
export const CARRY_ON = { minutes: 30, meters: 200 };

export function carryOnState(draft, here, now = Date.now()) {
  const last = draft.livePoints.at(-1);
  const minutes = Math.max(0, Math.round((now - draft.updatedAt) / 60000));
  if (!last || draft.source !== 'live' || draft.version !== 2) return { can: false, why: 'short', minutes };
  if (now - draft.updatedAt > CARRY_ON.minutes * 60000) return { can: false, why: 'late', minutes };
  if (!here) return { can: false, why: 'unknown', minutes };
  const away = haversine(last.lat, last.lng, here.lat, here.lng);
  return { can: away <= CARRY_ON.meters, why: away <= CARRY_ON.meters ? '' : 'far', minutes, away };
}

// The time between the last reading and now counts as a pause, so nothing in it is counted.
export function carryOnPauses(draft, now = Date.now()) {
  const open = draft.pauses.at(-1)?.[1] === null;
  return open ? draft.pauses.map(([from, to]) => [from, to ?? Math.max(from, now)])
    : [...draft.pauses, [draft.updatedAt, Math.max(draft.updatedAt, now)]];
}

export const recordedMeters = (draft) => {
  const points = draft.livePoints.map((point) => ({ ...point, t: point.t ?? Date.parse(point.ts) }));
  return routeMeters(points, findBreaks(points));
};
export const kmText = (meters) => `${(meters / 1000).toFixed(2)} km`;

// Seconds of the activity spent paused between two moments (ms).
export function pausedBetween(pauses, from, to) {
  return pauses.reduce((sum, [start, end]) =>
    sum + Math.max(0, Math.min(end ?? to, to) - Math.max(start, from)), 0) / 1000;
}

// Original readings as compact rows (see UploadPointsRequest on the server).
function rawTrack({ readings, smoothed }) {
  if (smoothed || !readings?.length || readings.length > 60000) return undefined;
  return readings.map(({ raw }) => [raw.t, +raw.lat.toFixed(7), +raw.lng.toFixed(7), +raw.accuracy.toFixed(1),
    raw.speed == null ? null : +raw.speed.toFixed(2)]);
}

// `save(pending)` stores each finished step on the phone. Returns the server's result, or
// undefined when `alive()` says that the page which asked is gone.
export async function sendRecording(draft, pending, save, alive = () => true) {
  const step = async (change) => { Object.assign(pending, change); await save({ ...pending }); };
  if (!pending.id) {
    const started = await api.startActivity(draft.clientActivityId);
    if (!alive()) return undefined;
    await step({ id: started.activityId });
  }
  if (!alive()) return undefined;
  if (!pending.uploaded) {
    await api.replacePoints(pending.id, pending.points, rawTrack(draft));
    if (!alive()) return undefined;
    await step({ uploaded: true });
  }
  if (!alive()) return undefined;
  const from = Date.parse(pending.points[0].recordedAt), to = Date.parse(pending.points.at(-1).recordedAt);
  return api.completeActivity(pending.id, new Date(to), Math.round(pausedBetween(draft.pauses || [], from, to)));
}

// Home asks once by itself about a walk that stopped; afterwards it is a card to tap.
const ASKED = 'ft-asked-walk';
export const wasCarriedOn = (draft) => { try { return sessionStorage.getItem(ASKED) === draft.clientActivityId; } catch { return false; } };
export const carriedOn = (draft) => { try { sessionStorage.setItem(ASKED, draft.clientActivityId); } catch { /* asked again */ } };
