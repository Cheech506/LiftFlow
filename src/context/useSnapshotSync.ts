import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';
import { useServerConnection } from '@/context/ServerConnectionContext';
import { getServerDataSummary, getServerSnapshot, replaceServerSnapshot, ServerApiError } from '@/lib/serverApi';
import { decideSync, readSyncCheckpoint, saveSyncCheckpoint, snapshotHash, syncProjection, verifyDownloadedSnapshot, type SyncCheckpoint } from '@/lib/snapshotSync';
import { projectionIdentity } from '@/storage/normalizedState';
import { saveLiftFlowSafetyBackup, saveLiftFlowState } from '@/storage/liftflowStorage';

export type SyncStatus = 'unlinked' | 'initialize' | 'choose' | 'syncing' | 'synced' | 'pending' | 'offline' | 'conflict' | 'error';
export type SyncAction = 'check' | 'initialize' | 'download';
export type SyncState = { status: SyncStatus; detail: string; revision?: number };

const POLL_MS = 15_000;
const initialState: SyncState = { status: 'unlinked', detail: 'Check the server to link workout data.' };

export function useSnapshotSync(
  snapshot: LiftFlowStateSnapshot,
  ready: boolean,
  applyRemote: (snapshot: LiftFlowStateSnapshot, expectedHash: string, stillCurrent: () => boolean) => Promise<boolean>,
) {
  const { session, connectionStatus, checkConnection } = useServerConnection();
  const scope = session ? `${session.serverInfo.serverId}:${session.owner.id}` : '';
  const latest = useRef({ snapshot, ready, session, scope, connectionStatus, checkConnection, applyRemote });
  latest.current = { snapshot, ready, session, scope, connectionStatus, checkConnection, applyRemote };
  const checkpoint = useRef<SyncCheckpoint | null>(null);
  const loadedCheckpoint = useRef(false);
  const running = useRef(false);
  const [syncState, setSyncState] = useState<SyncState>(initialState);

  const sync = useCallback(async (action: SyncAction = 'check') => {
    const context = latest.current;
    if (!context.ready || !context.session) return;
    if (running.current) {
      if (action !== 'check') throw new Error('A sync check is already running. Try again in a moment.');
      return;
    }
    running.current = true;
    const { session: current, scope: currentScope } = context;
    const stillCurrent = () => latest.current.scope === currentScope &&
      latest.current.session?.accessToken === current.accessToken;
    const publish = (value: SyncState) => { if (stillCurrent()) setSyncState(value); };
    const remember = (revision: number, hash: string, localHash = hash) => {
      const next = { scope: currentScope, revision, hash, localHash };
      saveSyncCheckpoint(next);
      checkpoint.current = next;
      publish({ status: 'synced', detail: 'Workout data is synchronized with PostgreSQL.', revision });
    };

    try {
      if (!loadedCheckpoint.current) {
        checkpoint.current = readSyncCheckpoint();
        loadedCheckpoint.current = true;
      }
      if (context.connectionStatus !== 'connected' || Date.parse(current.accessExpiresAt) < Date.now() + 60_000) {
        publish({ status: 'offline', detail: 'Local workouts are safe. Reconnecting to the server…' });
        await context.checkConnection();
        return;
      }
      if (!current.serverInfo.capabilities.sync) {
        publish({ status: 'unlinked', detail: 'Upgrade the LiftFlow server before linking workout data.' });
        return;
      }

      const remote = await getServerDataSummary(current.serverUrl, current.accessToken);
      if (!stillCurrent()) return;
      const local = latest.current.snapshot;
      const projection = syncProjection(local);
      const hash = projectionIdentity(projection);
      const decision = decideSync(currentScope, hash, remote, checkpoint.current);

      if (action === 'initialize' && remote.initialized) {
        publish({ status: 'conflict', detail: 'The server is not a new empty destination. No data was uploaded.' });
        return;
      }
      if (action === 'download' && !remote.initialized) {
        publish({ status: 'initialize', detail: 'No server data exists to download.' });
        return;
      }
      if (action === 'check') {
        if (decision === 'adopt') {
          remember(remote.revision, remote.projectionHash ?? hash, hash);
          return;
        }
        if (decision === 'initialize' || !remote.initialized) {
          publish({ status: 'initialize', detail: 'Server is empty. Only initialize from the device with your latest workout history.' });
          return;
        }
        if (decision === 'choose') {
          publish({ status: 'choose', detail: 'Server has data. Export any local history before choosing Use server data.' });
          return;
        }
        if (decision === 'conflict') {
          publish({ status: 'conflict', detail: 'Local and server data differ or the server was restored. Nothing was overwritten. Export a backup before resolving.' });
          return;
        }
      }

      publish({ status: 'syncing', detail: 'Synchronizing workouts…' });
      if (action === 'initialize' || (action === 'check' && decision === 'push')) {
        if (action === 'initialize') await saveLiftFlowSafetyBackup(local);
        // First persist the local copy. Never let an upload replace the only copy.
        await saveLiftFlowState(local);
        if (!stillCurrent() || snapshotHash(latest.current.snapshot) !== hash) {
          publish({ status: 'pending', detail: 'New local changes are waiting to sync.' });
          return;
        }
        const result = await replaceServerSnapshot(current.serverUrl, current.accessToken, projection, remote.revision);
        if (!stillCurrent()) return;
        if (result.ownerId !== current.owner.id || result.projectionHash !== hash ||
            result.revision !== remote.revision + 1) {
          throw new Error('The server did not confirm the expected snapshot. Your local copy is retained.');
        }
        // Confirm the initialized data can be read back before linking the first device.
        if (action === 'initialize') {
          const stored = await getServerSnapshot(current.serverUrl, current.accessToken);
          verifyDownloadedSnapshot(stored, current.owner.id);
          if (stored.revision !== result.revision || stored.projectionHash !== hash) {
            throw new Error('Server data changed during initialization; check synchronization again.');
          }
        }
        if (!stillCurrent()) return;
        remember(result.revision, hash);
        if (snapshotHash(latest.current.snapshot) !== hash) publish({ status: 'pending', detail: 'New local changes are waiting to sync.', revision: result.revision });
      } else if (action === 'download' || decision === 'pull') {
        const downloaded = await getServerSnapshot(current.serverUrl, current.accessToken);
        const state = verifyDownloadedSnapshot(downloaded, current.owner.id);
        if (!stillCurrent()) return;
        if (downloaded.revision < remote.revision) throw new Error('Server revision changed unexpectedly.');
        const applied = await latest.current.applyRemote(state, hash, stillCurrent);
        if (!applied || !stillCurrent()) {
          publish({ status: 'pending', detail: 'Local changes occurred while downloading. Check again before replacing data.' });
          return;
        }
        remember(downloaded.revision, downloaded.projectionHash, snapshotHash(state));
      }
    } catch (error) {
      if (!stillCurrent()) return;
      if (error instanceof ServerApiError && error.status === 401) {
        publish({ status: 'offline', detail: 'Refreshing your server login. Local data is retained.' });
        await context.checkConnection();
      } else if (error instanceof ServerApiError && error.status === 409) {
        publish({ status: 'conflict', detail: 'Server data changed. Your local copy was retained; check sync before resolving.' });
      } else {
        publish({
          status: error instanceof ServerApiError && error.status === null ? 'offline' : 'error',
          detail: error instanceof Error ? error.message : 'Unable to synchronize; your local copy is retained.',
        });
      }
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    if (!scope || !ready) return;
    const timer = setTimeout(() => { void sync(); }, 750);
    return () => clearTimeout(timer);
  }, [scope, ready, snapshot, session?.accessToken, sync]);

  useEffect(() => {
    if (!scope) {
      setSyncState(initialState);
      return;
    }
    const timer = setInterval(() => { void sync(); }, POLL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [scope, sync]);

  return { syncState, sync };
}
