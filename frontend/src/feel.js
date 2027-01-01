// Sound and vibration for the two best moments of a walk. Both can be turned off in Settings.
const read = (key) => { try { return localStorage.getItem(key) !== 'off'; } catch { return true; } };
export const feelOn = (kind) => read(`ft-${kind}`); // 'sound' | 'vibration'
export function setFeel(kind, on) {
  try { localStorage.setItem(`ft-${kind}`, on ? 'on' : 'off'); } catch (error) { console.warn('The choice cannot be kept.', error.name); }
}
export const canVibrate = () => typeof navigator.vibrate === 'function' && navigator.maxTouchPoints > 0;

// [start in seconds, frequency]: two notes going up, or a short fanfare.
const TUNES = {
  loop: [[0, 659], [0.14, 988]],
  win: [[0, 523], [0.12, 659], [0.24, 784], [0.38, 1047]],
};
const SHAKES = { loop: [70, 60, 70], win: [60, 50, 60, 50, 220] };

let audio = null;
// Browsers allow sound only after a tap, so call this from one.
export function readySound() {
  if (!feelOn('sound')) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume()?.catch(() => {});
  } catch (error) { console.warn('Sound is not available.', error.message); }
}

export function feel(moment) {
  if (feelOn('vibration') && canVibrate()) navigator.vibrate(SHAKES[moment]);
  if (!feelOn('sound') || !audio) return;
  try {
    audio.resume()?.catch(() => {});
    for (const [at, pitch] of TUNES[moment]) {
      const start = audio.currentTime + at + 0.02, tone = audio.createOscillator(), volume = audio.createGain();
      tone.type = 'triangle'; tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.28, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
      tone.connect(volume).connect(audio.destination);
      tone.start(start); tone.stop(start + 0.55);
    }
  } catch (error) { console.warn('The sound could not be played.', error.message); }
}
