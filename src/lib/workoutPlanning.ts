import type { ExerciseDefinition } from '@/constants/exercises';
import type { CompletedWorkout, WorkoutExercise, WorkoutFolder, WorkoutTemplate } from '@/context/ActiveWorkoutContext';
import { clearIrrelevantMetrics, defaultMetricsForExercise, normalizeExerciseType } from '@/lib/exerciseTracking';
import { clearPrevious, normalizeRole, normalizeSetTargets } from '@/lib/setTargets';
import { exerciseTypeUsesReps } from '@/lib/exerciseTracking';
import { createUuid } from '@/lib/ids';
import { getMondayStart } from '@/lib/workoutStats';

export function makePlannedExercise(definition: ExerciseDefinition, defaultRest: number, setCount = 3): WorkoutExercise {
  const count = Number.isFinite(setCount) ? Math.max(1, Math.min(50, Math.round(setCount))) : 3;
  return {
    id: createUuid(),
    exerciseDefinitionId: definition.id,
    name: definition.name,
    exerciseType: normalizeExerciseType(definition.exerciseType),
    restSeconds: definition.defaultRestSeconds ?? defaultRest,
    notes: '',
    sets: Array.from({ length: count }, () => ({
      id: createUuid(),
      ...defaultMetricsForExercise(definition),
      setType: 'normal',
      completed: false,
    })),
  };
}

export type WorkoutDraft = { name: string; folder: string; exercises: WorkoutExercise[] };

/** Convert a complete local draft into a saved reusable routine in one state update.
 * Existing template/exercise/set IDs and planned targets are preserved on edit. */
export function buildSavedTemplate(
  id: string,
  draft: WorkoutDraft,
  folders: WorkoutFolder[],
  archived?: boolean,
): WorkoutTemplate | null {
  const name = draft.name.trim();
  if (!name || !draft.exercises.length || draft.exercises.some((item) => !item.sets.length)) return null;
  const requested = draft.folder.trim();
  const folder = folders.find((item) => item.name.toLowerCase() === requested.toLowerCase())?.name ?? requested;
  const groupCounts = new Map<string, number>();
  for (const item of draft.exercises) {
    if (item.supersetId) groupCounts.set(item.supersetId, (groupCounts.get(item.supersetId) ?? 0) + 1);
  }
  const exercises = draft.exercises.map((item) => {
    const exerciseType = normalizeExerciseType(item.exerciseType);
    return {
      ...item,
      id: item.id || createUuid(),
      exerciseType,
      supersetId: item.supersetId && (groupCounts.get(item.supersetId) ?? 0) > 1 ? item.supersetId : undefined,
      sets: item.sets.map((set) => clearIrrelevantMetrics({
        ...clearPrevious(set),
        setRole: normalizeRole(set.setRole, set.setType),
        targets: normalizeSetTargets(set.targets, exerciseTypeUsesReps(exerciseType)),
        id: set.id || createUuid(),
        previousWeight: undefined,
        previousReps: undefined,
        previousDurationSeconds: undefined,
        previousDistance: undefined,
        setType: set.setType ?? 'normal',
        completed: false,
      }, exerciseType)),
    };
  });
  const setCount = exercises.reduce((sum, item) => sum + item.sets.length, 0);
  return { id, name, folder, archived, detail: `${exercises.length} exercise${exercises.length === 1 ? '' : 's'} · ${setCount} planned sets`, exercises };
}

/** Unique routines logged within the current local Monday–Sunday week. */
export function getWeekRoutineIds(workouts: CompletedWorkout[], now = Date.now()): Set<string> {
  const start = getMondayStart(now);
  const next = new Date(start);
  next.setDate(next.getDate() + 7);
  return new Set(workouts.filter((item) =>
    item.startedAt >= start && item.startedAt < next.getTime() &&
    item.sourceTemplateId && item.exercises.some((exercise) => exercise.sets.some((set) => set.completed)),
  ).map((item) => item.sourceTemplateId as string));
}

/** A blank field is intentionally cleared; invalid/incomplete input is not committed. */
export function parseWorkoutNumber(text: string, decimal = false): { valid: true; value: number | undefined } | { valid: false } {
  const value = text.trim().replace(',', '.');
  if (!value) return { valid: true, value: undefined };
  const pattern = decimal ? /^(?:\d+(?:\.\d*)?|\.\d+)$/ : /^\d+$/;
  if (!pattern.test(value)) return { valid: false };
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && (decimal || Number.isSafeInteger(parsed))
    ? { valid: true, value: parsed }
    : { valid: false };
}
