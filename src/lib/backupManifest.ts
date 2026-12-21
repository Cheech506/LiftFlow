import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';

/** Counts every persisted workout category and nested exercise/set rows.
 * No login credentials or server-session metadata belong in a training backup. */
export function backupManifest(state: LiftFlowStateSnapshot) {
  const totals = (workouts: { exercises: { sets: unknown[] }[] }[]) => ({
    workouts: workouts.length,
    exercises: workouts.reduce((n, workout) => n + workout.exercises.length, 0),
    sets: workouts.reduce((n, workout) => n + workout.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0), 0),
  });
  return {
    exerciseDefinitions: state.exercises.length,
    folders: state.folders.length,
    templates: totals(state.templates),
    active: totals(state.activeWorkout ? [state.activeWorkout] : []),
    incomplete: totals(state.incompleteWorkouts),
    history: totals(state.completedWorkouts),
    recentlyDeleted: totals(state.deletedWorkouts),
  };
}

export function describeBackup(state: LiftFlowStateSnapshot) {
  const counts = backupManifest(state);
  return `${counts.exerciseDefinitions} exercises · ${counts.folders} plans/folders · ${counts.templates.workouts} routines\n${counts.history.workouts} completed workouts · ${counts.history.sets} history sets\n${counts.active.workouts} active · ${counts.incomplete.workouts} unfinished · ${counts.recentlyDeleted.workouts} recently deleted`;
}

/** Non-cryptographic corruption check over the actual training records.
 * Sorting object keys keeps formatting changes from invalidating a backup. */
export function backupFingerprint(state: LiftFlowStateSnapshot) {
  const data = JSON.stringify([
    state.exercises, state.folders, state.templates, state.activeWorkout,
    state.incompleteWorkouts, state.completedWorkouts, state.deletedWorkouts,
    state.restTimerSettings, state.preferences,
  ], (_key, value: unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const object = value as Record<string, unknown>;
      return Object.fromEntries(Object.keys(object).sort().map((key) => [key, object[key]]));
    }
    return value;
  });
  let hash = 0x811c9dc5;
  for (let index = 0; index < data.length; index++) {
    hash = Math.imul(hash ^ data.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
