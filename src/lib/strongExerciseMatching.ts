import type { ExerciseDefinition, ExerciseType } from '@/constants/exercises';

export function normalizeStrongName(value: string) {
  return value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

// Only explicit equipment words are stripped; grip, angle, stance and other
// variation descriptors remain part of the movement identity.
const equipmentPattern = /\b(smith machine|smith|plate loaded|assisted machine|barbell|dumbbells?|cables?|machine|bodyweight|body weight|landmine|kettlebells?)\b/g;
const canonicalEquipment = (value: string) => {
  const normalized = normalizeStrongName(value);
  if (normalized === 'smith') return 'smith machine';
  if (normalized === 'body weight') return 'bodyweight';
  if (['dumbbells', 'cables', 'kettlebells'].includes(normalized)) return normalized.slice(0, -1);
  return normalized === 'other' ? '' : normalized;
};

export function explicitStrongEquipment(name: string) {
  const matches = normalizeStrongName(name).match(equipmentPattern) ?? [];
  // A name containing multiple kinds of equipment is not a safe automatic match.
  return [...new Set(matches.map(canonicalEquipment))];
}

function movement(name: string) {
  let base = normalizeStrongName(name)
    .replace(equipmentPattern, ' ')
    .replace(/\b(biceps|triceps)\b/g, (word) => word.slice(0, -1))
    .replace(/\b(pullups?|pull ups?)\b/g, 'pull up')
    .replace(/\b(pulldown|pull down)\b/g, 'pulldown')
    .replace(/\b(pushups?|push ups?)\b/g, 'push up')
    .replace(/\b(chinups?|chin ups?)\b/g, 'chin up')
    .replace(/\bweighted (pull up|push up|chin up|dips?)\b/g, '$1')
    .replace(/\s+/g, ' ').trim();
  const aliases: Record<string, string> = {
    'incline press': 'incline bench press',
    'calf raise standing': 'standing calf raise',
    'flat bench leg raise': 'lying leg raise',
    'flat leg raise': 'lying leg raise',
    'curl': 'bicep curl',
    'leg press machine': 'leg press',
  };
  base = aliases[base] ?? base;
  return base;
}

export type StrongMatchCandidate = { id: string; name: string; equipment: string; archived?: boolean };
export type StrongMatch = { definition?: ExerciseDefinition; candidates: StrongMatchCandidate[]; reason?: string };

export function matchStrongExercise(
  name: string,
  exerciseType: ExerciseType,
  inferredEquipment: string,
  definitions: ExerciseDefinition[],
): StrongMatch {
  const sourceName = normalizeStrongName(name);
  const sourceEquipment = explicitStrongEquipment(name);
  const sourceMovement = movement(name);
  const candidates = definitions.flatMap((definition) => {
    const names = [definition.name, ...(definition.previousNames ?? [])];
    const exact = names.some((candidate) => normalizeStrongName(candidate) === sourceName);
    const sameMovement = names.some((candidate) => movement(candidate) === sourceMovement);
    // Seated shoulder press and shoulder press are not automatically merged.
    // The user can explicitly resolve this common naming ambiguity.
    const shoulderVariant = sourceEquipment.includes('smith machine') &&
      ['shoulder press', 'seated shoulder press'].includes(sourceMovement) &&
      names.some((candidate) => ['shoulder press', 'seated shoulder press'].includes(movement(candidate)));
    if (!exact && !sameMovement && !shoulderVariant) return [];
    if (definition.exerciseType !== exerciseType) return [];
    const existingEquipment = canonicalEquipment(definition.equipment);
    const aliasEquipment = names.flatMap(explicitStrongEquipment);
    const incoming = sourceEquipment.length ? sourceEquipment : [canonicalEquipment(inferredEquipment)].filter(Boolean);
    const explicitConflict = sourceEquipment.length > 0 && existingEquipment &&
      !sourceEquipment.includes(existingEquipment);
    // Never merge different explicitly specified equipment, even on exact name.
    if (explicitConflict || (sourceEquipment.length > 1 && !exact)) return [];
    const equipmentConfirmed = !incoming.length ||
      incoming.includes(existingEquipment) || incoming.some((item) => aliasEquipment.includes(item));
    return [{ definition, exact, safe: !shoulderVariant || sameMovement || exact,
      equipmentConfirmed, explicitUnknown: sourceEquipment.length > 0 && !existingEquipment }];
  });
  const options = candidates.map(({ definition }) => ({
    id: definition.id, name: definition.name, equipment: definition.equipment, archived: definition.archived,
  }));
  const safe = candidates.filter((candidate) => candidate.safe && candidate.equipmentConfirmed && !candidate.explicitUnknown);
  const exact = safe.filter((candidate) => candidate.exact);
  // Exact names win only when there is a single exact candidate. Otherwise ask.
  if (exact.length === 1) return { definition: exact[0].definition, candidates: options };
  if (candidates.length === 1 && safe.length === 1) return { definition: safe[0].definition, candidates: options };
  return { candidates: options, reason: options.length ? 'Multiple or uncertain matches. Choose the correct exercise or keep it separate.' : undefined };
}
