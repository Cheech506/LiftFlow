import type { ExerciseDefinition } from '@/constants/exercises';
import type { CompletedWorkout, WorkoutSet } from '@/context/ActiveWorkoutContext';
import { exerciseMatchesDefinition } from '@/lib/exerciseProgress';
import { normalizeRole, type SetRole } from '@/lib/setTargets';

export type RoleProgressSession = { workoutId: string; at: number; sets: { set: WorkoutSet; previous?: WorkoutSet }[] };
/** Compare only explicitly tagged, completed sets. Never guess roles for Strong imports. */
export function roleProgressHistory(definition: ExerciseDefinition, workouts: CompletedWorkout[], role: SetRole): RoleProgressSession[] {
  const sessions = [...workouts].sort((a, b) => a.startedAt - b.startedAt).flatMap(workout => {
    const sets = workout.exercises.filter(exercise => exercise.exerciseType === definition.exerciseType && exerciseMatchesDefinition(definition, exercise))
      .flatMap(exercise => exercise.sets.filter(set => set.completed && normalizeRole(set.setRole, set.setType) === role));
    return sets.length ? [{ workoutId: workout.id, at: workout.startedAt, sets }] : [];
  });
  return sessions.map((session, index) => ({
    workoutId: session.workoutId, at: session.at,
    sets: session.sets.map((set, ordinal) => ({ set, previous: sessions[index - 1]?.sets[ordinal] })),
  })).reverse();
}
