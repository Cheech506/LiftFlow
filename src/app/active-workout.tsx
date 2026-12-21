import { formatTargets, roleLabel, targetResult, type SetRole } from '@/lib/setTargets';
import { performanceDelta } from '@/lib/previousPerformance';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  NumericKeyboardAccessory,
  NUMERIC_KEYBOARD_ACCESSORY_ID,
} from '@/components/KeyboardAwareModal';
import { PrimaryButton } from '@/components/PrimaryButton';
import { WorkoutNumberInput } from '@/components/WorkoutNumberInput';
import { confirmAction } from '@/lib/settingsDialogs';
import { ExerciseDefinition } from '@/constants/exercises';
import { colors, radius, spacing } from '@/constants/theme';
import {
  EffortMode,
  useActiveWorkout,
  WorkoutExercise,
  WorkoutSet,
  WorkoutSetType,
} from '@/context/ActiveWorkoutContext';
import {
  formatPreviousMetrics,
  getMetricSlots,
  type WorkoutMetricField,
} from '@/lib/exerciseTracking';
import {
  buildExerciseProgress,
  findExerciseDefinition,
  getSetPrLabels,
  type ExerciseProgressSummary,
} from '@/lib/exerciseProgress';

type DialogType = 'finish' | 'discard' | null;
type SetMenuState = { exerciseId: string; setId: string } | null;

const SET_TYPES: Array<{ value: WorkoutSetType; label: string }> = [
  { value: 'normal', label: 'Working' },
  { value: 'warmup', label: 'Warm-up' },
  { value: 'drop', label: 'Drop' },
  { value: 'failure', label: 'Failure' },
  { value: 'amrap', label: 'AMRAP' },
];

function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export default function ActiveWorkoutScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, Platform.OS === 'ios' ? 52 : 0);
  const {
    workout,
    exercises,
    completedWorkouts,
    completedSetCount,
    totalSetCount,
    toggleSet,
    setSetType,
    setSetRole,
    updateSetValue,
    updateSetEffort,
    copyPreviousSet,
    addSet,
    removeSet,
    moveSet,
    addExercise,
    removeExercise,
    moveExercise,
    replaceExercise,
    createSuperset,
    removeFromSuperset,
    updateExerciseNotes,
    updateWorkoutNotes,
    updateWorkoutName,
    restTimerSettings,
    preferences,
    setRestTimer,
    adjustRestTimer,
    pauseRestTimer,
    resumeRestTimer,
    restartRestTimer,
    clearRestTimer,
    acknowledgeRestTimerComplete,
    updateWorkoutExerciseRestSeconds,
    finishWorkout,
    saveWorkoutForLater,
    discardWorkout,
    persistenceStatus,
    syncState,
  } = useActiveWorkout();

  const [now, setNow] = useState(Date.now());
  const [dialog, setDialog] = useState<DialogType>(null);
  const [exercisePickerOpen, setExercisePickerOpen] = useState(false);
  const [exerciseMenuId, setExerciseMenuId] = useState<string | null>(null);
  const [replaceExerciseId, setReplaceExerciseId] = useState<string | null>(null);
  const [supersetExerciseId, setSupersetExerciseId] = useState<string | null>(null);
  const [setMenu, setSetMenu] = useState<SetMenuState>(null);
  const [restTimerOpen, setRestTimerOpen] = useState(false);

  const availableExercises = useMemo(
    () => exercises.filter((exercise) => !exercise.archived),
    [exercises],
  );

  const progressByWorkoutExerciseId = useMemo(() => {
    const entries = (workout?.exercises ?? []).map((workoutExercise) => {
      const definition = findExerciseDefinition(workoutExercise, exercises);
      return [
        workoutExercise.id,
        definition ? buildExerciseProgress(definition, completedWorkouts) : null,
      ] as const;
    });
    return new Map(entries);
  }, [completedWorkouts, exercises, workout?.exercises]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const elapsed = workout
    ? Math.max(0, Math.floor((now - workout.startedAt) / 1000))
    : 0;
  const restSeconds = workout?.restTimerPausedSeconds ?? (workout?.restTimerEndsAt
    ? Math.max(0, Math.ceil((workout.restTimerEndsAt - now) / 1000))
    : 0);
  const restTimerRunning = Boolean(workout?.restTimerEndsAt);
  const restTimerPaused = workout?.restTimerPausedSeconds !== undefined;

  useEffect(() => {
    if (workout?.restTimerCompletedAt) setRestTimerOpen(true);
  }, [workout?.restTimerCompletedAt]);

  const selectedExercise = workout?.exercises.find((exercise) => exercise.id === exerciseMenuId) ?? null;
  const selectedSetExercise = workout?.exercises.find((exercise) => exercise.id === setMenu?.exerciseId) ?? null;
  const selectedSet = selectedSetExercise?.sets.find((set) => set.id === setMenu?.setId) ?? null;
  const supersetLabels = useMemo(() => {
    const groups = [...new Set((workout?.exercises ?? []).map((exercise) => exercise.supersetId).filter(Boolean))];
    return new Map(groups.map((groupId, index) => [groupId, `Superset ${String.fromCharCode(65 + index)}`]));
  }, [workout?.exercises]);

  const closeWorkoutScreen = () => {
    setDialog(null);
    router.back();
  };

  const finish = (updateTemplate: boolean) => {
    finishWorkout({ updateTemplate });
    closeWorkoutScreen();
  };

  const discard = () => {
    discardWorkout();
    closeWorkoutScreen();
  };

  const saveForLater = () => {
    if (saveWorkoutForLater()) closeWorkoutScreen();
  };

  if (!workout) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.noWorkout}>
          <Text style={styles.emptyTitle}>No active workout</Text>
          <Text style={styles.muted}>Start one from Home or Workouts.</Text>
          <PrimaryButton label="Close" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.safeArea}>
      <View
        style={[
          styles.topBar,
          {
            minHeight: 56 + topInset,
            paddingTop: topInset,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close active workout screen"
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => [styles.topBarSide, styles.topBarSideLeft, pressed && styles.pressed]}
        >
          <Text style={styles.close}>⌄</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open rest timer controls"
          onPress={() => setRestTimerOpen(true)}
          style={({ pressed }) => [styles.restButton, pressed && styles.pressed]}
        >
          <Text style={styles.restText}>{workout.restTimerCompletedAt ? 'Rest complete' : restTimerPaused ? `Paused ${formatDuration(restSeconds)}` : restTimerRunning ? `Rest ${formatDuration(restSeconds)}` : 'Rest Timer'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Finish workout"
          onPress={() => setDialog('finish')}
          hitSlop={12}
          style={({ pressed }) => [styles.topBarSide, styles.topBarSideRight, pressed && styles.pressed]}
        >
          <Text style={styles.finish}>Finish</Text>
        </Pressable>
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={[styles.content, { paddingBottom: spacing.xl + insets.bottom }]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.workoutHeader}>
          <TextInput
            accessibilityLabel="Workout name"
            value={workout.name}
            onChangeText={updateWorkoutName}
            onBlur={() => {
              if (!workout.name.trim()) updateWorkoutName('Workout');
            }}
            returnKeyType="done"
            selectTextOnFocus
            style={[styles.workoutName, styles.workoutNameInput]}
          />
          <View style={styles.sessionSummary}>
            <View style={styles.sessionStat}><Text style={styles.statLabel}>ELAPSED</Text><Text style={styles.statValue}>{formatDuration(elapsed)}</Text></View>
            <View style={styles.sessionStat}><Text style={styles.statLabel}>SETS COMPLETE</Text><Text style={styles.statValue}>{completedSetCount}/{totalSetCount}</Text></View>
            <View style={styles.sessionStat}><Text style={styles.statLabel}>EXERCISES</Text><Text style={styles.statValue}>{workout.exercises.length}</Text></View>
          </View>
          <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${totalSetCount ? 100 * completedSetCount / totalSetCount : 0}%` }]} /></View>
          <TextInput
            accessibilityLabel="Workout notes"
            value={workout.notes ?? ''}
            onChangeText={updateWorkoutNotes}
            placeholder="Add workout notes"
            placeholderTextColor={colors.textMuted}
            multiline
            style={styles.workoutNotes}
          />
          <Text style={[styles.saveStatus, persistenceStatus === 'error' && styles.saveStatusError]}>
            {persistenceStatus === 'saving' ? 'Saving on this device…' : persistenceStatus === 'error' ? 'Local save issue — check Settings' : syncState.status === 'synced' ? '✓ Server connected · last sync confirmed' : syncState.status === 'syncing' ? 'Saved locally · synchronizing' : syncState.status === 'offline' ? 'Saved locally · offline' : syncState.status === 'conflict' ? 'Saved locally · resolve sync in Settings' : 'Saved locally · ' + syncState.status}
          </Text>
        </View>

        {workout.exercises.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No exercises yet</Text>
            <Text style={styles.muted}>Add an exercise to begin recording sets.</Text>
            <PrimaryButton label="Add Exercises" onPress={() => setExercisePickerOpen(true)} />
          </View>
        ) : (
          workout.exercises.map((exercise, exerciseIndex) => (
            <ExerciseCard
              key={exercise.id}
              exercise={exercise}
              weightUnit={preferences.weightUnit}
              distanceUnit={preferences.distanceUnit}
              supersetLabel={exercise.supersetId ? supersetLabels.get(exercise.supersetId) : undefined}
              progress={progressByWorkoutExerciseId.get(exercise.id) ?? null}
              onToggle={(setId) => {
                const set = exercise.sets.find((item) => item.id === setId);
                toggleSet(exercise.id, setId);
                if (set && !set.completed && restTimerSettings.autoStart) {
                  setRestTimer(exercise.restSeconds ?? restTimerSettings.defaultSeconds, exercise.id);
                }
              }}
              onUpdateValue={(setId, field, value) => updateSetValue(exercise.id, setId, field, value)}
              onCopyPrevious={(setId) => copyPreviousSet(exercise.id, setId)}
              onAddSet={() => addSet(exercise.id)}
              onOpenSet={(setId) => setSetMenu({ exerciseId: exercise.id, setId })}
              onOpenMenu={() => setExerciseMenuId(exercise.id)}
              onUpdateNotes={(notes) => updateExerciseNotes(exercise.id, notes)}
              canMoveUp={exerciseIndex > 0}
              canMoveDown={exerciseIndex < workout.exercises.length - 1}
            />
          ))
        )}

        {workout.exercises.length > 0 ? (
          <PrimaryButton label="+ Add Exercises" onPress={() => setExercisePickerOpen(true)} variant="secondary" />
        ) : null}
        <PrimaryButton label="Save Workout for Later" onPress={saveForLater} variant="secondary" />
        <PrimaryButton label="Discard Workout" onPress={() => setDialog('discard')} variant="danger" />
      </ScrollView>

      <WorkoutDialog
        type={dialog}
        completedSetCount={completedSetCount}
        totalSetCount={totalSetCount}
        canUpdateTemplate={Boolean(workout.sourceTemplateId)}
        onCancel={() => setDialog(null)}
        onDiscard={discard}
        onFinish={finish}
      />

      <ExercisePickerModal
        title="Add Exercises"
        exercises={availableExercises}
        visible={exercisePickerOpen}
        disabledNames={workout.exercises.map((exercise) => exercise.name)}
        onClose={() => setExercisePickerOpen(false)}
        onSelect={addExercise}
      />

      <SupersetPickerModal
        exercise={workout.exercises.find((exercise) => exercise.id === supersetExerciseId) ?? null}
        exercises={workout.exercises}
        onClose={() => setSupersetExerciseId(null)}
        onSelect={(partnerId) => {
          if (supersetExerciseId) createSuperset(supersetExerciseId, partnerId);
          setSupersetExerciseId(null);
        }}
      />

      <ExercisePickerModal
        title="Replace Exercise"
        exercises={availableExercises}
        visible={Boolean(replaceExerciseId)}
        disabledNames={workout.exercises.filter((item) => item.id !== replaceExerciseId).map((item) => item.name)}
        onClose={() => setReplaceExerciseId(null)}
        onSelect={(definitionId) => {
          if (replaceExerciseId) replaceExercise(replaceExerciseId, definitionId);
          setReplaceExerciseId(null);
        }}
      />

      <ExerciseActionsModal
        exercise={selectedExercise}
        canSuperset={workout.exercises.length > 1}
        canMoveUp={selectedExercise ? workout.exercises.findIndex((item) => item.id === selectedExercise.id) > 0 : false}
        canMoveDown={selectedExercise ? workout.exercises.findIndex((item) => item.id === selectedExercise.id) < workout.exercises.length - 1 : false}
        onClose={() => setExerciseMenuId(null)}
        onMove={(direction) => {
          if (selectedExercise) moveExercise(selectedExercise.id, direction);
          setExerciseMenuId(null);
        }}
        onReplace={() => {
          if (selectedExercise) setReplaceExerciseId(selectedExercise.id);
          setExerciseMenuId(null);
        }}
        onSuperset={() => {
          if (selectedExercise) setSupersetExerciseId(selectedExercise.id);
          setExerciseMenuId(null);
        }}
        onRemoveFromSuperset={() => {
          if (selectedExercise) removeFromSuperset(selectedExercise.id);
          setExerciseMenuId(null);
        }}
        restSeconds={selectedExercise?.restSeconds ?? restTimerSettings.defaultSeconds}
        onRestSecondsChange={(seconds) => {
          if (selectedExercise) updateWorkoutExerciseRestSeconds(selectedExercise.id, seconds);
        }}
        onRemove={() => {
          if (!selectedExercise) return;
          const target = selectedExercise;
          void confirmAction('Remove exercise?', `${target.name} will only be removed from this active workout.`, 'Remove', true).then((confirmed) => {
            if (confirmed) removeExercise(target.id);
            setExerciseMenuId(null);
          });
        }}
      />

      <SetActionsModal
        exercise={selectedSetExercise}
        set={selectedSet}
        preferredEffort={preferences.preferredEffort}
        onClose={() => setSetMenu(null)}
        onSetType={(type) => {
          if (setMenu) setSetType(setMenu.exerciseId, setMenu.setId, type);
        }}
        onSetRole={(role) => { if (setMenu) setSetRole(setMenu.exerciseId, setMenu.setId, role); }}
        onEffort={(mode, value) => {
          if (setMenu) updateSetEffort(setMenu.exerciseId, setMenu.setId, mode, value);
        }}
        onMove={(direction) => {
          if (setMenu) moveSet(setMenu.exerciseId, setMenu.setId, direction);
        }}
        onDelete={() => {
          if (setMenu) removeSet(setMenu.exerciseId, setMenu.setId);
          setSetMenu(null);
        }}
      />

      <RestTimerModal
        visible={restTimerOpen}
        seconds={restSeconds}
        durationSeconds={workout.restTimerDurationSeconds ?? restTimerSettings.defaultSeconds}
        running={restTimerRunning}
        paused={restTimerPaused}
        complete={Boolean(workout.restTimerCompletedAt)}
        sourceExerciseName={workout.exercises.find((exercise) => exercise.id === workout.restTimerSourceExerciseId)?.name}
        onClose={() => { acknowledgeRestTimerComplete(); setRestTimerOpen(false); }}
        onStart={() => setRestTimer(workout.restTimerDurationSeconds ?? restTimerSettings.defaultSeconds, workout.restTimerSourceExerciseId)}
        onAdjust={adjustRestTimer}
        onPause={pauseRestTimer}
        onResume={resumeRestTimer}
        onRestart={restartRestTimer}
        onSkip={() => { clearRestTimer(); setRestTimerOpen(false); }}
      />

      <NumericKeyboardAccessory />
    </View>
  );
}

function ExerciseCard({
  exercise,
  weightUnit, distanceUnit,
  supersetLabel,
  progress,
  onToggle,
  onUpdateValue,
  onCopyPrevious,
  onAddSet,
  onOpenSet,
  onOpenMenu,
  onUpdateNotes,
}: {
  exercise: WorkoutExercise;
  weightUnit: 'lb' | 'kg';
  distanceUnit: 'mi' | 'km';
  supersetLabel?: string;
  progress: ExerciseProgressSummary | null;
  onToggle: (setId: string) => void;
  onUpdateValue: (setId: string, field: WorkoutMetricField, value: number | undefined) => void;
  onCopyPrevious: (setId: string) => void;
  onAddSet: () => void;
  onOpenSet: (setId: string) => void;
  onOpenMenu: () => void;
  onUpdateNotes: (notes: string) => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  return (
    <View style={styles.exerciseCard}>
      <View style={styles.exerciseHeader}>
        <View style={styles.exerciseHeaderCopy}>
          {supersetLabel ? <Text style={styles.supersetBadge}>{supersetLabel}</Text> : null}
          <Text style={styles.exerciseName}>{exercise.name}</Text>
          <Text style={styles.exerciseTracking}>{exercise.exerciseType} · {exercise.sets.filter((set) => set.completed).length}/{exercise.sets.length} sets</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Open ${exercise.name} actions`} onPress={onOpenMenu} hitSlop={12} style={({ pressed }) => pressed && styles.pressed}>
          <Text style={styles.menu}>•••</Text>
        </Pressable>
      </View>

      <TextInput
        value={exercise.notes ?? ''}
        onChangeText={onUpdateNotes}
        accessibilityLabel={`Notes for ${exercise.name}`}
        placeholder="Exercise notes"
        placeholderTextColor={colors.textMuted}
        multiline
        style={styles.exerciseNotes}
      />

      <View style={styles.tableHeader}>
        <Text style={[styles.columnLabel, styles.setColumn]}>SET</Text>
        <Text style={[styles.columnLabel, styles.previousColumn]}>PREVIOUS</Text>
        {getMetricSlots(exercise.exerciseType).map((slot, slotIndex) => (
          <Text
            key={`${exercise.id}-header-${slotIndex}`}
            style={[styles.columnLabel, styles.valueColumn]}
          >
            {(slot?.label ?? '').replace('LB', weightUnit.toUpperCase()).replace('DIST', distanceUnit.toUpperCase())}
          </Text>
        ))}
        <Text style={[styles.columnLabel, styles.doneColumn]}>✓</Text>
      </View>

      {exercise.sets.map((set, index) => {
        const prLabels = getSetPrLabels(exercise.exerciseType, set, progress);
        return (
        <View key={set.id} style={styles.setBlock}>
          <View style={[styles.setRow, set.completed && styles.completedRow]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open controls for ${set.setRole ? roleLabel(set.setRole) : setTypeLabel(set.setType)} set`}
              onPress={() => onOpenSet(set.id)}
              style={({ pressed }) => [styles.setTypeButton, styles.setColumn, pressed && styles.pressed]}
            >
              <Text style={[styles.setNumber, ((set.setType ?? 'normal') !== 'normal' || Boolean(set.setRole)) && styles.specialSetNumber]}>{getSetLabel(exercise.sets, index)}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Copy previous values for ${exercise.name} set ${index + 1}`} disabled={[set.previousWeight, set.previousReps, set.previousDurationSeconds, set.previousDistance].every(v => v === undefined)} onPress={() => onCopyPrevious(set.id)} style={({ pressed }) => [styles.previousButton, styles.previousColumn, pressed && styles.previousButtonPressed]}>
              <Text style={styles.previousText}>
                {[set.previousWeight, set.previousReps, set.previousDurationSeconds, set.previousDistance].every(v => v === undefined) ? '—' : formatPreviousMetrics(exercise.exerciseType, set).replace(/\blb\b/g, weightUnit).replace(/\bdistance\b/g, distanceUnit)}
              </Text>
              {set.previousRir !== undefined || set.previousRpe !== undefined ? <Text style={styles.previousDetail}>{set.previousRir !== undefined ? `${set.previousRir} RIR` : `RPE ${set.previousRpe}`}</Text> : null}
              {set.previousAt !== undefined ? <Text style={styles.previousDetail}>{new Date(set.previousAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{set.previousMatch === 'unclassified' ? ' · untagged' : ''}</Text> : null}
            </Pressable>
            {getMetricSlots(exercise.exerciseType).map((slot, slotIndex) =>
              slot ? (
                <SetValueInput
                  key={`${set.id}-${slot.field}`}
                  value={set[slot.field]}
                  decimal={slot.decimal}
                  accessibilityLabel={`${exercise.name} set ${index + 1} ${slot.label}`}
                  onCommit={(value) => onUpdateValue(set.id, slot.field, value)}
                />
              ) : (
                <View key={`${set.id}-empty-${slotIndex}`} style={styles.valueColumn} />
              ),
            )}
            <Pressable accessibilityRole="checkbox" accessibilityLabel={`Complete ${exercise.name} set ${index + 1}`} accessibilityState={{ checked: set.completed }} onPress={() => onToggle(set.id)} style={({ pressed }) => [styles.checkButton, styles.doneColumn, set.completed && styles.checkButtonComplete, pressed && styles.pressed]}>
              <Text style={set.completed ? styles.checkComplete : styles.checkEmpty}>{set.completed ? '✓' : ''}</Text>
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Set ${index + 1} effort and set type for ${exercise.name}`} onPress={() => onOpenSet(set.id)} style={({ pressed }) => [styles.setMetaRow, pressed && styles.pressed]}>
            <Text style={styles.setMetaText}>{set.setRole ? roleLabel(set.setRole) : setTypeLabel(set.setType)}</Text>
            {prLabels.length > 0 ? (
              <View style={styles.prBadgeRow}>
                {prLabels.map((label) => (
                  <View key={`${set.id}-${label}`} style={styles.prBadge}>
                    <Text style={styles.prBadgeText}>{label}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            <Text style={styles.setMetaText}>{formatEffort(set)}</Text>
          </Pressable>
          {formatTargets(set.targets) ? <Text style={styles.targetDetail}>Target: {formatTargets(set.targets)}{targetResult(set) ? ` · ${targetResult(set)}` : ''}</Text> : null}
          {set.completed && set.setRole && set.previousMatch === 'role' && performanceDelta(set, { weight: set.previousWeight, reps: set.previousReps }, weightUnit) ? <Text style={styles.targetDetail}>vs previous {roleLabel(set.setRole).toLowerCase()}: {performanceDelta(set, { weight: set.previousWeight, reps: set.previousReps }, weightUnit)}</Text> : null}
        </View>
        );
      })}

      <Pressable accessibilityRole="button" onPress={onAddSet} style={({ pressed }) => [styles.addSetButton, pressed && styles.pressed]}>
        <Text style={styles.addSetLabel}>+ Add Set</Text>
      </Pressable>
    </View>
  );
}

function SetValueInput({ value, decimal = false, accessibilityLabel, onCommit }: { value?: number; decimal?: boolean; accessibilityLabel: string; onCommit: (value: number | undefined) => void }) {
  return <View style={[styles.valueBox, styles.valueColumn]}>
    <WorkoutNumberInput value={value} decimal={decimal} accessibilityLabel={accessibilityLabel} onCommit={onCommit} style={styles.valueInput} />
  </View>;
}

function ExercisePickerModal({ title, exercises, visible, disabledNames, onClose, onSelect }: { title: string; exercises: ExerciseDefinition[]; visible: boolean; disabledNames: string[]; onClose: () => void; onSelect: (exerciseId: string) => void }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'favorites' | 'custom'>('all');
  useEffect(() => { if (!visible) { setSearch(''); setFilter('all'); } }, [visible]);
  const normalized = search.trim().toLowerCase();
  const filtered = exercises.filter((exercise) => (filter === 'all' || (filter === 'favorites' ? exercise.favorite : exercise.isCustom)) && (!normalized || `${exercise.name} ${exercise.primaryMuscle} ${exercise.equipment}`.toLowerCase().includes(normalized))).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCardLarge}>
          <Text style={styles.modalTitle}>{title}</Text>
          <TextInput accessibilityLabel="Search exercise library" value={search} onChangeText={setSearch} placeholder="Search name, muscle, equipment…" placeholderTextColor={colors.textMuted} style={styles.pickerSearch} />
          <View style={styles.chipWrap}>
            {(['all', 'favorites', 'custom'] as const).map((item) => <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: filter === item }} onPress={() => setFilter(item)} style={[styles.chip, filter === item && styles.chipActive]}><Text style={[styles.chipText, filter === item && styles.chipTextActive]}>{item === 'all' ? 'All' : item === 'favorites' ? 'Favorites' : 'My exercises'}</Text></Pressable>)}
          </View>
          <ScrollView style={styles.exercisePickerList} keyboardShouldPersistTaps="handled">
            {filtered.map((exercise) => {
              const disabled = disabledNames.includes(exercise.name);
              return (
                <Pressable key={exercise.id} accessibilityRole="button" accessibilityLabel={`${disabled ? 'Already added' : title === 'Replace Exercise' ? 'Replace with' : 'Add'} ${exercise.name}`} accessibilityState={{ disabled }} disabled={disabled} onPress={() => onSelect(exercise.id)} style={({ pressed }) => [styles.pickerRow, disabled && styles.pickerRowAdded, pressed && styles.pressed]}>
                  <View style={styles.pickerCopy}>
                    <Text style={styles.pickerName}>{exercise.name}</Text>
                    <Text style={styles.pickerDetail}>{exercise.detail} · {exercise.exerciseType}</Text>
                  </View>
                  <Text style={disabled ? styles.addedLabel : styles.addLabel}>{disabled ? 'Added ✓' : title === 'Replace Exercise' ? 'Select' : '+ Add'}</Text>
                </Pressable>
              );
            })}
            {filtered.length === 0 ? <Text style={styles.modalBody}>No matching exercises.</Text> : null}
          </ScrollView>
          <PrimaryButton label="Done" onPress={onClose} variant="secondary" />
        </View>
      </View>
    </Modal>
  );
}

function SupersetPickerModal({ exercise, exercises, onClose, onSelect }: { exercise: WorkoutExercise | null; exercises: WorkoutExercise[]; onClose: () => void; onSelect: (exerciseId: string) => void }) {
  return (
    <Modal transparent visible={Boolean(exercise)} animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCardLarge}>
          <Text style={styles.modalTitle}>Build a Superset</Text>
          <Text style={styles.modalBody}>Choose an exercise to group with {exercise?.name}. Existing groups will merge automatically.</Text>
          <ScrollView style={styles.exercisePickerList}>
            {exercises.filter((item) => item.id !== exercise?.id).map((item) => (
              <Pressable key={item.id} onPress={() => onSelect(item.id)} style={({ pressed }) => [styles.pickerRow, pressed && styles.pressed]}>
                <View style={styles.pickerCopy}>
                  <Text style={styles.pickerName}>{item.name}</Text>
                  <Text style={styles.pickerDetail}>{item.supersetId ? 'Already grouped · supersets will merge' : item.exerciseType}</Text>
                </View>
                <Text style={styles.addLabel}>Select</Text>
              </Pressable>
            ))}
          </ScrollView>
          <PrimaryButton label="Cancel" onPress={onClose} variant="secondary" />
        </View>
      </View>
    </Modal>
  );
}


function RestTimerModal({ visible, seconds, durationSeconds, running, paused, complete, sourceExerciseName, onClose, onStart, onAdjust, onPause, onResume, onRestart, onSkip }: { visible: boolean; seconds: number; durationSeconds: number; running: boolean; paused: boolean; complete: boolean; sourceExerciseName?: string; onClose: () => void; onStart: () => void; onAdjust: (seconds: number) => void; onPause: () => void; onResume: () => void; onRestart: () => void; onSkip: () => void }) {
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>{complete ? 'Rest complete' : 'Rest Timer'}</Text>
          <Text style={styles.restTimerDisplay}>{complete ? 'GO' : formatDuration(seconds || durationSeconds)}</Text>
          <Text style={styles.modalBody}>
            {sourceExerciseName ? `Started after ${sourceExerciseName}. ` : ''}
            {complete ? 'Your next set is ready.' : paused ? 'Timer is paused and saved on this device.' : running ? 'The timer keeps counting while you move around LiftFlow.' : 'Start the shown timer or complete a set to start that exercise’s timer automatically.'}
          </Text>
          {!complete ? (
            <View style={styles.timerStepper}>
              <SmallAction label="−15 sec" disabled={!running && !paused} onPress={() => onAdjust(-15)} />
              <SmallAction label="+15 sec" disabled={!running && !paused} onPress={() => onAdjust(15)} />
            </View>
          ) : null}
          {!running && !paused && !complete ? <PrimaryButton label={`Start ${formatDuration(durationSeconds)}`} onPress={onStart} /> : null}
          {running ? <PrimaryButton label="Pause" onPress={onPause} variant="secondary" /> : null}
          {paused ? <PrimaryButton label="Resume" onPress={onResume} /> : null}
          {(running || paused || complete) ? <PrimaryButton label="Restart" onPress={onRestart} variant="secondary" /> : null}
          {(running || paused) ? <PrimaryButton label="Skip Rest" onPress={onSkip} variant="danger" /> : null}
          <PrimaryButton label={complete ? 'Ready for Next Set' : 'Close'} onPress={onClose} variant={complete ? 'primary' : 'secondary'} />
        </View>
      </View>
    </Modal>
  );
}

function ExerciseActionsModal({ exercise, canMoveUp, canMoveDown, canSuperset, restSeconds, onClose, onMove, onReplace, onSuperset, onRemoveFromSuperset, onRestSecondsChange, onRemove }: { exercise: WorkoutExercise | null; canMoveUp: boolean; canMoveDown: boolean; canSuperset: boolean; restSeconds: number; onClose: () => void; onMove: (direction: 'up' | 'down') => void; onReplace: () => void; onSuperset: () => void; onRemoveFromSuperset: () => void; onRestSecondsChange: (seconds: number) => void; onRemove: () => void }) {
  return (
    <Modal transparent visible={Boolean(exercise)} animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          {exercise ? (
            <>
              <Text style={styles.modalTitle}>{exercise.name}</Text>
              <Text style={styles.controlLabel}>Rest after completed sets</Text>
              <View style={styles.timerStepper}>
                <SmallAction label="−15 sec" onPress={() => onRestSecondsChange(Math.max(15, restSeconds - 15))} />
                <Text style={styles.timerStepperValue}>{formatDuration(restSeconds)}</Text>
                <SmallAction label="+15 sec" onPress={() => onRestSecondsChange(Math.min(3600, restSeconds + 15))} />
              </View>
              <View style={styles.horizontalButtons}>
                <SmallAction label="Move Up" disabled={!canMoveUp} onPress={() => onMove('up')} />
                <SmallAction label="Move Down" disabled={!canMoveDown} onPress={() => onMove('down')} />
              </View>
              <PrimaryButton label="Replace Exercise" onPress={onReplace} variant="secondary" />
              {canSuperset ? <PrimaryButton label={exercise.supersetId ? 'Add Another Superset Exercise' : 'Create Superset'} onPress={onSuperset} variant="secondary" /> : null}
              {exercise.supersetId ? <PrimaryButton label="Remove from Superset" onPress={onRemoveFromSuperset} variant="secondary" /> : null}
              <PrimaryButton label="Remove Exercise" onPress={onRemove} variant="danger" />
              <PrimaryButton label="Cancel" onPress={onClose} variant="secondary" />
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function SetActionsModal({ exercise, set, preferredEffort, onClose, onSetType, onSetRole, onEffort, onMove, onDelete }: { exercise: WorkoutExercise | null; set: WorkoutSet | null; preferredEffort: EffortMode | 'none'; onClose: () => void; onSetType: (type: WorkoutSetType) => void; onSetRole: (role?: SetRole) => void; onEffort: (mode: EffortMode | null, value?: number) => void; onMove: (direction: 'up' | 'down') => void; onDelete: () => void }) {
  const [effortMode, setEffortMode] = useState<EffortMode | null>(null);
  const [effortText, setEffortText] = useState('');
  useEffect(() => {
    if (set?.rpe !== undefined) { setEffortMode('rpe'); setEffortText(String(set.rpe)); }
    else if (set?.rir !== undefined) { setEffortMode('rir'); setEffortText(String(set.rir)); }
    else if (preferredEffort === 'rpe') { setEffortMode('rpe'); setEffortText(''); }
    else if (preferredEffort === 'rir') { setEffortMode('rir'); setEffortText(''); }
    else { setEffortMode(null); setEffortText(''); }
  }, [preferredEffort, set?.id, set?.rpe, set?.rir]);
  const commitEffort = () => {
    if (!effortMode || !effortText.trim()) { onEffort(null); return; }
    const value = Number(effortText.replace(',', '.'));
    if (Number.isFinite(value) && value >= 0 && value <= 10) onEffort(effortMode, value);
  };
  const closeModal = () => {
    commitEffort();
    Keyboard.dismiss();
    onClose();
  };
  const index = exercise && set ? exercise.sets.findIndex((item) => item.id === set.id) : -1;
  const visible = Boolean(exercise && set);

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={closeModal}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
        style={styles.keyboardModalRoot}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.setControlsCard}>
            {exercise && set ? (
              <>
                <View style={styles.setControlsHeader}>
                  <View style={styles.setControlsHeaderCopy}>
                    <Text style={styles.modalTitle}>Set Controls</Text>
                    <Text style={styles.modalBody}>{exercise.name}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close set controls"
                    hitSlop={12}
                    onPress={closeModal}
                    style={({ pressed }) => [styles.modalCloseButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.modalCloseLabel}>Close</Text>
                  </Pressable>
                </View>

                <ScrollView
                  automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
                  contentContainerStyle={styles.setControlsContent}
                  contentInsetAdjustmentBehavior="automatic"
                  keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
                  keyboardShouldPersistTaps="handled"
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  style={styles.setControlsScroll}
                >
                  <Text style={styles.controlLabel}>Set type</Text>
                  <View style={styles.chipWrap}>
                    {SET_TYPES.map((option) => (
                      <Pressable key={option.value} onPress={() => onSetType(option.value)} style={[styles.chip, (set.setType ?? 'normal') === option.value && styles.chipActive]}>
                        <Text style={(set.setType ?? 'normal') === option.value ? styles.chipTextActive : styles.chipText}>{option.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {(set.setType ?? 'normal') === 'normal' ? <>
                    <Text style={styles.controlLabel}>Set role</Text>
                    <View style={styles.horizontalButtons}>{([undefined, 'top', 'backoff'] as const).map(role => <SmallAction key={role ?? 'working'} label={roleLabel(role)} active={set.setRole === role} onPress={() => onSetRole(role)} />)}</View>
                  </> : null}
                  {formatTargets(set.targets) ? <Text style={styles.modalBody}>Planned: {formatTargets(set.targets)}</Text> : null}
                  <Text style={styles.controlLabel}>Actual effort</Text>
                  <View style={styles.horizontalButtons}>
                    <SmallAction label="None" active={effortMode === null} onPress={() => { setEffortMode(null); setEffortText(''); onEffort(null); }} />
                    <SmallAction label="RPE" active={effortMode === 'rpe'} onPress={() => { if (effortMode !== 'rpe') setEffortText(''); setEffortMode('rpe'); }} />
                    <SmallAction label="RIR" active={effortMode === 'rir'} onPress={() => { if (effortMode !== 'rir') setEffortText(''); setEffortMode('rir'); }} />
                  </View>
                  {effortMode ? (
                    <TextInput
                      value={effortText}
                      onChangeText={setEffortText}
                      onBlur={commitEffort}
                      onSubmitEditing={() => {
                        commitEffort();
                        Keyboard.dismiss();
                      }}
                      keyboardType="decimal-pad"
                      placeholder={effortMode === 'rpe' ? '0–10 RPE' : 'Reps in reserve'}
                      placeholderTextColor={colors.textMuted}
                      returnKeyType="done"
                      selectTextOnFocus
                      style={styles.effortInput}
                    />
                  ) : null}
                  <View style={styles.horizontalButtons}>
                    <SmallAction label="Move Up" disabled={index <= 0} onPress={() => onMove('up')} />
                    <SmallAction label="Move Down" disabled={index < 0 || index >= exercise.sets.length - 1} onPress={() => onMove('down')} />
                  </View>
                  <PrimaryButton label="Delete Set" onPress={onDelete} variant="danger" />
                </ScrollView>

                <View style={styles.setControlsFooter}>
                  <PrimaryButton label="Done" onPress={closeModal} variant="secondary" />
                </View>
              </>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SmallAction({ label, onPress, disabled = false, active = false }: { label: string; onPress: () => void; disabled?: boolean; active?: boolean }) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.smallAction, active && styles.smallActionActive, disabled && styles.disabled, pressed && styles.pressed]}>
      <Text style={[styles.smallActionText, active && styles.smallActionTextActive]}>{label}</Text>
    </Pressable>
  );
}

function WorkoutDialog({ type, completedSetCount, totalSetCount, canUpdateTemplate, onCancel, onDiscard, onFinish }: { type: DialogType; completedSetCount: number; totalSetCount: number; canUpdateTemplate: boolean; onCancel: () => void; onDiscard: () => void; onFinish: (updateTemplate: boolean) => void }) {
  return (
    <Modal transparent visible={type !== null} animationType="fade" onRequestClose={onCancel}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          {type === 'discard' ? (
            <>
              <Text style={styles.modalTitle}>Discard workout?</Text>
              <Text style={styles.modalBody}>This active workout will be removed. Saved templates stay unchanged.</Text>
              <PrimaryButton label="Cancel" onPress={onCancel} variant="secondary" />
              <PrimaryButton label="Discard Workout" onPress={onDiscard} variant="danger" />
            </>
          ) : null}
          {type === 'finish' ? (
            <>
              <Text style={styles.modalTitle}>Finish workout?</Text>
              <Text style={styles.modalBody}>{completedSetCount} of {totalSetCount} sets are complete. Your history records the session; the saved workout stays unchanged unless you choose to update it.</Text>
              <PrimaryButton label="Continue Workout" onPress={onCancel} variant="secondary" />
              {canUpdateTemplate ? (
                <>
                  <PrimaryButton label="Finish Workout" onPress={() => onFinish(false)} />
                  <PrimaryButton label="Finish & Update Saved Workout" onPress={() => onFinish(true)} variant="secondary" />
                </>
              ) : <PrimaryButton label="Finish Workout" onPress={() => onFinish(false)} />}
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function getSetLabel(sets: WorkoutSet[], index: number) {
  const type = sets[index].setType ?? 'normal';
  if (type === 'normal' && sets[index].setRole === 'top') return 'T';
  if (type === 'normal' && sets[index].setRole === 'backoff') return 'B';
  if (type === 'warmup') return 'W';
  if (type === 'drop') return 'D';
  if (type === 'failure') return 'F';
  if (type === 'amrap') return 'A';
  return String(sets.slice(0, index + 1).filter((set) => (set.setType ?? 'normal') === 'normal').length);
}

function setTypeLabel(type: WorkoutSetType | undefined) {
  return SET_TYPES.find((item) => item.value === (type ?? 'normal'))?.label ?? 'Working';
}

function formatEffort(set: WorkoutSet) {
  if (set.rpe !== undefined) return `RPE ${set.rpe}`;
  if (set.rir !== undefined) return `RIR ${set.rir}`;
  return '+ Effort';
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.background },
  topBarSide: { width: 74, minHeight: 48, justifyContent: 'center' },
  topBarSideLeft: { alignItems: 'flex-start' },
  topBarSideRight: { alignItems: 'flex-end' },
  close: { color: colors.text, fontSize: 30, lineHeight: 34, fontWeight: '700' },
  restButton: { backgroundColor: colors.surfaceElevated, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  restText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  restTimerDisplay: { color: colors.primary, fontSize: 46, fontWeight: '900', textAlign: 'center', letterSpacing: 1 },
  finish: { color: colors.primary, fontSize: 16, fontWeight: '900' },
  pressed: { opacity: 0.65 },
  disabled: { opacity: 0.35 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md, width: '100%', maxWidth: 820, alignSelf: 'center' },
  sessionSummary: { flexDirection: 'row', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingVertical: spacing.sm, marginTop: spacing.sm },
  sessionStat: { flex: 1, alignItems: 'center', gap: 5 },
  statLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800' },
  statValue: { color: colors.text, fontSize: 19, fontWeight: '900', fontVariant: ['tabular-nums'] },
  progressTrack: { height: 5, backgroundColor: colors.border, overflow: 'hidden', borderRadius: radius.pill, marginTop: spacing.xs },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: radius.pill },
  pickerSearch: { minHeight: 46, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, backgroundColor: colors.surfaceElevated, paddingHorizontal: spacing.sm, color: colors.text, fontSize: 15 },
  workoutHeader: { gap: 4 },
  workoutName: { color: colors.text, fontSize: 30, fontWeight: '900' },
  workoutNameInput: { paddingVertical: 0, paddingHorizontal: 0 },
  elapsed: { color: colors.text, fontSize: 17, fontWeight: '700' },
  muted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  workoutNotes: { minHeight: 48, maxHeight: 110, color: colors.text, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 14, marginTop: spacing.sm },
  saveStatus: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: 5 },
  saveStatusError: { color: colors.danger },
  emptyCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  noWorkout: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
  emptyTitle: { color: colors.text, fontSize: 21, fontWeight: '900' },
  exerciseCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md },
  exerciseHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: spacing.sm },
  exerciseHeaderCopy: { flex: 1, paddingRight: spacing.sm },
  supersetBadge: { alignSelf: 'flex-start', color: colors.primary, backgroundColor: colors.surfaceElevated, borderColor: colors.primary, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3, fontSize: 10, fontWeight: '900', marginBottom: 5 },
  exerciseName: { color: colors.text, fontSize: 20, fontWeight: '900' },
  exerciseTracking: { color: colors.primary, fontSize: 12, fontWeight: '800', marginTop: 2 },
  exerciseNote: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  exerciseNotes: { minHeight: 42, color: colors.text, backgroundColor: colors.surfaceElevated, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.sm, paddingVertical: 8, marginBottom: spacing.sm },
  menu: { color: colors.textMuted, fontSize: 18, fontWeight: '900' },
  tableHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6, gap: 5 },
  columnLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '900', textAlign: 'center' },
  setColumn: { width: 42 },
  previousColumn: { flex: 1.3 },
  valueColumn: { flex: 1 },
  doneColumn: { width: 42 },
  setBlock: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  setRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 5 },
  completedRow: { backgroundColor: 'rgba(91, 217, 137, 0.08)' },
  setTypeButton: { alignItems: 'center', justifyContent: 'center', minHeight: 38, borderRadius: radius.sm, backgroundColor: colors.surfaceElevated },
  setNumber: { color: colors.text, fontSize: 15, fontWeight: '900' },
  specialSetNumber: { color: colors.primary },
  previousButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  previousDetail: { color: colors.textMuted, fontSize: 9, textAlign: 'center' },
  targetDetail: { color: colors.primary, fontSize: 11, paddingLeft: 47, paddingRight: 6, paddingBottom: 7 },
  previousButtonPressed: { backgroundColor: colors.surfaceElevated },
  previousText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  valueBox: { minHeight: 38, backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, justifyContent: 'center' },
  valueInput: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center', paddingVertical: 6, paddingHorizontal: 2 },
  checkButton: { minHeight: 38, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  checkButtonComplete: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkComplete: { color: colors.background, fontSize: 17, fontWeight: '900' },
  checkEmpty: { color: colors.textMuted },
  setMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingHorizontal: 47, paddingBottom: 8 },
  setMetaText: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  prBadgeRow: { flex: 1, flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 4 },
  prBadge: { backgroundColor: 'rgba(100, 217, 139, 0.15)', borderColor: colors.primary, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 3 },
  prBadgeText: { color: colors.primary, fontSize: 9, fontWeight: '900' },
  addSetButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceElevated },
  addSetLabel: { color: colors.primary, fontSize: 14, fontWeight: '900' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  modalCard: { width: '100%', maxWidth: 500, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  modalCardLarge: { width: '100%', maxWidth: 560, maxHeight: '86%', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  keyboardModalRoot: { flex: 1 },
  setControlsCard: { width: '100%', maxWidth: 560, maxHeight: '88%', overflow: 'hidden', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.lg },
  setControlsHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  setControlsHeaderCopy: { flex: 1 },
  modalCloseButton: { minHeight: 40, minWidth: 58, alignItems: 'flex-end', justifyContent: 'center' },
  modalCloseLabel: { color: colors.primary, fontSize: 15, fontWeight: '900' },
  setControlsScroll: { flexShrink: 1 },
  setControlsContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md, gap: spacing.sm },
  setControlsFooter: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  modalTitle: { color: colors.text, fontSize: 24, fontWeight: '900' },
  modalBody: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  exercisePickerList: { maxHeight: 480 },
  pickerRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingVertical: spacing.sm },
  pickerRowAdded: { opacity: 0.4 },
  pickerCopy: { flex: 1 },
  pickerName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  pickerDetail: { color: colors.textMuted, fontSize: 13, marginTop: 3 },
  addLabel: { color: colors.primary, fontSize: 13, fontWeight: '900' },
  addedLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  horizontalButtons: { flexDirection: 'row', gap: spacing.sm },
  timerStepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  timerStepperValue: { minWidth: 74, color: colors.text, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  smallAction: { flex: 1, minHeight: 44, borderRadius: radius.md, backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  smallActionActive: { borderColor: colors.primary },
  smallActionText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  smallActionTextActive: { color: colors.primary },
  controlLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '900', marginTop: spacing.md, marginBottom: spacing.sm, textTransform: 'uppercase' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 9, backgroundColor: colors.surfaceElevated, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  chipActive: { borderColor: colors.primary },
  chipText: { color: colors.text, fontWeight: '700' },
  chipTextActive: { color: colors.primary, fontWeight: '900' },
  effortInput: { color: colors.text, backgroundColor: colors.surfaceElevated, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, minHeight: 48, marginVertical: spacing.sm },
});
