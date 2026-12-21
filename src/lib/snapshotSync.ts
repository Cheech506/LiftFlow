import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';
import type { ServerDataSummary, ServerSnapshot } from '@/lib/serverApi';
import { normalizeLiftFlowState, STORAGE_VERSION } from '@/storage/liftflowStorageCore';
import { hydrateLiftFlowProjection, projectLiftFlowState, projectionIdentity } from '@/storage/normalizedState';

export type SyncCheckpoint = { scope: string; revision: number; hash: string; localHash?: string };
export type SyncDecision = 'adopt' | 'push' | 'pull' | 'initialize' | 'choose' | 'conflict';
const CHECKPOINT_KEY = 'liftflow.sync-checkpoint.v1';

// Normalize identically on native and web, including after a device restart.
// A notification scheduled on one phone must not be copied to another device.
export function syncProjection(snapshot: LiftFlowStateSnapshot) {
  const normalized = normalizeLiftFlowState({ ...snapshot, version: STORAGE_VERSION });
  if (!normalized) throw new Error('Unable to normalize the workout data for synchronization.');
  if (normalized.activeWorkout) normalized.activeWorkout.restTimerNotificationId = undefined;
  return projectLiftFlowState(normalized);
}

export function snapshotHash(snapshot: LiftFlowStateSnapshot) {
  return projectionIdentity(syncProjection(snapshot));
}

export function decideSync(
  scope: string,
  localHash: string,
  remote: ServerDataSummary,
  checkpoint: SyncCheckpoint | null,
): SyncDecision {
  const linked = checkpoint?.scope === scope ? checkpoint : null;
  if (!remote.initialized) return linked ? 'conflict' : 'initialize';
  if (!remote.projectionHash || remote.storageVersion !== STORAGE_VERSION) return 'conflict';
  if (linked && remote.revision < linked.revision) return 'conflict';
  if (localHash === remote.projectionHash) return 'adopt';
  if (!linked) return 'choose';
  if (remote.revision === linked.revision && remote.projectionHash !== linked.hash) return 'conflict';
  const localChanged = localHash !== (linked.localHash ?? linked.hash);
  const serverChanged = remote.projectionHash !== linked.hash;
  if (localChanged && serverChanged) return 'conflict';
  if (localChanged) return 'push';
  if (serverChanged) return 'pull';
  return 'adopt';
}

export function verifyDownloadedSnapshot(snapshot: ServerSnapshot, ownerId: string): LiftFlowStateSnapshot {
  if (snapshot.ownerId !== ownerId || snapshot.storageVersion !== STORAGE_VERSION ||
      !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1 ||
      Object.values(snapshot.tables).reduce((count, rows) => count + rows.length, 0) !== snapshot.rowCount ||
      projectionIdentity(snapshot.tables) !== snapshot.projectionHash) {
    throw new Error('The downloaded snapshot failed verification. Local data was not replaced.');
  }
  const state = hydrateLiftFlowProjection(snapshot.tables);
  if (!state || projectionIdentity(projectLiftFlowState(state)) !== snapshot.projectionHash) {
    throw new Error('The server snapshot cannot be restored losslessly by this app. Local data was not replaced.');
  }
  // Legacy server snapshots may differ in optional/default fields from the
  // canonical projection. Keep separate local and remote checkpoint hashes.
  return state;
}

export function readSyncCheckpoint(): SyncCheckpoint | null {
  const raw = globalThis.localStorage?.getItem(CHECKPOINT_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as SyncCheckpoint;
    return typeof value.scope === 'string' && Number.isSafeInteger(value.revision) &&
      value.revision > 0 && /^[0-9a-f]{8,64}$/.test(value.hash) ? value : null;
  } catch {
    return null;
  }
}

export function saveSyncCheckpoint(checkpoint: SyncCheckpoint) {
  if (!globalThis.localStorage) throw new Error('Sync checkpoint storage is unavailable.');
  globalThis.localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(checkpoint));
}
