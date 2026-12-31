import { haversine, routeMeters } from './gpsFilter.js';

// The server fills a loop when its ends are within 80 m. Aim for a little less, because
// cleaning the route afterwards can move the last point by a few metres.
export const LOOP_METERS = 70;

// What to tell someone about closing their loop, or null when there is nothing useful to say.
// `points` are the recorded {lat, lng}, `head` is where the person is now.
export function loopHint(points, breaks = [], head = points[points.length - 1]) {
  if (points.length < 2 || !head) return null;
  const recorded = routeMeters(points, breaks);
  if (recorded < 300) return null;
  // The server does not fill a loop that was mostly not recorded.
  if (breaks.length && recorded < 0.9 * routeMeters(points)) return null;
  const start = points[0];
  if (!points.some((p) => haversine(start.lat, start.lng, p.lat, p.lng) > 150)) return null;
  const away = haversine(start.lat, start.lng, head.lat, head.lng);
  return { closed: away <= LOOP_METERS, away: Math.round(away) };
}
