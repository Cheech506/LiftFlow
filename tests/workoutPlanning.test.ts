import assert from 'node:assert/strict';
import test from 'node:test';
import type { CompletedWorkout, LiftFlowStateSnapshot } from '../src/context/ActiveWorkoutContext';
import type { ExerciseDefinition } from '../src/constants/exercises';
import { buildSavedTemplate, getWeekRoutineIds, makePlannedExercise, parseWorkoutNumber } from '../src/lib/workoutPlanning';
import { syncProjection, snapshotHash, verifyDownloadedSnapshot } from '../src/lib/snapshotSync';
import { projectionIdentity } from '../src/storage/normalizedState';
import { STORAGE_VERSION } from '../src/storage/liftflowStorageCore';

const bench: ExerciseDefinition = { id: 'bench', name: 'Bench Press', primaryMuscle: 'Chest', equipment: 'Barbell', detail: 'Chest · Barbell', exerciseType: 'Weight & Reps', defaultWeight: 225, defaultReps: 6, defaultRestSeconds: 180 };
const cardio: ExerciseDefinition = { id: 'run', name: 'Treadmill', primaryMuscle: 'Other', equipment: 'Machine', detail: 'Cardio', exerciseType: 'Distance & Duration', defaultDurationSeconds: 300, defaultDistance: 0.5 };
const folder = { id: 'plan', name: 'Upper / Lower' };

test('workout builder creates mixed tracking types with independent planned sets and rest defaults', () => {
  const a = makePlannedExercise(bench, 120, 4);
  const b = makePlannedExercise(cardio, 90, 2);
  assert.equal(a.sets.length, 4);
  assert.equal(a.sets[0].weight, 225);
  assert.equal(a.sets[0].reps, 6);
  assert.equal(a.restSeconds, 180);
  assert.equal(b.sets[0].distance, 0.5);
  assert.equal(b.sets[0].durationSeconds, 300);
  assert.equal(b.sets[0].weight, undefined);
  assert.equal(b.restSeconds, 90);
  assert.equal(new Set([...a.sets, ...b.sets].map((set) => set.id)).size, 6);
  assert.ok([...a.sets, ...b.sets].every((set) => !set.completed));
});

test('saving a completed draft preserves planned targets, notes, order and superset links without previous session data', () => {
  const a = makePlannedExercise(bench, 120, 2);
  const b = makePlannedExercise(cardio, 90, 1);
  a.notes = 'Pause at the bottom';
  a.supersetId = b.supersetId = 'pair';
  a.sets[1] = { ...a.sets[1], weight: 230, reps: 5, rir: 1, setType: 'amrap', previousWeight: 220, completed: true };
  const template = buildSavedTemplate('upper', { name: ' Upper A ', folder: 'upper / lower', exercises: [a, b] }, [folder]);
  assert.ok(template);
  assert.equal(template.id, 'upper');
  assert.equal(template.name, 'Upper A');
  assert.equal(template.folder, folder.name);
  assert.equal(template.detail, '2 exercises · 3 planned sets');
  assert.equal(template.exercises[0].notes, a.notes);
  assert.equal(template.exercises[0].sets[1].id, a.sets[1].id);
  assert.equal(template.exercises[0].sets[1].weight, 230);
  assert.equal(template.exercises[0].sets[1].rir, 1);
  assert.equal(template.exercises[0].sets[1].setType, 'amrap');
  assert.equal(template.exercises[0].sets[1].previousWeight, undefined);
  assert.equal(template.exercises[0].sets[1].completed, false);
  assert.equal(template.exercises[0].supersetId, template.exercises[1].supersetId);
  assert.equal(a.sets[1].completed, true, 'saving a draft must not mutate it');
  assert.equal(buildSavedTemplate('empty', { name: 'Empty', folder: '', exercises: [] }, []), null);
  const edited = buildSavedTemplate(template.id, { ...template, exercises: [template.exercises[0]] }, [folder]);
  assert.equal(edited?.exercises[0].supersetId, undefined);
  assert.equal(edited?.id, template.id);
});

test('weekly plan progress counts distinct linked routines only when a set was actually recorded', () => {
  const today = new Date(2026, 11, 23, 12).getTime();
  const one = (id: string, template: string, date: number, completed = true): CompletedWorkout => ({
    id, name: 'Session', startedAt: date, completedAt: date + 60_000, sourceTemplateId: template,
    exercises: [{ ...makePlannedExercise(bench, 120, 1), sets: [{ ...makePlannedExercise(bench, 120, 1).sets[0], completed }] }],
  });
  const ids = getWeekRoutineIds([one('1', 'A', today), one('2', 'A', today), one('3', 'B', today), one('4', 'C', today, false), one('5', 'D', today - 7 * 86400000), one('6', 'E', today + 7 * 86400000)], today);
  assert.deepEqual([...ids].sort(), ['A', 'B']);
});

test('numeric entry preserves decimals and intentionally empty fields, rejects malformed or fractional reps', () => {
  assert.deepEqual(parseWorkoutNumber('225.5', true), { valid: true, value: 225.5 });
  assert.deepEqual(parseWorkoutNumber('225,5', true), { valid: true, value: 225.5 });
  assert.deepEqual(parseWorkoutNumber('225.', true), { valid: true, value: 225 });
  assert.deepEqual(parseWorkoutNumber(''), { valid: true, value: undefined });
  assert.deepEqual(parseWorkoutNumber('0'), { valid: true, value: 0 });
  for (const text of ['-1', '2abc', '1.5', 'Infinity', '1e3']) assert.equal(parseWorkoutNumber(text).valid, false);
});

test('new plan and configured workout survive the existing server snapshot round trip', () => {
  const a = makePlannedExercise(bench, 120, 2);
  a.notes = '2 second pause';
  a.sets[0].rir = 2;
  const template = buildSavedTemplate('plan-upper', { name: 'Upper A', folder: folder.name, exercises: [a] }, [folder]);
  assert.ok(template);
  const snapshot: LiftFlowStateSnapshot = { exercises: [bench], folders: [folder], templates: [template], activeWorkout: null, incompleteWorkouts: [], completedWorkouts: [], deletedWorkouts: [], restTimerSettings: { defaultSeconds: 120, autoStart: true, vibrationEnabled: true, notificationsEnabled: false }, preferences: { weeklyWorkoutGoal: 4, weightUnit: 'lb', distanceUnit: 'mi', preferredEffort: 'rir' } };
  const tables = syncProjection(snapshot);
  const hash = projectionIdentity(tables);
  const result = verifyDownloadedSnapshot({ ownerId: 'owner', revision: 1, storageVersion: STORAGE_VERSION, projectionHash: hash, updatedAt: new Date().toISOString(), rowCount: Object.values(tables).reduce((sum, rows) => sum + rows.length, 0), counts: { preferences: 1, exercises: 1, folders: 1, templates: 1, sessions: 0, workoutExercises: 1, workoutSets: 2 }, tables }, 'owner');
  assert.equal(result.folders[0].name, folder.name);
  assert.equal(result.templates[0].exercises[0].notes, a.notes);
  assert.equal(result.templates[0].exercises[0].sets[0].rir, 2);
  assert.equal(snapshotHash(result), hash);
});
