import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiftFlowStateSnapshot, WorkoutExercise } from '@/context/ActiveWorkoutContext';
import { exerciseLibrary } from '@/constants/exercises';
import { backupManifest } from '@/lib/backupManifest';
import { buildLiftFlowBackup } from '@/lib/exportData';
import { buildExerciseProgress, buildExercisePrTimeline } from '@/lib/exerciseProgress';
import { snapshotHash } from '@/lib/snapshotSync';
import { prepareWorkoutPlanImport } from '@/lib/workoutPlanImport';
import { normalizeLiftFlowState, parseLiftFlowBackup, STORAGE_VERSION, RECENTLY_DELETED_RETENTION_MS } from '@/storage/liftflowStorageCore';

const definition = exerciseLibrary[0];
function fixture(): LiftFlowStateSnapshot {
  const at = Date.now() - 60_000;
  const exercise = (id: string, completed: boolean): WorkoutExercise => ({
    id, name: definition.name, exerciseDefinitionId: definition.id, exerciseType: definition.exerciseType,
    restSeconds: 180, notes: 'Pause at chest', sets: [
      { id: id + '-warmup', reps: 5, weight: 135, setType: 'warmup', completed },
      { id: id + '-work', reps: 7, weight: 225, previousWeight: 220, previousReps: 6, rir: 1, rpe: 9, setType: 'normal', completed },
    ],
  });
  const session = (id: string, completed: boolean) => ({ id, name: 'Upper', sourceTemplateId: 'template', startedAt: at - 3_600_000, notes: 'Session notes', exercises: [exercise(id + '-exercise', completed)] });
  const state = normalizeLiftFlowState({
    version: STORAGE_VERSION,
    exercises: [...exerciseLibrary, { ...definition, id: 'custom', name: 'Custom exercise', isCustom: true, archived: true, instructions: 'Custom instructions', previousNames: ['Old name'] }],
    folders: [{ id: 'folder', name: 'Old program', archived: true }],
    templates: [{ id: 'template', name: 'Upper', folder: 'Old program', exercises: [exercise('template-exercise', false)] }],
    activeWorkout: { ...session('active', false), restTimerPausedSeconds: 80, restTimerDurationSeconds: 180 },
    incompleteWorkouts: [{ ...session('paused', true), savedAt: at }],
    completedWorkouts: [{ ...session('history', true), completedAt: at, sourceFolder: 'Old program', importSource: 'strong', importBatchId: 'batch', importFingerprint: 'fingerprint', importedAt: at }],
    deletedWorkouts: [{ ...session('deleted', true), completedAt: at, deletedAt: at }],
    restTimerSettings: { defaultSeconds: 180, notificationsEnabled: true, vibrationEnabled: false, autoStart: false },
    preferences: { weeklyWorkoutGoal: 4, preferredEffort: 'rir', weightUnit: 'lb', distanceUnit: 'km' },
  });
  assert.ok(state);
  return state;
}
function planText() {
  return JSON.stringify({ app: 'LiftFlow', kind: 'workout-plan', version: 1, plan: {
    name: '12 Week Year', notes: 'Deload week 4', workouts: [{ name: 'Upper A', exercises: [
      { name: 'Barbell Bench Press', aliases: ['Bench Press'], primaryMuscle: 'Chest', equipment: 'Barbell', exerciseType: 'Weight & Reps',
        groups: [{ count: 1, reps: [3, 6], rir: [1, 3], label: 'Top set' }, { count: 2, reps: [3, 6], rir: [1, 3], label: 'Back-off' }] },
      { name: 'New Cable Row', primaryMuscle: 'Back', equipment: 'Cable', exerciseType: 'Weight & Reps', groups: [{ count: 3, reps: [8, 12], rir: [2, 2] }] },
    ] }] } });
}

test('full JSON round-trip preserves every training category, PRs, progress and IDs', () => {
  const before = fixture();
  const text = buildLiftFlowBackup(before);
  const raw = JSON.parse(text);
  assert.equal(raw.kind, 'full-backup');
  assert.deepEqual(raw.manifest, backupManifest(before));
  assert.equal(raw.manifest.history.sets, 2);
  assert.equal(raw.manifest.recentlyDeleted.workouts, 1);
  const after = parseLiftFlowBackup(text);
  assert.equal(snapshotHash(before), snapshotHash(after));
  assert.deepEqual(after.exercises, before.exercises);
  assert.deepEqual(after.templates, before.templates);
  assert.deepEqual(after.activeWorkout, before.activeWorkout);
  assert.deepEqual(after.incompleteWorkouts, before.incompleteWorkouts);
  assert.deepEqual(after.completedWorkouts, before.completedWorkouts);
  assert.deepEqual(after.deletedWorkouts, before.deletedWorkouts);
  assert.deepEqual(after.preferences, before.preferences);
  assert.deepEqual(after.restTimerSettings, before.restTimerSettings);
  assert.deepEqual(buildExerciseProgress(definition, after.completedWorkouts), buildExerciseProgress(definition, before.completedWorkouts));
  assert.deepEqual(buildExercisePrTimeline(definition, after.completedWorkouts), buildExercisePrTimeline(definition, before.completedWorkouts));
});

test('backup rejects partial current files, record loss and plan-only files', () => {
  const raw = JSON.parse(buildLiftFlowBackup(fixture()));
  delete raw.deletedWorkouts;
  assert.throws(() => parseLiftFlowBackup(JSON.stringify(raw)), /Incomplete/);
  const truncated = JSON.parse(buildLiftFlowBackup(fixture()));
  truncated.completedWorkouts[0].exercises[0].sets.pop();
  assert.throws(() => parseLiftFlowBackup(JSON.stringify(truncated)), /manifest/);
  const malformed = JSON.parse(buildLiftFlowBackup(fixture()));
  malformed.completedWorkouts[0].completedAt = null;
  assert.throws(() => parseLiftFlowBackup(JSON.stringify(malformed)), /corruption check/);
  const changedWeight = JSON.parse(buildLiftFlowBackup(fixture()));
  changedWeight.completedWorkouts[0].exercises[0].sets[1].weight = 999;
  assert.throws(() => parseLiftFlowBackup(JSON.stringify(changedWeight)), /corruption check/);
  assert.throws(() => parseLiftFlowBackup(planText()), /workout plan/);
});

test('legacy complete v12 backups and older versions still restore; expired trash follows retention', () => {
  const raw = JSON.parse(buildLiftFlowBackup(fixture()));
  delete raw.kind;
  delete raw.manifest;
  assert.equal(parseLiftFlowBackup(JSON.stringify(raw)).completedWorkouts.length, 1);
  const expired = fixture();
  expired.deletedWorkouts[0].deletedAt = Date.now() - RECENTLY_DELETED_RETENTION_MS - 10_000;
  assert.equal(parseLiftFlowBackup(buildLiftFlowBackup(expired)).deletedWorkouts.length, 0);
  assert.equal(parseLiftFlowBackup(JSON.stringify({ version: 9, templates: [], completedWorkouts: [] })).version, STORAGE_VERSION);
});

test('plan import adds reusable routines, matches existing exercise history and leaves all other data intact', () => {
  const before = fixture();
  const plan = prepareWorkoutPlanImport(planText(), before);
  assert.equal(plan.addedRoutines, 1);
  assert.equal(plan.addedExercises, 1);
  assert.equal(plan.plannedSets, 6);
  const after = plan.nextState;
  const routine = after.templates.at(-1)!;
  assert.equal(routine.exercises[0].exerciseDefinitionId, definition.id);
  assert.match(routine.exercises[0].notes!, /Top set: 1 × 3–6 reps @ 1–3 RIR/);
  assert.match(routine.exercises[0].notes!, /Deload week 4/);
  assert.ok(routine.exercises.flatMap((e) => e.sets).every((s) => !s.completed && s.weight === undefined && s.rir === undefined));
  for (const key of ['activeWorkout','incompleteWorkouts','completedWorkouts','deletedWorkouts','restTimerSettings','preferences'] as const) {
    assert.equal(after[key], before[key]);
  }
  assert.deepEqual(after.templates.slice(0, before.templates.length), before.templates);
  assert.deepEqual(after.exercises.slice(0, before.exercises.length), before.exercises);
  const repeat = prepareWorkoutPlanImport(planText(), after);
  assert.equal(repeat.addedRoutines, 0);
  assert.equal(repeat.skippedRoutines, 1);
  assert.equal(snapshotHash(repeat.nextState), snapshotHash(after));
  assert.equal(snapshotHash(parseLiftFlowBackup(buildLiftFlowBackup(after))), snapshotHash(after));
});

test('plan import rejects malformed set targets and full-restore files', () => {
  const raw = JSON.parse(planText());
  raw.plan.workouts[0].exercises[0].groups[0].reps = [10, 3];
  assert.throws(() => prepareWorkoutPlanImport(JSON.stringify(raw), fixture()), /rep target/);
  assert.throws(() => prepareWorkoutPlanImport(buildLiftFlowBackup(fixture()), fixture()), /workout-plan/);
});
