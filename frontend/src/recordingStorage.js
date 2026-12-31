// One main record per account, plus small "chunk" records holding new GPS readings, so
// a long walk is not rewritten at every step. Chunks share the main store (their keys
// start with the account ID) to keep each save atomic and the database version unchanged,
// which lets an older app version still open it.
const DATABASE = 'fitterritory-recordings';
const STORE = 'drafts';
let database;

function openDatabase() {
  if (!globalThis.indexedDB) return Promise.reject(new Error('This browser does not support local recording recovery.'));
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'userId' });
      request.onerror = () => {
        database = null;
        reject(request.error);
      };
      request.onblocked = () => {
        database = null;
        reject(new Error('Close other FitTerritory tabs to enable recording storage.'));
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = null; };
        resolve(db);
      };
    });
  }
  return database;
}

const validCoordinate = (lat, lng) => Number.isFinite(lat) && Math.abs(lat) <= 90 &&
  Number.isFinite(lng) && Math.abs(lng) <= 180;
const validTimestamp = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const validPoint = (point) => point && validCoordinate(point.lat, point.lng) &&
  Number.isFinite(point.accuracy) && point.accuracy >= 0 && Number.isFinite(point.speed) && point.speed >= 0;
const validRaw = (r) => r && [r.t, r.lat, r.lng, r.accuracy].every(Number.isFinite);
const validId = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function validateRecording(draft, userId) {
  if (!draft || ![1, 2].includes(draft.version) || draft.userId !== userId || !validId(draft.clientActivityId) ||
      ![0, 1].includes(draft.activityType) || !['live', 'draw'].includes(draft.source) ||
      !Number.isFinite(draft.startedAt) || draft.startedAt <= 0 ||
      !Number.isFinite(draft.updatedAt) || draft.updatedAt < draft.startedAt ||
      !Number.isFinite(draft.elapsedSeconds) || draft.elapsedSeconds < 0 ||
      !Array.isArray(draft.livePoints) || !draft.livePoints.every(point => validPoint(point) && validTimestamp(point.ts)) ||
      (draft.version === 2 && (!Array.isArray(draft.readings) || !draft.readings.every(entry => validRaw(entry?.raw)) ||
        !Array.isArray(draft.pauses) || !draft.pauses.every(([from, to]) => Number.isFinite(from) && (to === null || to >= from)))) ||
      !Array.isArray(draft.drawPoints) || !draft.drawPoints.every(point =>
        Array.isArray(point) && point.length === 2 && validCoordinate(point[1], point[0]))) {
    throw new Error('The saved recording is damaged or from an unsupported version. It has not been overwritten.');
  }
  const pending = draft.pending;
  if (pending != null && (!pending || pending.activityType !== draft.activityType || pending.source !== draft.source ||
      (pending.id !== null && !validId(pending.id)) || typeof pending.uploaded !== 'boolean' ||
      (pending.uploaded && !pending.id) || !Array.isArray(pending.points) || !pending.points.every(point =>
        validPoint(point) && validTimestamp(point.recordedAt) && point.isMock === (draft.source === 'draw')))) {
    throw new Error('The saved upload state is damaged. It has not been overwritten.');
  }
  return draft;
}

async function transact(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    let value;
    transaction.oncomplete = () => resolve(value);
    transaction.onabort = () => reject(transaction.error || new Error('Local recording storage was interrupted.'));
    transaction.onerror = () => reject(transaction.error || new Error('Local recording storage failed.'));
    action(transaction.objectStore(STORE), result => { value = result; });
  });
}

export async function readRecording(userId) {
  const [draft, chunks] = await transact('readonly', (store, done) => {
    store.get(userId).onsuccess = ({ target: { result: main } }) => {
      if (main?.version !== 2) { done([main, []]); return; }
      store.getAll(chunkRange(userId, main.clientActivityId)).onsuccess = event => done([main, event.target.result]);
    };
  });
  if (draft === undefined) return null;
  return validateRecording(draft.version === 2 ? withReadings(draft, chunks) : draft, userId);
}

const chunkRange = (userId, activityId = '') =>
  IDBKeyRange.bound(`${userId}#${activityId}`, `${userId}#${activityId}\uffff`);

// Rebuild the full recording from its main record and chunks (already in key order).
export function withReadings(draft, chunks) {
  const readings = chunks.flatMap(chunk => chunk.readings);
  return { ...draft, readings, livePoints: readings.flatMap(entry => entry.point || []) };
}

// Split off the readings from `savedCount` on; earlier ones are already stored.
export function toRecords(draft, savedCount) {
  const { readings, livePoints, ...main } = draft;
  const fresh = readings.slice(savedCount);
  const key = `${draft.userId}#${draft.clientActivityId}#${String(savedCount).padStart(8, '0')}`;
  return [main, ...(fresh.length ? [{ userId: key, readings: fresh }] : [])];
}

// Saves the draft and any readings after `savedCount`. Returns how many are now stored.
export async function saveRecording(draft, savedCount = 0) {
  const total = draft.readings.length;
  const records = toRecords(draft, savedCount);
  // Earlier readings were checked when they were saved, so check only the new ones.
  const fresh = draft.readings.slice(savedCount);
  validateRecording({ ...draft, readings: fresh, livePoints: fresh.flatMap(entry => entry.point || []) }, draft.userId);
  await transact('readwrite', store => { records.forEach(record => store.put(record)); });
  window.dispatchEvent(new Event('ft-recording-change'));
  return total;
}

export async function deleteRecording(userId, expectedId) {
  await transact('readwrite', store => {
    store.get(userId).onsuccess = event => {
      const draft = event.target.result;
      if (draft && (expectedId === undefined || draft.clientActivityId === expectedId)) {
        store.delete(userId);
        store.delete(chunkRange(userId));
      }
    };
  });
  window.dispatchEvent(new Event('ft-recording-change'));
}

// Hold this lock through recording, upload, and local cleanup. A second tab must
// not overwrite a route or submit an older upload snapshot while this tab owns it.
export function acquireRecordingLock(userId) {
  if (!navigator.locks) {
    return Promise.reject(new Error('This browser cannot safely coordinate recording tabs. Use an updated browser.'));
  }
  return new Promise((resolve, reject) => {
    navigator.locks.request(`fitterritory-recording:${userId}`, { ifAvailable: true }, lock => {
      if (!lock) {
        reject(new Error('This account is recording or saving in another tab. Close that recording tab, then retry.'));
        return;
      }
      return new Promise(release => resolve(release));
    }).catch(reject);
  });
}
