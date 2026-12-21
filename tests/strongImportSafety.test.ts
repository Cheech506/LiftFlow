import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { ExerciseDefinition, ExerciseType } from '@/constants/exercises';
import type { LiftFlowStateSnapshot, WorkoutExercise } from '@/context/ActiveWorkoutContext';
import { prepareStrongImport, buildStrongRollback } from '@/lib/strongImport';
import { applyReviewedStrongChange } from '@/lib/strongHistoryChange';
import { applyPreviousPerformance } from '@/lib/previousPerformance';
import { buildExerciseProgress } from '@/lib/exerciseProgress';
import { buildLiftFlowBackup } from '@/lib/exportData';
import { parseLiftFlowBackup } from '@/storage/liftflowStorageCore';
import { snapshotHash } from '@/lib/snapshotSync';

function def(id: string, name: string, equipment: string, exerciseType: ExerciseType = 'Weight & Reps'): ExerciseDefinition {
  return { id, name, equipment, exerciseType, detail: equipment, primaryMuscle: 'Other', defaultReps: 7, defaultRestSeconds: 180, instructions: 'Do not modify', isCustom: true };
}
const bench = def('custom-bench', 'Bench Press', 'Barbell');
const planExercise: WorkoutExercise = { id: 'plan-bench', exerciseDefinitionId: bench.id, name: bench.name,
  exerciseType: bench.exerciseType, notes: 'My adjusted top and back-off sets', restSeconds: 240,
  sets: [{ id: 'planned-top', reps: 4, weight: 245, rir: 2, completed: false }, { id: 'planned-backoff', reps: 8, weight: 205, rir: 2, completed: false }] };
function snapshot(): LiftFlowStateSnapshot {
  return {
    exercises: [bench, def('hack', 'Hack Squat', 'Machine'), def('row', 'Seated Cable Row', 'Cable'),
      def('shoulder', 'Smith Machine Shoulder Press', 'Smith Machine'), def('curl', 'Cable Bicep Curl', 'Cable'),
      def('pullup', 'Pull-Up', 'Bodyweight', 'Bodyweight & Reps')],
    folders: [{ id: 'cycle', name: '12 Week Year — Adjusted' }, { id: 'previous-cycle', name: 'Old', archived: true }],
    templates: [{ id: 'edited-upper', name: 'Upper A (my changes)', detail: 'My plan', folder: '12 Week Year — Adjusted',
      exercises: [planExercise] }, { id: 'lower', name: 'Lower A', folder: '12 Week Year — Adjusted', detail: 'Edited',
      exercises: [{ ...planExercise, id: 'plan-hack', exerciseDefinitionId: 'hack', name: 'Hack Squat' }] }],
    activeWorkout: { id: 'active', name: 'Active workout', startedAt: 100, notes: 'Active notes', restTimerEndsAt: 12345, restTimerNotificationId: 'native-id', exercises: [planExercise] },
    incompleteWorkouts: [{ id: 'incomplete', name: 'Incomplete', startedAt: 100, savedAt: 200, exercises: [planExercise] }],
    completedWorkouts: [{ id: 'existing', name: 'Native history', startedAt: 100, completedAt: 200, exercises: [{ ...planExercise, id: 'existing-exercise', sets: [{ id: 'history-set', reps: 5, weight: 225, completed: true }] }] }],
    deletedWorkouts: [], restTimerSettings: { defaultSeconds: 180, autoStart: true, vibrationEnabled: false, notificationsEnabled: false },
    preferences: { weeklyWorkoutGoal: 4, weightUnit: 'lb', distanceUnit: 'mi', preferredEffort: 'rir' },
  };
}
const header = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE';
const row = (name: string, weight: number, date = '2026-08-01 10:00:00', workout = 'Upper A') =>
  `${date},${workout},1h,${name},1,${weight},5,,,,,8`;
const csv = [header, row('Barbell Bench Press', 225), row('Hack Squat (Machine)', 410), row('Seated Row (Cable)', 160),
  row('Shoulder Press (Smith Machine)', 135), row('Biceps Curl (Cable)', 40), row('Triceps Extension (Cable)', 50)].join('\n');

test('Strong adds history to the current edited plan without changing any routine, set, folder, preference, timer, or existing exercise', () => {
  const original = snapshot();
  const untouched = structuredClone(original);
  const plan = prepareStrongImport(csv, original);
  assert.equal(plan.preview.exercisesMatched, 5);
  assert.equal(plan.preview.exercisesToCreate, 1);
  assert.equal(plan.preview.unresolvedMatches, 0);
  assert.deepEqual(original, untouched);
  const current = structuredClone(original);
  // Changes after the preview, before the safety backup dialog completes.
  current.templates[0].name = 'My latest customized plan';
  current.templates[0].exercises[0].sets[0].reps = 3;
  current.activeWorkout!.restTimerEndsAt = 50000;
  current.folders[0].name = 'My latest cycle';
  current.templates.forEach((template) => { template.folder = 'My latest cycle'; });
  const imported = applyReviewedStrongChange(current, original, plan);
  for (const key of ['templates','folders','activeWorkout','incompleteWorkouts','deletedWorkouts','restTimerSettings','preferences'] as const) {
    assert.equal(imported[key], current[key], key + ' must remain the live collection');
  }
  assert.deepEqual(imported.exercises.slice(0, current.exercises.length), current.exercises);
  assert.equal(imported.completedWorkouts.find((w) => w.id === 'existing'), current.completedWorkouts[0]);
  assert.equal(imported.completedWorkouts[0].exercises[0].exerciseDefinitionId, bench.id);
  assert.equal(snapshotHash(parseLiftFlowBackup(buildLiftFlowBackup(imported))), snapshotHash(imported));
  const previous = applyPreviousPerformance(current.templates[0].exercises, imported.completedWorkouts);
  assert.equal(previous[0].sets[0].previousWeight, 225);
  assert.equal(previous[0].sets[0].reps, 3);
});

test('preview and commit refuse changed history/library and unresolved mappings', () => {
  const original = snapshot();
  const plan = prepareStrongImport(csv, original);
  const updated = structuredClone(original);
  updated.exercises[0].defaultWeight = 250;
  assert.throws(() => applyReviewedStrongChange(updated, original, plan), /changed while reviewing/);
  const ambiguous = snapshot();
  ambiguous.exercises.push(def('machine-row', 'Seated Row', 'Machine'));
  ambiguous.exercises.push(def('cable-row-duplicate', 'Seated Row', 'Cable'));
  const input = [header, row('Seated Row', 155)].join('\n');
  const needsReview = prepareStrongImport(input, ambiguous);
  assert.equal(needsReview.preview.unresolvedMatches, 1);
  assert.throws(() => applyReviewedStrongChange(ambiguous, ambiguous, needsReview), /Resolve/);
  const resolved = prepareStrongImport(input, ambiguous, { 'seated row': 'row' });
  assert.equal(resolved.preview.unresolvedMatches, 0);
  const imported = applyReviewedStrongChange(ambiguous, ambiguous, resolved);
  assert.equal(imported.completedWorkouts[0].exercises[0].exerciseDefinitionId, 'row');
  assert.equal(imported.exercises.length, ambiguous.exercises.length);
});

test('equipment, angle and weighted/assisted tracking types remain distinct', () => {
  const original = snapshot();
  const input = [header, row('Bench Press (Barbell)', 225), row('Bench Press (Dumbbell)', 80),
    row('Incline Bench Press (Barbell)', 185), row('Pull-Up', 35), row('Pull Up (Assisted)', 50)].join('\n');
  const plan = prepareStrongImport(input, original);
  assert.equal(plan.preview.unresolvedMatches, 0);
  const imported = applyReviewedStrongChange(original, original, plan);
  const lifts = imported.completedWorkouts[0].exercises;
  assert.equal(lifts[0].exerciseDefinitionId, bench.id);
  assert.notEqual(lifts[1].exerciseDefinitionId, bench.id);
  assert.notEqual(lifts[2].exerciseDefinitionId, bench.id);
  assert.equal(lifts[3].exerciseType, 'Bodyweight + Added Weight');
  assert.equal(lifts[3].sets[0].weight, 35);
  assert.notEqual(lifts[3].exerciseDefinitionId, 'pullup');
  assert.equal(lifts[4].exerciseType, 'Assisted Bodyweight');
  assert.equal(lifts[4].sets[0].weight, 50);
  assert.equal(buildExerciseProgress(original.exercises.find((d) => d.id === 'pullup')!, imported.completedWorkouts).totalSessions, 0);
  const repeat = prepareStrongImport([header, row('Pull-Up', 40, '2026-08-02 10:00:00')].join('\n'), imported);
  assert.equal(repeat.preview.exercisesToCreate, 0);
  assert.equal(repeat.nextState.completedWorkouts[0].exercises[0].exerciseDefinitionId, lifts[3].exerciseDefinitionId);
});

test('repeated and deleted workouts never create unused exercise definitions', () => {
  const original = snapshot();
  const first = prepareStrongImport(csv, original);
  const imported = applyReviewedStrongChange(original, original, first);
  const duplicate = prepareStrongImport(csv, imported);
  assert.equal(duplicate.preview.workoutsReady, 0);
  assert.equal(duplicate.preview.exercisesToCreate, 0);
  const archivedHistory = { ...imported, completedWorkouts: original.completedWorkouts, deletedWorkouts: [
    { ...imported.completedWorkouts[0], deletedAt: Date.now() },
  ] };
  const excluded = prepareStrongImport(csv, archivedHistory);
  assert.equal(excluded.preview.workoutsReady, 0);
  assert.equal(excluded.preview.exercisesToCreate, 0);
  const invalid = prepareStrongImport([header, row('Unknown Exercise', 10, 'invalid')].join('\n'), original);
  assert.equal(invalid.preview.workoutsReady, 0);
  assert.equal(invalid.preview.exercisesToCreate, 0);
});

test('rollback preserves plan references, including a Strong-created definition added after its preview', () => {
  const original = snapshot();
  const imported = applyReviewedStrongChange(original, original, prepareStrongImport(csv, original));
  const created = imported.exercises.at(-1)!;
  const initialRollback = buildStrongRollback(imported)!;
  assert.equal(initialRollback.exercisesRemoved, 1);
  const changed = structuredClone(imported);
  changed.templates[0].exercises.push({ ...planExercise, id: 'new-plan-triceps', name: created.name, exerciseDefinitionId: created.id });
  assert.throws(() => applyReviewedStrongChange(changed, imported, initialRollback), /changed during rollback/);
  const refreshed = buildStrongRollback(changed)!;
  assert.equal(refreshed.exercisesRetained, 1);
  const reverted = applyReviewedStrongChange(changed, changed, refreshed);
  assert.equal(reverted.templates, changed.templates);
  assert.ok(reverted.exercises.some((item) => item.id === created.id));
  assert.deepEqual(reverted.completedWorkouts, original.completedWorkouts);
  const trashReference = { ...imported, deletedWorkouts: [{ ...imported.completedWorkouts[0], deletedAt: Date.now() }] };
  assert.equal(buildStrongRollback(trashReference)!.exercisesRetained, 1);
});

test('Settings commits Strong imports and rollbacks through the history-only action, not full restore', () => {
  const settings = readFileSync('src/app/settings.tsx', 'utf8');
  const section = settings.slice(settings.indexOf('const importStrongCsv'), settings.indexOf('const recalculateProgress'));
  assert.equal((section.match(/commitStrongHistoryChange\(snapshot, plan\)/g) ?? []).length, 2);
  assert.doesNotMatch(section, /restoreState\(/);
  assert.match(settings, /<StrongImportReview/);
});

test('multiple equivalent new Strong names reuse one exercise and keep variant names separate', () => {
  const original = snapshot();
  original.exercises = [];
  const input = [header, row('Bench Press (Barbell)', 225), row('Barbell Bench Press', 220),
    row('Bench Press (Dumbbell)', 80), row('Bench Press (Smith Machine)', 135)].join('\n');
  const plan = prepareStrongImport(input, original);
  assert.equal(plan.preview.unresolvedMatches, 0);
  assert.equal(plan.preview.exercisesToCreate, 3);
  const lifts = plan.nextState.completedWorkouts[0].exercises;
  assert.equal(lifts[0].exerciseDefinitionId, lifts[1].exerciseDefinitionId);
  assert.notEqual(lifts[0].exerciseDefinitionId, lifts[2].exerciseDefinitionId);
  assert.notEqual(lifts[0].exerciseDefinitionId, lifts[3].exerciseDefinitionId);
});
