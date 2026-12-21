import { roleFromLabel } from '@/lib/setTargets';
import type { ExerciseDefinition, ExerciseType } from '@/constants/exercises';
import type { LiftFlowStateSnapshot, WorkoutExercise, WorkoutSet } from '@/context/ActiveWorkoutContext';
import { EXERCISE_TYPE_OPTIONS, exerciseTypeUsesReps } from '@/lib/exerciseTracking';
import { createUuid } from '@/lib/ids';
import { buildSavedTemplate } from '@/lib/workoutPlanning';

type Range = [number, number];
type Group = { count: number; reps: Range; rir?: Range; label?: string };
type PlanExercise = {
  name: string; aliases: string[]; primaryMuscle: string; equipment: string;
  exerciseType: ExerciseType; restSeconds?: number; notes?: string; groups: Group[];
};
type Plan = { name: string; notes?: string; workouts: { name: string; exercises: PlanExercise[] }[] };
const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

function record(input: unknown, where: string): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`Invalid ${where}.`);
  return input as Record<string, unknown>;
}
function string(input: unknown, where: string) {
  if (typeof input !== 'string' || !input.trim()) throw new Error(`Missing ${where}.`);
  return input.trim();
}
function optionalString(input: unknown, where: string) {
  return input === undefined ? undefined : string(input, where);
}
function array(input: unknown, where: string, limit: number) {
  if (!Array.isArray(input) || !input.length || input.length > limit) throw new Error(`Invalid ${where}.`);
  return input as unknown[];
}
function integer(input: unknown, min: number, max: number, where: string): number {
  if (typeof input !== 'number' || !Number.isInteger(input) || input < min || input > max) throw new Error(`Invalid ${where}.`);
  return input;
}
function range(input: unknown, min: number, max: number, where: string): Range {
  if (!Array.isArray(input) || input.length !== 2) throw new Error(`Invalid ${where} range.`);
  const low = integer(input[0], min, max, where);
  const high = integer(input[1], low, max, where);
  return [low, high];
}

export function parseWorkoutPlan(text: string): Plan {
  let decoded: unknown;
  try { decoded = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
  const root = record(decoded, 'plan file');
  if (root.app !== 'LiftFlow' || root.kind !== 'workout-plan' || root.version !== 1) {
    throw new Error('Expected a LiftFlow workout-plan JSON (version 1). Full backups use Restore JSON backup.');
  }
  const plan = record(root.plan, 'plan');
  const names = new Set<string>();
  const workouts = array(plan.workouts, 'workouts', 100).map((raw) => {
    const workout = record(raw, 'workout');
    const name = string(workout.name, 'workout name');
    if (names.has(key(name))) throw new Error(`Duplicate workout name: ${name}.`);
    names.add(key(name));
    const exercises = array(workout.exercises, `${name} exercises`, 100).map((rawExercise): PlanExercise => {
      const item = record(rawExercise, 'exercise');
      const exerciseName = string(item.name, 'exercise name');
      const exerciseType = item.exerciseType as ExerciseType;
      if (!EXERCISE_TYPE_OPTIONS.includes(exerciseType) || !exerciseTypeUsesReps(exerciseType)) {
        throw new Error(`Unsupported plan tracking type for ${exerciseName}; version 1 supports rep-based exercises.`);
      }
      const aliases = item.aliases === undefined ? [] : array(item.aliases, 'aliases', 25).map((alias) => string(alias, 'alias'));
      const groups = array(item.groups, `${exerciseName} set groups`, 50).map((rawGroup): Group => {
        const group = record(rawGroup, 'set group');
        return {
          count: integer(group.count, 1, 50, 'set count'),
          reps: range(group.reps, 1, 1000, 'rep target'),
          rir: group.rir === undefined ? undefined : range(group.rir, 0, 10, 'RIR target'),
          label: optionalString(group.label, 'set label'),
        };
      });
      if (groups.reduce((n, group) => n + group.count, 0) > 50) throw new Error(`Too many sets for ${exerciseName}.`);
      return {
        name: exerciseName, aliases, exerciseType, groups,
        primaryMuscle: string(item.primaryMuscle, 'primary muscle'),
        equipment: string(item.equipment, 'equipment'),
        restSeconds: item.restSeconds === undefined ? undefined : integer(item.restSeconds, 15, 3600, 'rest seconds'),
        notes: optionalString(item.notes, 'exercise notes'),
      };
    });
    return { name, exercises };
  });
  return { name: string(plan.name, 'plan name'), notes: optionalString(plan.notes, 'plan notes'), workouts };
}

const formatRange = ([low, high]: Range) => low === high ? String(low) : `${low}–${high}`;

export function prepareWorkoutPlanImport(text: string, snapshot: LiftFlowStateSnapshot) {
  const plan = parseWorkoutPlan(text);
  const folders = [...snapshot.folders];
  const exercises = [...snapshot.exercises];
  const templates = [...snapshot.templates];
  let folder = folders.find((item) => key(item.name) === key(plan.name));
  if (folder?.archived) throw new Error('Unarchive the matching workout plan before importing.');
  if (!folder) {
    folder = { id: createUuid(), name: plan.name };
    folders.push(folder);
  }
  const folderName = folder.name;
  let addedRoutines = 0;
  let skippedRoutines = 0;
  let addedExercises = 0;
  let plannedSets = 0;

  const findOrCreate = (item: PlanExercise): ExerciseDefinition => {
    const exact = exercises.filter((definition) => key(definition.name) === key(item.name));
    const planNames = new Set([item.name, ...item.aliases].map(key));
    const matches = exact.length ? exact : exercises.filter((definition) =>
      [definition.name, ...(definition.previousNames ?? [])].some((name) => planNames.has(key(name))));
    const compatible = matches.filter((definition) => definition.exerciseType === item.exerciseType);
    if (matches.length && (compatible.length !== 1 || compatible[0].archived)) {
      throw new Error(`Resolve the matching exercise in your library before importing: ${item.name} (duplicate, archived or different tracking type).`);
    }
    if (compatible.length) return compatible[0];
    const definition: ExerciseDefinition = {
      id: createUuid(), name: item.name, primaryMuscle: item.primaryMuscle, equipment: item.equipment,
      detail: `${item.primaryMuscle} · ${item.equipment}`, exerciseType: item.exerciseType,
      defaultReps: item.groups[0].reps[0], defaultRestSeconds: item.restSeconds ?? snapshot.restTimerSettings.defaultSeconds,
      isCustom: true,
    };
    exercises.push(definition);
    addedExercises++;
    return definition;
  };

  for (const routine of plan.workouts) {
    if (templates.some((template) => key(template.folder) === key(folderName) && key(template.name) === key(routine.name))) {
      skippedRoutines++;
      continue;
    }
    const draft = routine.exercises.map((item, index): WorkoutExercise => {
      const definition = findOrCreate(item);
      const sets: WorkoutSet[] = item.groups.flatMap((group) => Array.from({ length: group.count }, () => ({
        id: createUuid(), reps: group.reps[0], setType: 'normal' as const, setRole: roleFromLabel(group.label), targets: { reps: group.reps, ...(group.rir ? { rir: group.rir } : {}) }, completed: false,
      })));
      const targets = item.groups.map((group) =>
        `${group.label ? group.label + ': ' : ''}${group.count} × ${formatRange(group.reps)} reps${group.rir ? ` @ ${formatRange(group.rir)} RIR` : ''}`).join('\n');
      plannedSets += sets.length;
      return {
        id: createUuid(), exerciseDefinitionId: definition.id, name: definition.name, exerciseType: definition.exerciseType,
        restSeconds: item.restSeconds ?? definition.defaultRestSeconds ?? snapshot.restTimerSettings.defaultSeconds,
        notes: [targets, item.notes, index === 0 ? plan.notes : undefined].filter(Boolean).join('\n\n'),
        sets,
      };
    });
    const template = buildSavedTemplate(createUuid(), { name: routine.name, folder: folderName, exercises: draft }, folders);
    if (!template) throw new Error(`Could not build ${routine.name}.`);
    templates.push(template);
    addedRoutines++;
  }
  return {
    name: folderName, addedRoutines, skippedRoutines, addedExercises, plannedSets,
    nextState: { ...snapshot, folders, exercises, templates },
  };
}
