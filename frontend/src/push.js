import { api, utcOffsetMinutes } from './api.js';

// Notifications on this device. The person's choice is kept per account, so the next person
// who signs in here does not get somebody else's messages.
const flag = (userId) => `ft-push-${userId}`;
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* asked again next time */ } };

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// iPhones allow it only for apps that were added to the Home Screen.
export const needsHomeScreen = () => !pushSupported() && (/iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

// 'unsupported' | 'blocked' | 'on' | 'off'
export function pushState(userId) {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && read(flag(userId)) ? 'on' : 'off';
}

const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a, b) => a && a.byteLength === b.byteLength && new Uint8Array(a).every((value, i) => value === b[i]);
const current = async () => (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription();

async function register(userId, publicKey) {
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const key = bytes(publicKey);
  let device = await pushManager.getSubscription();
  if (device && !same(device.options.applicationServerKey, key)) { await device.unsubscribe(); device = null; }
  device ||= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = device.toJSON();
  await api.addDevice({ endpoint, p256dh: keys.p256dh, auth: keys.auth, utcOffsetMinutes: utcOffsetMinutes() });
  write(flag(userId), 'on');
}

// Call from a tap: browsers only ask for permission then. Returns the new state.
export async function turnPushOn(userId) {
  if (await Notification.requestPermission() === 'granted') await register(userId, (await api.push()).publicKey);
  return pushState(userId);
}

export async function turnPushOff(userId) {
  write(flag(userId), null);
  await forgetDevice();
}

// When logging out: nothing arrives until the same person signs in again.
export async function forgetDevice() {
  if (!pushSupported()) return;
  const device = await current();
  if (!device) return;
  await api.removeDevice(device.endpoint).catch((error) => console.warn('The server still has this device; it is removed when a message fails.', error.message));
  await device.unsubscribe();
}

// This phone's address for notifications, if it has one.
export async function deviceEndpoint() {
  if (!pushSupported()) return undefined;
  return (await current().catch(() => null))?.endpoint;
}

// On opening the app: tell the server this phone and its time zone again, or clean up after
// somebody else who used this phone.
export async function syncPush(userId) {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  if (read(flag(userId))) await register(userId, (await api.push()).publicKey);
  else await (await current())?.unsubscribe();
}
