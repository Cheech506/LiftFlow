import type { WorkoutExercise, WorkoutSet, WorkoutSetType } from '@/context/ActiveWorkoutContext';
import { exerciseTypeUsesReps } from '@/lib/exerciseTracking';

export type SetRole = 'top' | 'backoff';
export type TargetRange = [number, number];
export type SetTargets = { reps?: TargetRange; rir?: TargetRange; rpe?: number };

export const roleLabel = (role?: SetRole) => role === 'top' ? 'Top set' : role === 'backoff' ? 'Back-off' : 'Working';
export const normalizeRole = (role: unknown, type?: WorkoutSetType): SetRole | undefined =>
  (type ?? 'normal') === 'normal' && (role === 'top' || role === 'backoff') ? role : undefined;

function validRange(value: unknown, kind: 'reps' | 'rir'): TargetRange | undefined {
  if (!Array.isArray(value) || value.length !== 2) return;
  const [low, high] = value;
  const min = kind === 'reps' ? 1 : 0;
  const max = kind === 'reps' ? 1000 : 10;
  if ([low, high].every(n => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max && (kind !== 'reps' || Number.isInteger(n))) && low <= high) return [low, high];
}

export function normalizeSetTargets(value: unknown, usesReps = true): SetTargets | undefined {
  if (!value || typeof value !== 'object') return;
  const raw = value as Partial<SetTargets>;
  const reps = usesReps ? validRange(raw.reps, 'reps') : undefined;
  const rir = validRange(raw.rir, 'rir');
  const rpe = !rir && typeof raw.rpe === 'number' && Number.isFinite(raw.rpe) && raw.rpe >= 0 && raw.rpe <= 10 ? raw.rpe : undefined;
  return reps || rir || rpe !== undefined ? { ...(reps ? { reps } : {}), ...(rir ? { rir } : {}), ...(rpe !== undefined ? { rpe } : {}) } : undefined;
}

export function parseTargetRange(text: string, kind: 'reps' | 'rir' | 'rpe'): { valid: boolean; value?: TargetRange } {
  if (!text.trim()) return { valid: true };
  const match = text.trim().match(/^(\d+(?:\.\d+)?)\s*(?:[-–—]\s*(\d+(?:\.\d+)?))?$/);
  if (!match || (kind === 'rpe' && match[2])) return { valid: false };
  const value = validRange([Number(match[1]), Number(match[2] ?? match[1])], kind === 'reps' ? 'reps' : 'rir');
  return { valid: Boolean(value), value };
}

export function formatTargetRange(range?: TargetRange) {
  return range ? range[0] === range[1] ? String(range[0]) : `${range[0]}–${range[1]}` : '';
}
export function templateTargets(set: WorkoutSet): SetTargets | undefined {
  return normalizeSetTargets(set.targets) ?? normalizeSetTargets({ rir: set.rir !== undefined ? [set.rir, set.rir] : undefined, rpe: set.rpe });
}
export function formatTargets(targets?: SetTargets) {
  return [targets?.reps && `${formatTargetRange(targets.reps)} reps`, targets?.rir && `${formatTargetRange(targets.rir)} RIR`, targets?.rpe !== undefined && `RPE ${targets.rpe}`].filter(Boolean).join(' · ');
}
export function clearPrevious(set: WorkoutSet): WorkoutSet {
  return { ...set, previousWeight: undefined, previousReps: undefined, previousDurationSeconds: undefined, previousDistance: undefined, previousRpe: undefined, previousRir: undefined, previousAt: undefined, previousMatch: undefined };
}
/** Logged effort is never assumed to be a planned target (or vice versa). */
export function startPlannedSet(set: WorkoutSet, id: string, fromTemplate: boolean): WorkoutSet {
  return { ...clearPrevious(set), id, targets: fromTemplate ? templateTargets(set) : set.targets, rpe: undefined, rir: undefined, completed: false };
}
export function roleFromLabel(label?: string): SetRole | undefined {
  if (/^top sets?$/i.test(label?.trim() ?? '')) return 'top';
  if (/^back[- ]off sets?$/i.test(label?.trim() ?? '')) return 'backoff';
}
/** Explicit, non-destructive conversion of LF039 plan notes. Don't guess if the set count changed. */
export function targetsFromPlanNotes(exercise: WorkoutExercise): WorkoutSet[] | undefined {
  if (!exerciseTypeUsesReps(exercise.exerciseType) || exercise.sets.some(set => set.setRole || templateTargets(set))) return;
  const rows = (exercise.notes ?? '').split('\n');
  const planned: Pick<WorkoutSet, 'targets' | 'setRole'>[] = [];
  for (const row of rows) {
    const m = row.trim().match(/^(?:(.+?):\s*)?(\d+)\s*×\s*(\d+(?:[–-]\d+)?)\s+reps(?:\s*@\s*(\d+(?:[–-]\d+)?)\s+RIR)?$/i);
    if (!m) break;
    const count = Number(m[2]);
    if (!Number.isInteger(count) || count < 1 || count > 50 || planned.length + count > 50) return;
    const reps = parseTargetRange(m[3], 'reps');
    const rir = parseTargetRange(m[4] ?? '', 'rir');
    if (!reps.valid || !rir.valid) return;
    for (let i = 0; i < count; i++) planned.push({ targets: normalizeSetTargets({ reps: reps.value, rir: rir.value }), setRole: roleFromLabel(m[1]) });
  }
  if (!planned.length || planned.length !== exercise.sets.filter(s => (s.setType ?? 'normal') === 'normal').length) return;
  let index = 0;
  return exercise.sets.map(s => (s.setType ?? 'normal') === 'normal' ? { ...s, ...planned[index++] } : s);
}
export function targetResult(set: WorkoutSet) {
  if (!set.completed || !set.targets?.reps || set.reps === undefined) return '';
  const [low, high] = set.targets.reps;
  return set.reps < low ? 'Below rep range' : set.reps > high ? 'Above rep range' : 'Rep target met';
}
