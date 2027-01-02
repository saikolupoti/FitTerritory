// Thin wrapper over the FitTerritory REST API.
// Same-origin '/api': in production the .NET app serves this SPA and the API
// together; in local dev, Vite proxies '/api' to the API (see vite.config.js).
const BASE = '/api';

const TOKEN_KEY = 'ft_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  const requestToken = auth ? getToken() : null;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const t = requestToken;
    if (t) headers['Authorization'] = `Bearer ${t}`;
  }

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && requestToken && getToken() === requestToken) {
    setToken(null);
    window.dispatchEvent(new Event('ft-auth-expired'));
  }

  if (res.status === 204) return null;

  const text = await res.text();
  const data = text ? safeParse(text) : null;

  if (!res.ok) {
    const msg = (data && (data.message || data.error || data.title)) || text || `HTTP ${res.status}`;
    throw Object.assign(new Error(msg), { fromServer: true, status: res.status });
  }
  return data;
}

function safeParse(t) {
  try { return JSON.parse(t); } catch { return t; }
}

// Minutes east of UTC on this device, so the server can use the local calendar day.
export function utcOffsetMinutes(date = new Date()) {
  return -date.getTimezoneOffset();
}

export const api = {
  // ---- Auth ----
  register: (payload) => request('/auth/register', { method: 'POST', body: payload, auth: false }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload, auth: false }),
  authOptions: () => request('/auth/options', { auth: false }),
  forgot: (email) => request('/auth/forgot', { method: 'POST', body: { email }, auth: false }),
  checkCode: (email, code) => request('/auth/forgot/check', { method: 'POST', body: { email, code }, auth: false }),
  resetPassword: (email, code, password) => request('/auth/forgot/reset', { method: 'POST', body: { email, code, password }, auth: false }),
  changePassword: (current, password, endpoint) => request('/auth/password', { method: 'POST', body: { current, password, endpoint } }),
  accountContents: () => request('/auth/contents'),
  deleteAccount: (password) => request('/auth/delete', { method: 'POST', body: { password } }),
  me: () => request(`/auth/me?utcOffsetMinutes=${utcOffsetMinutes()}`),
  updateProfile: (payload) => request('/auth/profile', { method: 'PUT', body: payload }),

  // ---- Activities ----
  activityRules: () => request('/activities/rules'),
  activitySummary: (from, to) =>
    request(`/activities/summary?${new URLSearchParams({ from, to })}`),
  startActivity: (clientActivityId) =>
    request('/activities/start', { method: 'POST', body: { clientActivityId } }),
  uploadPoints: (activityId, points) =>
    request(`/activities/${activityId}/points`, { method: 'POST', body: { points } }),
  replacePoints: (activityId, points, rawTrack) =>
    request(`/activities/${activityId}/points`, { method: 'PUT', body: { points, rawTrack } }),
  completeActivity: (activityId, recordedAt, pausedSeconds = 0) =>
    request(`/activities/${activityId}/complete?utcOffsetMinutes=${utcOffsetMinutes(recordedAt)}&pausedSeconds=${pausedSeconds}`, { method: 'POST' }),
  myActivities: (limit = 50) => request(`/activities/mine?limit=${limit}`),

  // ---- Territories ----
  myTerritories: () => request('/territories/mine'),
  nearbyTerritories: (lat, lng, radius = 2000) =>
    request(`/territories/nearby?lat=${lat}&lng=${lng}&radius=${radius}`),
  playerTerritories: (userId) => request(`/territories/player/${encodeURIComponent(userId)}`),
  territory: (id) => request(`/territories/${id}`),
  lostLand: () => request('/territories/lost'),
  renameTerritory: (id, name) => request(`/territories/${id}/name`, { method: 'PUT', body: { name } }),
  territoryHistory: (id) => request(`/territories/${id}/history`),

  // ---- Leaderboard ----
  leaderboard: (metric = 'points', scope = 'global', city, limit = 20) => {
    const q = new URLSearchParams({ metric, scope, limit: String(limit) });
    if (city) q.set('city', city);
    return request(`/leaderboard?${q.toString()}`);
  },

  // ---- Progress ----
  progress: () => request(`/progress?utcOffsetMinutes=${utcOffsetMinutes()}`),
  playerBadges: (userId) => request(`/progress/badges/${encodeURIComponent(userId)}`),
  weeklyGroup: () => request(`/progress/weekly-group?utcOffsetMinutes=${utcOffsetMinutes()}`),

  // ---- Friends ----
  friends: () => request(`/friends?utcOffsetMinutes=${utcOffsetMinutes()}`),
  friendIds: () => request('/friends/ids'),
  addFriend: (userId) => request(`/friends/${userId}`, { method: 'PUT' }),
  removeFriend: (userId) => request(`/friends/${userId}`, { method: 'DELETE' }), // also declines a request
  blockPlayer: (userId) => request(`/friends/${userId}/block`, { method: 'PUT' }),
  unblockPlayer: (userId) => request(`/friends/${userId}/block`, { method: 'DELETE' }),
  invite: (renew = false) => request(`/friends/invite?renew=${renew}`, { method: 'POST' }),
  invited: (code) => request(`/friends/invite/${encodeURIComponent(code)}`, { auth: false }),
  joinFriend: (code) => request('/friends/join', { method: 'POST', body: { code } }),

  // ---- Notifications on the phone ----
  push: () => request('/push'),
  savePush: (choices) => request('/push/choices', { method: 'PUT', body: choices }),
  addDevice: (device) => request('/push/device', { method: 'PUT', body: device }),
  removeDevice: (endpoint) => request('/push/device/remove', { method: 'POST', body: { endpoint } }),

  // ---- Notifications ----
  notifications: (unreadOnly = false) =>
    request(`/notifications?unreadOnly=${unreadOnly}`),
  markRead: (id) => request(`/notifications/${id}/read`, { method: 'PUT' }),
  markAllRead: () => request('/notifications/read-all', { method: 'PUT' }),
};
