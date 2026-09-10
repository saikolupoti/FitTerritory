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
const validId = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export function validateRecording(draft, userId) {
  if (!draft || draft.version !== 1 || draft.userId !== userId || !validId(draft.clientActivityId) ||
      ![0, 1].includes(draft.activityType) || !['live', 'draw'].includes(draft.source) ||
      !Number.isFinite(draft.startedAt) || draft.startedAt <= 0 ||
      !Number.isFinite(draft.updatedAt) || draft.updatedAt < draft.startedAt ||
      !Number.isFinite(draft.elapsedSeconds) || draft.elapsedSeconds < 0 ||
      !Array.isArray(draft.livePoints) || !draft.livePoints.every(point => validPoint(point) && validTimestamp(point.ts)) ||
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
  const draft = await transact('readonly', (store, done) => {
    store.get(userId).onsuccess = event => done(event.target.result);
  });
  return draft === undefined ? null : validateRecording(draft, userId);
}

export async function saveRecording(draft) {
  validateRecording(draft, draft.userId);
  await transact('readwrite', store => { store.put(draft); });
  window.dispatchEvent(new Event('ft-recording-change'));
}

export async function deleteRecording(userId, expectedId) {
  await transact('readwrite', store => {
    store.get(userId).onsuccess = event => {
      const draft = event.target.result;
      if (draft && (expectedId === undefined || draft.clientActivityId === expectedId)) store.delete(userId);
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
