import type { CompletedWorkout, WorkoutExercise, WorkoutSet } from '@/context/ActiveWorkoutContext';
import { clearPrevious, normalizeRole } from '@/lib/setTargets';

export function exercisesMatch(current: WorkoutExercise, historic: WorkoutExercise) {
  if (current.exerciseType !== historic.exerciseType) return false;
  if (current.exerciseDefinitionId && historic.exerciseDefinitionId) return current.exerciseDefinitionId === historic.exerciseDefinitionId;
  return current.name.trim().toLowerCase() === historic.name.trim().toLowerCase();
}

const typeOf = (set: WorkoutSet) => set.setType ?? 'normal';
const roleOf = (set: WorkoutSet) => normalizeRole(set.setRole, set.setType);
const sameKind = (a: WorkoutSet, b: WorkoutSet) => typeOf(a) === typeOf(b) && roleOf(a) === roleOf(b);

/** Match completed history by exercise identity, set type and role. Legacy history
 * may be shown as an explicitly unclassified reference, never as a tagged result. */
export function applyPreviousPerformance(exercises: WorkoutExercise[], history: CompletedWorkout[]): WorkoutExercise[] {
  const newestFirst = [...history].sort((a, b) => b.startedAt - a.startedAt);
  return exercises.map(exercise => {
    const sessions = newestFirst.flatMap(workout => workout.exercises
      .filter(candidate => exercisesMatch(exercise, candidate))
      .map(candidate => ({ at: workout.startedAt, sets: candidate.sets.filter(s => s.completed) })));
    return { ...exercise, sets: exercise.sets.map((set, index) => {
      const role = roleOf(set);
      const ordinal = exercise.sets.slice(0, index).filter(s => sameKind(s, set)).length;
      let session = sessions.find(s => s.sets.some(candidate => sameKind(candidate, set)));
      let previous = session?.sets.filter(candidate => sameKind(candidate, set))[ordinal];
      let match: WorkoutSet['previousMatch'] = role ? 'role' : 'type';
      if (!session && role) {
        // Use only wholly unclassified working sets; never treat an explicit
        // back-off set as a top set (or the reverse).
        session = sessions.find(s => s.sets.some(c => typeOf(c) === 'normal') && !s.sets.some(c => roleOf(c)));
        const workingOrdinal = exercise.sets.slice(0, index).filter(c => typeOf(c) === 'normal').length;
        previous = session?.sets.filter(c => typeOf(c) === 'normal')[workingOrdinal];
        match = 'unclassified';
      }
      return previous ? { ...clearPrevious(set), previousWeight: previous.weight, previousReps: previous.reps,
        previousDurationSeconds: previous.durationSeconds, previousDistance: previous.distance,
        previousRpe: previous.rpe, previousRir: previous.rir, previousAt: session?.at, previousMatch: match } : clearPrevious(set);
    }) };
  });
}

export function performanceDelta(set: WorkoutSet, previous: Pick<WorkoutSet, 'weight' | 'reps'>, unit: string) {
  const change = (now: number | undefined, before: number | undefined, suffix: string) => {
    if (now === undefined || before === undefined) return '';
    const delta = Math.round((now - before) * 100) / 100;
    return delta === 0 ? '' : `${delta > 0 ? '+' : ''}${delta} ${suffix}`;
  };
  return [change(set.weight, previous.weight, unit), change(set.reps, previous.reps, 'reps')].filter(Boolean).join(' · ');
}
