import assert from 'node:assert/strict';
import test from 'node:test';
import type { CompletedWorkout, LiftFlowStateSnapshot, WorkoutExercise, WorkoutSet } from '@/context/ActiveWorkoutContext';
import type { ExerciseDefinition } from '@/constants/exercises';
import { parseTargetRange, normalizeSetTargets, startPlannedSet, targetsFromPlanNotes, targetResult } from '@/lib/setTargets';
import { applyPreviousPerformance } from '@/lib/previousPerformance';
import { roleProgressHistory } from '@/lib/roleProgress';
import { buildLiftFlowBackup, buildWorkoutHistoryCsv } from '@/lib/exportData';
import { normalizeLiftFlowState, parseLiftFlowBackup } from '@/storage/liftflowStorageCore';
import { snapshotHash, syncProjection, verifyDownloadedSnapshot } from '@/lib/snapshotSync';
import { projectionIdentity } from '@/storage/normalizedState';
import { buildSavedTemplate } from '@/lib/workoutPlanning';

const definition: ExerciseDefinition = { id: 'bench', name: 'Bench Press', primaryMuscle: 'Chest', equipment: 'Barbell', detail: 'Chest · Barbell', exerciseType: 'Weight & Reps' };
const set = (id: string, fields: Partial<WorkoutSet> = {}): WorkoutSet => ({ id, setType: 'normal', completed: true, weight: 225, reps: 5, ...fields });
const exercise = (sets: WorkoutSet[], notes = ''): WorkoutExercise => ({ id: 'bench-exercise', exerciseDefinitionId: definition.id, name: definition.name, exerciseType: definition.exerciseType, sets, notes });
const workout = (id: string, at: number, sets: WorkoutSet[]): CompletedWorkout => ({ id, name: 'Upper', startedAt: at, completedAt: at + 1000, exercises: [exercise(sets)] });

test('validates rep and effort target ranges, including zero RIR', () => {
  assert.deepEqual(parseTargetRange(' 4–8 ', 'reps').value, [4, 8]);
  assert.deepEqual(parseTargetRange('0', 'rir').value, [0, 0]);
  for (const input of ['0', '8-4', '4.5', 'NaN', '1e3', '1-1001']) assert.equal(parseTargetRange(input, 'reps').valid, false);
  assert.equal(parseTargetRange('1-11', 'rir').valid, false);
  assert.equal(parseTargetRange('8-9', 'rpe').valid, false);
  assert.deepEqual(normalizeSetTargets({ reps: [5, 8], rir: [1, 2], rpe: 9 }), { reps: [5, 8], rir: [1, 2] });
  assert.equal(normalizeSetTargets({ reps: [4, 8] }, false), undefined);
});

test('starting a template separates targets and actual effort, and repeating history never invents a target', () => {
  const planned = set('t', { rir: 2, previousRir: 1, previousWeight: 200, setRole: 'top' });
  const started = startPlannedSet(planned, 'new', true);
  assert.deepEqual(started.targets, { rir: [2, 2] });
  assert.equal(started.rir, undefined);
  assert.equal(started.previousRir, undefined);
  assert.equal(started.completed, false);
  assert.equal(started.setRole, 'top');
  assert.equal(started.weight, planned.weight);
  assert.equal(startPlannedSet(planned, 'repeat', false).targets, undefined);
});

test('previous performance matches warmups, top sets and back-offs independently, without copying logged effort', () => {
  const planned = exercise([set('warm', { setType: 'warmup' }), set('top', { setRole: 'top', weight: 230, targets: { reps: [4, 6] } }), set('back1', { setRole: 'backoff' }), set('back2', { setRole: 'backoff' })]);
  const roleHistory = workout('earlier', 1000, [set('h-warm', { setType: 'warmup', weight: 135 }), set('h-top', { setRole: 'top', weight: 220, rir: 2 }), set('h-back', { setRole: 'backoff', weight: 195 }), set('incomplete', { setRole: 'backoff', completed: false, weight: 200 })]);
  const later = workout('later', 2000, [set('legacy', { weight: 205 })]);
  const [result] = applyPreviousPerformance([planned], [later, roleHistory]);
  assert.deepEqual(result.sets.map(s => s.previousWeight), [135, 220, 195, undefined]);
  assert.equal(result.sets[1].weight, 230);
  assert.equal(result.sets[1].rir, undefined);
  assert.equal(result.sets[1].previousRir, 2);
  assert.equal(result.sets[1].previousMatch, 'role');
  assert.equal(result.sets[1].previousAt, 1000);
});

test('new role templates use only clearly labeled unclassified working-set history as a fallback', () => {
  const [result] = applyPreviousPerformance([exercise([set('w', { setType: 'warmup' }), set('t', { setRole: 'top' }), set('b', { setRole: 'backoff' })])],
    [workout('old', 1000, [set('hw', { setType: 'warmup', weight: 100 }), set('ht', { weight: 225 }), set('hb', { weight: 195 })])]);
  assert.deepEqual(result.sets.map(s => s.previousWeight), [100, 225, 195]);
  assert.equal(result.sets[1].previousMatch, 'unclassified');
});

test('convert existing imported notes only on request and exact matching set count, without changing weights, IDs or notes', () => {
  const notes = 'Top set: 1 × 4–6 reps @ 1 RIR\nBack-off sets: 2 × 8–10 reps @ 2–3 RIR\n\nMy note';
  const existing = exercise([set('one', { weight: 250, reps: 5 }), set('two', { weight: 205 }), set('three', { weight: 200 })], notes);
  const converted = targetsFromPlanNotes(existing);
  assert.ok(converted);
  assert.deepEqual(converted.map(s => s.setRole), ['top', 'backoff', 'backoff']);
  assert.deepEqual(converted.map(s => s.weight), [250, 205, 200]);
  assert.deepEqual(converted.map(s => s.id), ['one', 'two', 'three']);
  assert.deepEqual(converted[1].targets, { reps: [8, 10], rir: [2, 3] });
  assert.equal(existing.sets[0].targets, undefined);
  assert.equal(existing.notes, notes);
  assert.equal(targetsFromPlanNotes({ ...existing, sets: existing.sets.slice(0, 2) }), undefined);
  assert.equal(targetsFromPlanNotes({ ...existing, sets: converted }), undefined);
});

test('progress compares explicitly completed role sets to the preceding tagged session, skipping untagged and incomplete items', () => {
  const records = [workout('a', 1000, [set('a1', { setRole: 'top', weight: 225 }), set('a2', { setRole: 'backoff', weight: 180 })]), workout('b', 2000, [set('b1', { weight: 300 })]), workout('c', 3000, [set('c1', { setRole: 'top', weight: 230 }), set('c2', { setRole: 'backoff', completed: false })])];
  const history = roleProgressHistory(definition, records, 'top');
  assert.equal(history.length, 2);
  assert.equal(history[0].sets[0].previous?.weight, 225);
  assert.equal(roleProgressHistory(definition, records, 'backoff').length, 1);
  assert.equal(targetResult(set('result', { targets: { reps: [4, 6] } })), 'Rep target met');
});

test('targets, role, prior effort and actual effort survive full JSON and backend snapshot round trips', () => {
  const planned = exercise([set('plan-set', { setRole: 'top', targets: { reps: [4, 6], rir: [1, 2] }, completed: false })]);
  const template = buildSavedTemplate('template', { name: 'Upper', folder: '', exercises: [planned] }, [])!;
  const raw: LiftFlowStateSnapshot = { exercises: [definition], folders: [], templates: [template], completedWorkouts: [workout('logged', Date.now(), [set('completed', { setRole: 'top', rir: 1, targets: { reps: [4, 6], rir: [1, 2] }, previousRir: 2, previousAt: 1000, previousMatch: 'role', previousWeight: 220 })])], activeWorkout: null, incompleteWorkouts: [], deletedWorkouts: [], restTimerSettings: { defaultSeconds: 120, autoStart: true, vibrationEnabled: true, notificationsEnabled: false }, preferences: { weightUnit: 'lb', distanceUnit: 'mi', weeklyWorkoutGoal: 4, preferredEffort: 'rir' } };
  const snapshot = normalizeLiftFlowState({ ...raw, version: 12 })!;
  assert.ok(snapshot);
  const restored = parseLiftFlowBackup(buildLiftFlowBackup(snapshot));
  assert.equal(snapshotHash(restored), snapshotHash(snapshot));
  const tables = syncProjection(snapshot);
  const hash = projectionIdentity(tables);
  const remote = verifyDownloadedSnapshot({ ownerId: 'owner', revision: 1, storageVersion: 12, projectionHash: hash, updatedAt: new Date().toISOString(), rowCount: Object.values(tables).reduce((sum, rows) => sum + rows.length, 0), counts: { preferences: 1, exercises: 1, folders: 0, templates: 1, sessions: 1, workoutExercises: 2, workoutSets: 2 }, tables }, 'owner');
  assert.equal(snapshotHash(remote), hash);
  assert.deepEqual(remote.templates[0].exercises[0].sets[0].targets, { reps: [4, 6], rir: [1, 2] });
  assert.equal(remote.completedWorkouts[0].exercises[0].sets[0].previousRir, 2);
  assert.equal(remote.completedWorkouts[0].exercises[0].sets[0].rir, 1);
  assert.match(buildWorkoutHistoryCsv(restored), /"Set Role","Target Reps","Target RIR"/);
});
