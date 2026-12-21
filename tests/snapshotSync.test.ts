import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';
import type { ServerDataSummary, ServerSnapshot } from '@/lib/serverApi';
import { decideSync, snapshotHash, syncProjection, verifyDownloadedSnapshot } from '@/lib/snapshotSync';
import { projectLiftFlowState, projectionIdentity } from '@/storage/normalizedState';
import { normalizeLiftFlowState, STORAGE_VERSION } from '@/storage/liftflowStorageCore';

const counts = { preferences: 1, exercises: 1, folders: 0, templates: 0, sessions: 1, workoutExercises: 1, workoutSets: 1 };
const scope = 'server-1:owner-1';
const checkpoint = { scope, revision: 8, hash: 'aaaaaaaa' };
function summary(revision: number, hash: string | null): ServerDataSummary {
  return { initialized: hash !== null, revision, projectionHash: hash, storageVersion: hash ? STORAGE_VERSION : null, updatedAt: null, rowCount: 5, counts };
}

test('requires deliberate initialization or adoption of an existing server', () => {
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(0, null), null), 'initialize');
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(2, 'aaaaaaaa'), null), 'choose');
  assert.equal(decideSync('another:owner', 'bbbbbbbb', summary(2, 'aaaaaaaa'), checkpoint), 'choose');
});

test('synchronizes only the changed side and accepts an acknowledged upload', () => {
  assert.equal(decideSync(scope, 'aaaaaaaa', summary(8, 'aaaaaaaa'), checkpoint), 'adopt');
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(8, 'aaaaaaaa'), checkpoint), 'push');
  assert.equal(decideSync(scope, 'aaaaaaaa', summary(9, 'bbbbbbbb'), checkpoint), 'pull');
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(9, 'bbbbbbbb'), checkpoint), 'adopt');
});

test('preserves both sides of divergent offline changes and server rollback', () => {
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(9, 'cccccccc'), checkpoint), 'conflict');
  assert.equal(decideSync(scope, 'aaaaaaaa', summary(7, 'aaaaaaaa'), checkpoint), 'conflict');
  assert.equal(decideSync(scope, 'aaaaaaaa', summary(0, null), checkpoint), 'conflict');
  assert.equal(decideSync(scope, 'aaaaaaaa', summary(8, 'bbbbbbbb'), checkpoint), 'conflict');
});

test('legacy server hash and canonical device hash can differ without a false upload', () => {
  const legacy = { scope, revision: 8, hash: 'aaaaaaaa', localHash: 'bbbbbbbb' };
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(8, 'aaaaaaaa'), legacy), 'adopt');
  assert.equal(decideSync(scope, 'cccccccc', summary(8, 'aaaaaaaa'), legacy), 'push');
  assert.equal(decideSync(scope, 'bbbbbbbb', summary(9, 'cccccccc'), legacy), 'pull');
});

const fixture: LiftFlowStateSnapshot = {
  exercises: [{ id: 'bench', name: 'Bench Press', detail: 'Barbell', primaryMuscle: 'Chest', equipment: 'Barbell', exerciseType: 'Weight & Reps' }],
  folders: [], templates: [], incompleteWorkouts: [], deletedWorkouts: [],
  completedWorkouts: [{ id: 'workout', name: 'Upper', startedAt: 1000, completedAt: 2000, exercises: [{ id: 'bench-exercise', exerciseDefinitionId: 'bench', name: 'Bench Press', exerciseType: 'Weight & Reps', sets: [{ id: 'set', weight: 225, reps: 7, rir: 1, completed: true }] }] }],
  activeWorkout: null,
  restTimerSettings: { defaultSeconds: 120, autoStart: true, vibrationEnabled: true, notificationsEnabled: false },
  preferences: { weeklyWorkoutGoal: 3, weightUnit: 'lb', distanceUnit: 'mi', preferredEffort: 'rir' },
};

function download(tables = syncProjection(fixture)): ServerSnapshot {
  return { ownerId: 'owner-1', revision: 9, storageVersion: STORAGE_VERSION, projectionHash: projectionIdentity(tables), updatedAt: new Date().toISOString(), rowCount: 5, counts, tables };
}

test('verified download keeps history and PR metrics and stays stable on a restart', () => {
  const stored = download();
  const local = verifyDownloadedSnapshot(stored, 'owner-1');
  assert.equal(local.completedWorkouts[0].exercises[0].sets[0].weight, 225);
  assert.equal(local.completedWorkouts[0].exercises[0].sets[0].rir, 1);
  const reloaded = normalizeLiftFlowState({ version: STORAGE_VERSION, ...local });
  assert.ok(reloaded);
  assert.equal(snapshotHash(reloaded), stored.projectionHash);
});

test('legacy normalized rows remain importable, but corrupt/wrong-owner rows are rejected', () => {
  const legacy = download(projectLiftFlowState(fixture));
  assert.equal(verifyDownloadedSnapshot(legacy, 'owner-1').completedWorkouts.length, 1);
  assert.throws(() => verifyDownloadedSnapshot(legacy, 'other'));
  assert.throws(() => verifyDownloadedSnapshot({ ...legacy, projectionHash: 'deadbeef' }, 'owner-1'));
});
