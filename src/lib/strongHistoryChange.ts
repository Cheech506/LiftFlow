import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';
import { buildStrongRollback, type StrongImportPlan, type StrongRollbackPlan } from '@/lib/strongImport';

export type StrongHistoryChange = StrongImportPlan | StrongRollbackPlan;

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** Only history and newly created exercise definitions may change. The reviewed
 * snapshot is never restored wholesale; use the current folders, templates,
 * active timers, unfinished workouts, trash and preferences exactly as-is. */
export function applyReviewedStrongChange(
  current: LiftFlowStateSnapshot,
  reviewed: LiftFlowStateSnapshot,
  change: StrongHistoryChange,
): LiftFlowStateSnapshot {
  if (!same(current.exercises, reviewed.exercises) ||
      !same(current.completedWorkouts, reviewed.completedWorkouts) ||
      !same(current.deletedWorkouts, reviewed.deletedWorkouts) ||
      current.restTimerSettings.defaultSeconds !== reviewed.restTimerSettings.defaultSeconds ||
      current.preferences.weightUnit !== reviewed.preferences.weightUnit ||
      current.preferences.distanceUnit !== reviewed.preferences.distanceUnit) {
    throw new Error('Workout history or exercise library changed while reviewing the import. Nothing was changed. Please review the file again.');
  }
  if ('preview' in change) {
    if (change.preview.unresolvedMatches) throw new Error('Resolve all uncertain exercise matches before importing.');
    const newExerciseIds = new Set(change.createdExerciseIds);
    const newWorkoutIds = new Set(change.importedWorkoutIds);
    const newExercises = change.nextState.exercises.filter((item) => newExerciseIds.has(item.id));
    const newWorkouts = change.nextState.completedWorkouts.filter((item) => newWorkoutIds.has(item.id));
    if (newExercises.length !== newExerciseIds.size || newWorkouts.length !== newWorkoutIds.size ||
        current.exercises.some((exercise) => newExerciseIds.has(exercise.id)) ||
        [...current.completedWorkouts, ...current.deletedWorkouts].some((workout) => newWorkoutIds.has(workout.id)) ||
        newExercises.some((item) => item.importSource !== 'strong' || item.importBatchId !== change.batchId) ||
        newWorkouts.some((item) => item.importSource !== 'strong' || item.importBatchId !== change.batchId)) {
      throw new Error('Strong import validation failed. No workout data was replaced.');
    }
    return {
      ...current,
      exercises: [...current.exercises, ...newExercises],
      completedWorkouts: [...newWorkouts, ...current.completedWorkouts].sort((left, right) => right.completedAt - left.completedAt),
    };
  }
  // Recheck current references during rollback. A definition added to a plan
  // while the confirmation was open must not be removed.
  const rollback = buildStrongRollback(current);
  if (!rollback || rollback.batchId !== change.batchId ||
      rollback.workoutsRemoved !== change.workoutsRemoved ||
      rollback.exercisesRemoved !== change.exercisesRemoved ||
      rollback.exercisesRetained !== change.exercisesRetained) {
    throw new Error('Workout or exercise usage changed during rollback. Nothing was removed. Review the rollback again.');
  }
  return { ...current, exercises: rollback.nextState.exercises, completedWorkouts: rollback.nextState.completedWorkouts };
}
