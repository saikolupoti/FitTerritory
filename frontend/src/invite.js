// Someone who opens an invite link may still have to make an account, so the code waits here.
const KEY = 'ft-invite', KEEP_MS = 7 * 86400_000;
const CODE = /^[a-z0-9]{4,20}$/i;

export const inviteLink = (code) => `${window.location.origin}/j/${code}`;
export const validCode = (code) => CODE.test(code || '');

export function keepInvite(code) {
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })); }
  catch (error) { console.warn('The invitation cannot be kept on this device.', error.name); }
}
export function takeInvite() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    localStorage.removeItem(KEY);
    return kept && Date.now() - kept.at < KEEP_MS && validCode(kept.code) ? kept.code : null;
  } catch { return null; }
}
