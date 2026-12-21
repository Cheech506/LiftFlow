import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';
import { parseLiftFlowBackup, parseStoredState, STORAGE_VERSION, type PersistedLiftFlowState } from './liftflowStorageCore';

const STORAGE_KEY = 'liftflow.local-state';
const BACKUP_STORAGE_KEY = 'liftflow.local-state.backup';
const SAFETY_STORAGE_KEY = 'liftflow.local-state.safety';
const STORE = 'snapshots';
let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new Error('Persistent browser storage is unavailable. Enable IndexedDB.'));
        return;
      }
      const request = indexedDB.open('liftflow-web-cache', 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Unable to open browser data.'));
      request.onblocked = () => reject(new Error('Close other LiftFlow tabs and try again.'));
    });
    databasePromise.catch(() => { databasePromise = null; });
  }
  return databasePromise;
}

function complete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Browser storage transaction aborted.'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Browser storage transaction failed.'));
  });
}

function read(store: IDBObjectStore, key: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const request = store.get(key);
    request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : null);
    request.onerror = () => reject(request.error);
  });
}

function serialize(state: LiftFlowStateSnapshot) {
  const payload: PersistedLiftFlowState = { version: STORAGE_VERSION, app: 'LiftFlow', ...state };
  return JSON.stringify(payload);
}

export async function loadLiftFlowState(): Promise<PersistedLiftFlowState | null> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, 'readonly');
  const store = transaction.objectStore(STORE);
  const [primary, backup] = await Promise.all([read(store, STORAGE_KEY), read(store, BACKUP_STORAGE_KEY)]);
  if (primary || backup) {
    const parsed = parseStoredState(primary) ?? parseStoredState(backup);
    if (!parsed) throw new Error('Browser workout data could not be read; no data was overwritten.');
    return parsed;
  }
  // Migrate the old same-origin web cache. Leave the old copy untouched.
  const legacyPrimary = globalThis.localStorage?.getItem(STORAGE_KEY) ?? null;
  const legacyBackup = globalThis.localStorage?.getItem(BACKUP_STORAGE_KEY) ?? null;
  const legacy = parseStoredState(legacyPrimary) ?? parseStoredState(legacyBackup);
  if (legacy) await saveLiftFlowState(legacy);
  else if (legacyPrimary || legacyBackup) throw new Error('Legacy browser workout data could not be read.');
  return legacy;
}

export async function saveLiftFlowState(state: LiftFlowStateSnapshot): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, 'readwrite');
  const done = complete(transaction);
  const store = transaction.objectStore(STORE);
  // Keep the read and writes in the same transaction, without awaiting across
  // IndexedDB callbacks (important for Safari's transaction lifetime).
  const request = store.get(STORAGE_KEY);
  request.onsuccess = () => {
    if (typeof request.result === 'string') store.put(request.result, BACKUP_STORAGE_KEY);
    store.put(serialize(state), STORAGE_KEY);
  };
  await done;
}

export async function saveLiftFlowSafetyBackup(state: LiftFlowStateSnapshot): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, 'readwrite');
  const done = complete(transaction);
  transaction.objectStore(STORE).put(serialize(state), SAFETY_STORAGE_KEY);
  await done;
}

export async function clearLiftFlowState(): Promise<void> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, 'readwrite');
  const done = complete(transaction);
  transaction.objectStore(STORE).clear();
  await done;
  globalThis.localStorage?.removeItem(STORAGE_KEY);
  globalThis.localStorage?.removeItem(BACKUP_STORAGE_KEY);
}

export { parseLiftFlowBackup, type PersistedLiftFlowState };
