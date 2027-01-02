// Tells the server when a screen breaks, so it can be fixed. Only the error itself and the page are
// sent; the server removes anything that looks like an email address, an id or a place.
import { getToken } from './api.js';

const told = new Set();
const MAX = 5; // per visit

// Lost signal and answers from our own server are not faults in the app.
export const isFault = (error) => error instanceof Error && !error.fromServer && !error.notLoaded &&
  error.name !== 'AbortError' && !/fetch|network|load failed|importing a module/i.test(error.message);

export function describe(error, page) {
  const line = String(error.stack || '').split('\n').find((text) => /\.jsx?[:?]/.test(text)) || '';
  return { page, message: `${error.name}: ${error.message}`.slice(0, 300),
    line: line.trim().replace(/https?:\/\/[^/]+/, '').slice(0, 200) };
}

export function reportError(error, page = window.location.pathname) {
  if (!isFault(error) || told.size >= MAX) return;
  const report = describe(error, page.replace(/^\/j\/.*/, '/j')); // an invite code is private
  const key = report.page + report.message;
  if (told.has(key)) return;
  told.add(key);
  const token = getToken();
  fetch('/api/errors', { method: 'POST', keepalive: true, body: JSON.stringify(report),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } }).catch(() => {});
}

export function watchErrors() {
  window.addEventListener('error', (event) => {
    if (event.filename?.startsWith(window.location.origin)) reportError(event.error); // not browser extensions
  });
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason));
}
