import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  KeyboardAwareModal,
  NUMERIC_KEYBOARD_ACCESSORY_ID,
} from '@/components/KeyboardAwareModal';
import { PrimaryButton } from '@/components/PrimaryButton';
import { WorkoutNumberInput } from '@/components/WorkoutNumberInput';
import { SectionCard } from '@/components/SectionCard';
import { ExerciseDefinition, ExerciseType } from '@/constants/exercises';
import { colors, radius, spacing } from '@/constants/theme';
import {
  CreateExerciseInput,
  CreateTemplateInput,
  UpdateTemplateInput,
  useActiveWorkout,
  WorkoutExercise,
  WorkoutFolder,
  WorkoutSet,
  WorkoutTemplate,
} from '@/context/ActiveWorkoutContext';
import {
  EXERCISE_TYPE_OPTIONS,
  exerciseTypeUsesDistance,
  exerciseTypeUsesDuration,
  exerciseTypeUsesReps,
  exerciseTypeUsesWeight,
  formatSetMetrics,
  getMetricSlots,
  type WorkoutMetricField,
} from '@/lib/exerciseTracking';
import { showPrototypeNotice } from '@/lib/prototypeNotice';
import { confirmAction as askConfirmation } from '@/lib/settingsDialogs';
import { createUuid } from '@/lib/ids';
import { formatTargetRange, formatTargets, normalizeSetTargets, parseTargetRange, roleLabel, targetsFromPlanNotes, templateTargets, type SetRole, type SetTargets } from '@/lib/setTargets';
import { makePlannedExercise, getWeekRoutineIds } from '@/lib/workoutPlanning';

export default function WorkoutsScreen() {
  const router = useRouter();
  const {
    exercises,
    folders,
    templates,
    incompleteWorkouts,
    completedWorkouts,
    createExercise,
    createFolder,
    renameFolder,
    deleteFolder,
    moveFolder,
    setFolderArchived,
    createTemplate,
    updateTemplate,
    duplicateTemplate,
    moveTemplate,
    moveTemplateToFolder,
    setTemplateArchived,
    deleteTemplate,
    startWorkout,
    resumeIncompleteWorkout,
    deleteIncompleteWorkout,
    workout,
    restTimerSettings,
  } = useActiveWorkout();
  const [selectedTemplate, setSelectedTemplate] = useState<WorkoutTemplate | null>(null);
  const [newWorkoutPlan, setNewWorkoutPlan] = useState<string | null>(null);
  const [planFilter, setPlanFilter] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<WorkoutTemplate | null>(null);
  const [templateActions, setTemplateActions] = useState<WorkoutTemplate | null>(null);
  const [folderActions, setFolderActions] = useState<WorkoutFolder | null>(null);
  const [folderEditor, setFolderEditor] = useState<WorkoutFolder | 'new' | null>(null);
  const [moveTarget, setMoveTarget] = useState<WorkoutTemplate | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState('');
  const loggedRoutineIds = useMemo(() => getWeekRoutineIds(completedWorkouts), [completedWorkouts]);

  const availableExercises = useMemo(
    () => exercises.filter((exercise) => !exercise.archived),
    [exercises],
  );
  const activeFolders = useMemo(() => folders.filter((folder) => !folder.archived), [folders]);
  const archivedFolders = useMemo(() => folders.filter((folder) => folder.archived), [folders]);
  const archivedFolderNames = useMemo(
    () => new Set(archivedFolders.map((folder) => folder.name)),
    [archivedFolders],
  );
  const selectedPlan = planFilter !== null && (planFilter === '' || activeFolders.some((folder) => folder.name === planFilter)) ? planFilter : null;
  const activeTemplates = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return templates.filter((template) =>
      !template.archived &&
      !archivedFolderNames.has(template.folder) &&
      (selectedPlan === null || template.folder === selectedPlan) &&
      (!normalizedQuery ||
        template.name.toLowerCase().includes(normalizedQuery) ||
        template.folder.toLowerCase().includes(normalizedQuery) ||
        template.exercises.some((exercise) => exercise.name.toLowerCase().includes(normalizedQuery))),
    );
  }, [archivedFolderNames, query, selectedPlan, templates]);
  const archivedTemplates = useMemo(
    () => templates.filter((template) => template.archived && !archivedFolderNames.has(template.folder)),
    [archivedFolderNames, templates],
  );
  const unfiledTemplates = useMemo(
    () => activeTemplates.filter((template) => !template.folder),
    [activeTemplates],
  );
  const recentTemplates = useMemo(() => {
    const usedIds = completedWorkouts
      .filter((item) => item.sourceTemplateId)
      .sort((left, right) => right.startedAt - left.startedAt)
      .map((item) => item.sourceTemplateId as string);
    return usedIds.map((id) => activeTemplates.find((template) => template.id === id))
      .filter((template, index, list) =>
        Boolean(template) && list.findIndex((candidate) => candidate?.id === template?.id) === index,
      )
      .slice(0, 3) as WorkoutTemplate[];
  }, [activeTemplates, completedWorkouts]);

  const begin = (template: WorkoutTemplate) => {
    if (workout) {
      setSelectedTemplate(null);
      showPrototypeNotice(
        'Workout already in progress',
        `${workout.name} is still active. Resume or discard it before starting another workout.`,
      );
      router.push('/active-workout');
      return;
    }

    startWorkout(template.name, template.id);
    setSelectedTemplate(null);
    router.push('/active-workout');
  };

  const startEmpty = () => {
    if (workout) {
      showPrototypeNotice(
        'Workout already in progress',
        `${workout.name} is still active. Resume or discard it before starting another workout.`,
      );
      router.push('/active-workout');
      return;
    }

    startWorkout(getEmptyWorkoutName());
    router.push('/active-workout');
  };

  const saveExercise = (input: CreateExerciseInput) => {
    const duplicate = exercises.some(
      (exercise) => exercise.name.trim().toLowerCase() === input.name.trim().toLowerCase(),
    );

    if (duplicate) {
      showPrototypeNotice(
        'Exercise already exists',
        'Choose the existing exercise from the list or use a different name.',
      );
      return null;
    }

    return createExercise(input);
  };

  const saveTemplate = (input: CreateTemplateInput) => {
    const duplicate = templates.some(
      (template) =>
        !template.archived &&
        template.name.trim().toLowerCase() === input.name.trim().toLowerCase() &&
        template.folder.trim().toLowerCase() === input.folder.trim().toLowerCase(),
    );

    if (duplicate) {
      showPrototypeNotice(
        'Template already exists',
        'A template with that name already exists in this folder.',
      );
      return false;
    }

    const template = createTemplate(input);
    if (!template) {
      showPrototypeNotice('Workout could not be saved', 'Give your workout a name and add at least one set and exercise.');
      return false;
    }
    setNewWorkoutPlan(null);
    setQuery('');
    setPlanFilter(template.folder || null);
    setSelectedTemplate(null);
    return true;
  };

  const saveUpdatedTemplate = (input: UpdateTemplateInput) => {
    const duplicate = templates.some(
      (template) =>
        template.id !== input.id &&
        !template.archived &&
        template.name.trim().toLowerCase() === input.name.trim().toLowerCase() &&
        template.folder.trim().toLowerCase() === input.folder.trim().toLowerCase(),
    );

    if (duplicate) {
      showPrototypeNotice(
        'Template already exists',
        'A template with that name already exists in this folder.',
      );
      return false;
    }

    const updated = updateTemplate(input);
    if (!updated) {
      showPrototypeNotice(
        'Template could not be saved',
        'Keep at least one exercise and give the template a name.',
      );
      return false;
    }

    setEditingTemplate(null);
    setQuery('');
    setPlanFilter(updated.folder || null);
    setSelectedTemplate(null);
    return true;
  };

  const editTemplate = (template: WorkoutTemplate) => {
    setTemplateActions(null);
    setSelectedTemplate(null);
    setEditingTemplate(template);
  };

  const removeTemplate = (template: WorkoutTemplate) => {
    confirmAction(
      `Delete ${template.name}?`,
      'This permanently removes only the saved template. Exercises and completed workout history stay untouched.',
      'Delete Template',
      () => {
        const deleted = deleteTemplate(template.id);
        if (!deleted) {
          showPrototypeNotice('Template was not deleted', 'LiftFlow could not find that template.');
          return;
        }
        if (selectedTemplate?.id === template.id) setSelectedTemplate(null);
        if (editingTemplate?.id === template.id) setEditingTemplate(null);
        setTemplateActions(null);
      },
    );
  };

  const duplicate = (template: WorkoutTemplate) => {
    const copy = duplicateTemplate(template.id);
    setTemplateActions(null);
    if (!copy) {
      showPrototypeNotice('Template was not duplicated', 'LiftFlow could not find that template.');
      return;
    }
    setSelectedTemplate(copy);
  };

  const archive = (template: WorkoutTemplate) => {
    setTemplateArchived(template.id, true);
    setTemplateActions(null);
    setSelectedTemplate(null);
  };

  const restore = (template: WorkoutTemplate) => {
    setTemplateArchived(template.id, false);
  };

  const saveFolder = (name: string) => {
    if (folderEditor === 'new') {
      const created = createFolder(name);
      if (!created) {
        showPrototypeNotice('Folder could not be created', 'Use a unique folder name.');
        return false;
      }
      setFolderEditor(null);
      setPlanFilter(created.name);
      setQuery('');
      return true;
    }
    if (!folderEditor) return false;
    const renamed = renameFolder(folderEditor.id, name);
    if (!renamed) {
      showPrototypeNotice('Folder could not be renamed', 'Use a unique folder name.');
      return false;
    }
    setFolderEditor(null);
    setFolderActions(null);
    return true;
  };

  const removeFolder = (folder: WorkoutFolder) => {
    confirmAction(
      `Delete ${folder.name}?`,
      'Only empty folders can be deleted. Move, archive, or delete its templates first.',
      'Delete Folder',
      () => {
        if (!deleteFolder(folder.id)) {
          showPrototypeNotice('Folder is not empty', 'Move, archive, or delete every template in this folder first.');
          return;
        }
        setFolderActions(null);
      },
    );
  };

  return (
    <>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.workoutHero}>
          <Text style={styles.heroTitle}>Your training</Text>
          <PrimaryButton label={workout ? 'Resume Active Workout' : 'Start Empty Workout'} onPress={workout ? () => router.push('/active-workout') : startEmpty} />
          <View style={styles.twoButtonRow}>
            <PrimaryButton label="+ New Plan" variant="secondary" style={styles.halfButton} onPress={() => setFolderEditor('new')} />
            <PrimaryButton label="+ New Workout" style={styles.halfButton} onPress={() => setNewWorkoutPlan(selectedPlan ?? '')} />
          </View>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.planFilterRow}>
          {[{ name: 'All plans', value: null }, ...activeFolders.map((folder) => ({ name: folder.name, value: folder.name })), { name: 'Unfiled', value: '' }].map((choice) => (
            <Pressable key={choice.value === null ? 'all' : `plan-${choice.value}`} accessibilityRole="button" accessibilityState={{ selected: selectedPlan === choice.value }} onPress={() => setPlanFilter(choice.value)} style={[styles.planChip, selectedPlan === choice.value && styles.planChipSelected]}>
              <Text style={[styles.planChipLabel, selectedPlan === choice.value && styles.planChipLabelSelected]}>{choice.name}</Text>
            </Pressable>
          ))}
        </ScrollView>

        <TextInput
          accessibilityLabel="Search workouts"
          value={query}
          onChangeText={setQuery}
          placeholder="Search workouts, plans, or exercises"
          placeholderTextColor={colors.textMuted}
          style={styles.search}
        />

        {incompleteWorkouts.length > 0 ? (
          <SectionCard title={`Incomplete Workouts · ${incompleteWorkouts.length}`}>
            {incompleteWorkouts.map((incomplete) => (
              <View key={incomplete.id} style={styles.incompleteRow}>
                <View style={styles.workoutCopy}>
                  <Text style={styles.workoutName}>{incomplete.name}</Text>
                  <Text style={styles.workoutDetail}>{incomplete.exercises.length} exercises · saved {formatSavedWorkoutTime(incomplete.savedAt)}</Text>
                </View>
                <Pressable onPress={() => {
                  if (workout) {
                    showPrototypeNotice('Workout already in progress', `${workout.name} must be finished or saved for later first.`);
                    router.push('/active-workout');
                    return;
                  }
                  if (resumeIncompleteWorkout(incomplete.id)) router.push('/active-workout');
                }} style={styles.compactActionButton}>
                  <Text style={styles.compactActionLabel}>Resume</Text>
                </Pressable>
                <Pressable onPress={() => confirmAction('Delete incomplete workout?', `${incomplete.name} and its unfinished sets will be removed.`, 'Delete', () => deleteIncompleteWorkout(incomplete.id))} style={[styles.compactActionButton, styles.compactDangerButton]}>
                  <Text style={styles.compactDangerLabel}>Delete</Text>
                </Pressable>
              </View>
            ))}
          </SectionCard>
        ) : null}

        {recentTemplates.length > 0 && selectedPlan === null && !query.trim() ? (
          <SectionCard title="Recent">
            {recentTemplates.map((template) => (
              <WorkoutRow
                key={`recent-${template.id}`}
                template={template}
                onPreview={() => setSelectedTemplate(template)}
                onManage={() => setTemplateActions(template)}
                onStart={() => begin(template)}
              />
            ))}
          </SectionCard>
        ) : null}

        {activeFolders.filter((folder) => selectedPlan === null || selectedPlan === folder.name).map((folder) => {
          const folderTemplates = activeTemplates.filter((template) => template.folder === folder.name);
          const allFolderTemplates = templates.filter((template) => !template.archived && template.folder === folder.name);
          if (query.trim() && folderTemplates.length === 0) return null;
          const logged = allFolderTemplates.filter((template) => loggedRoutineIds.has(template.id)).length;
          return (
            <SectionCard
              key={folder.id}
              title={folder.name}
              headerRight={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Manage ${folder.name} folder`}
                  onPress={() => setFolderActions(folder)}
                  hitSlop={8}
                  style={({ pressed }) => [styles.folderManageButton, pressed && styles.pressed]}
                >
                  <Text style={styles.folderManageLabel}>•••</Text>
                </Pressable>
              }
            >
              <View style={styles.planSummary}>
                <View style={styles.planSummaryCopy}>
                  <Text style={styles.planCount}>{allFolderTemplates.length} workout{allFolderTemplates.length === 1 ? '' : 's'}</Text>
                  <Text style={styles.workoutDetail}>{logged} of {allFolderTemplates.length} logged this week</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Add workout to ${folder.name}`} onPress={() => setNewWorkoutPlan(folder.name)} style={styles.planAddButton}>
                  <Ionicons name="add" size={19} color={colors.primary} />
                  <Text style={styles.planAddText}>Workout</Text>
                </Pressable>
              </View>
              {allFolderTemplates.length > 0 ? <View style={styles.planProgressTrack}><View style={[styles.planProgressFill, { width: `${Math.round(logged / allFolderTemplates.length * 100)}%` }]} /></View> : null}
              {folderTemplates.length > 0 ? folderTemplates.map((template) => (
                <WorkoutRow
                  key={template.id}
                  template={template}
                  onPreview={() => setSelectedTemplate(template)}
                  onManage={() => setTemplateActions(template)}
                  onStart={() => begin(template)}
                  logged={loggedRoutineIds.has(template.id)}
                />
              )) : <Text style={styles.emptyFolderText}>Add your first workout to this plan.</Text>}
            </SectionCard>
          );
        })}

        {unfiledTemplates.length > 0 ? (
          <SectionCard title="Unfiled Workouts">
            {unfiledTemplates.map((template) => (
              <WorkoutRow
                key={template.id}
                template={template}
                onPreview={() => setSelectedTemplate(template)}
                onManage={() => setTemplateActions(template)}
                onStart={() => begin(template)}
              />
            ))}
          </SectionCard>
        ) : null}

        {query.trim() && activeTemplates.length === 0 ? (
          <SectionCard title="No matching workouts">
            <Text style={styles.emptyFolderText}>Try another search or clear the search field.</Text>
            <PrimaryButton label="Clear Search" onPress={() => setQuery('')} variant="secondary" />
          </SectionCard>
        ) : null}

        {activeFolders.length === 0 && unfiledTemplates.length === 0 && !query.trim() ? (
          <SectionCard title="No saved workouts">
            <Text style={styles.workoutDetail}>Create a plan for your training split, or save a standalone workout.</Text>
          </SectionCard>
        ) : null}

        {archivedTemplates.length > 0 ? (
          <SectionCard title={`Archived Workouts · ${archivedTemplates.length}`}>
            <PrimaryButton
              label={showArchived ? 'Hide Archived Workouts' : 'Show Archived Workouts'}
              onPress={() => setShowArchived((current) => !current)}
              variant="secondary"
            />
            {showArchived ? archivedTemplates.map((template) => (
              <View key={template.id} style={styles.archivedRow}>
                <View style={styles.workoutCopy}>
                  <Text style={styles.workoutName}>{template.name}</Text>
                  <Text style={styles.workoutDetail}>{template.folder} · {template.detail}</Text>
                </View>
                <Pressable onPress={() => restore(template)} style={styles.compactActionButton}>
                  <Text style={styles.compactActionLabel}>Restore</Text>
                </Pressable>
                <Pressable onPress={() => removeTemplate(template)} style={[styles.compactActionButton, styles.compactDangerButton]}>
                  <Text style={styles.compactDangerLabel}>Delete</Text>
                </Pressable>
              </View>
            )) : null}
          </SectionCard>
        ) : null}

        {archivedFolders.length > 0 ? (
          <SectionCard title={`Archived Plans · ${archivedFolders.length}`}>
            {archivedFolders.map((folder) => {
              const count = templates.filter((template) => template.folder === folder.name).length;
              return (
                <View key={folder.id} style={styles.archivedRow}>
                  <View style={styles.workoutCopy}>
                    <Text style={styles.workoutName}>{folder.name}</Text>
                    <Text style={styles.workoutDetail}>{count} template{count === 1 ? '' : 's'} preserved</Text>
                  </View>
                  <Pressable onPress={() => setFolderArchived(folder.id, false)} style={styles.compactActionButton}>
                    <Text style={styles.compactActionLabel}>Restore</Text>
                  </Pressable>
                  {count === 0 ? (
                    <Pressable onPress={() => removeFolder(folder)} style={[styles.compactActionButton, styles.compactDangerButton]}>
                      <Text style={styles.compactDangerLabel}>Delete</Text>
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </SectionCard>
        ) : null}
      </ScrollView>

      <TemplatePreviewModal
        template={selectedTemplate}
        historyCount={selectedTemplate ? completedWorkouts.filter((item) => item.sourceTemplateId === selectedTemplate.id).length : 0}
        onClose={() => setSelectedTemplate(null)}
        onStart={() => selectedTemplate && begin(selectedTemplate)}
        onEdit={() => selectedTemplate && editTemplate(selectedTemplate)}
        onHistory={() => {
          if (!selectedTemplate) return;
          const templateId = selectedTemplate.id;
          setSelectedTemplate(null);
          router.push({ pathname: '/(tabs)/history', params: { templateId } });
        }}
      />

      <TemplateActionsModal
        template={templateActions}
        onClose={() => setTemplateActions(null)}
        onPreview={() => {
          if (!templateActions) return;
          setSelectedTemplate(templateActions);
          setTemplateActions(null);
        }}
        onEdit={() => templateActions && editTemplate(templateActions)}
        onDuplicate={() => templateActions && duplicate(templateActions)}
        onMove={() => {
          if (!templateActions) return;
          setMoveTarget(templateActions);
          setTemplateActions(null);
        }}
        onMoveUp={() => {
          if (!templateActions) return;
          moveTemplate(templateActions.id, 'up');
          setTemplateActions(null);
        }}
        onMoveDown={() => {
          if (!templateActions) return;
          moveTemplate(templateActions.id, 'down');
          setTemplateActions(null);
        }}
        onArchive={() => templateActions && archive(templateActions)}
        onDelete={() => templateActions && removeTemplate(templateActions)}
      />

      <FolderActionsModal
        folder={folderActions}
        onClose={() => setFolderActions(null)}
        onRename={() => {
          if (folderActions) setFolderEditor(folderActions);
          setFolderActions(null);
        }}
        onMoveUp={() => {
          if (!folderActions) return;
          moveFolder(folderActions.id, 'up');
          setFolderActions(null);
        }}
        onMoveDown={() => {
          if (!folderActions) return;
          moveFolder(folderActions.id, 'down');
          setFolderActions(null);
        }}
        onArchive={() => {
          if (!folderActions) return;
          setFolderArchived(folderActions.id, true);
          setFolderActions(null);
        }}
        onDelete={() => folderActions && removeFolder(folderActions)}
      />

      {folderEditor ? <FolderNameModal
        key={folderEditor === 'new' ? 'new' : folderEditor.id}
        mode={folderEditor === 'new' ? 'create' : 'rename'}
        folder={folderEditor === 'new' ? null : folderEditor}
        visible
        onClose={() => setFolderEditor(null)}
        onSave={saveFolder}
      /> : null}

      <MoveTemplateModal
        template={moveTarget}
        folders={activeFolders}
        onClose={() => setMoveTarget(null)}
        onMove={(folderName) => {
          if (!moveTarget) return;
          moveTemplateToFolder(moveTarget.id, folderName);
          setMoveTarget(null);
        }}
      />

      {newWorkoutPlan !== null || editingTemplate ? <TemplateEditorModal
        key={editingTemplate?.id ?? 'new-workout'}
        exercises={availableExercises}
        folders={activeFolders}
        template={editingTemplate}
        initialFolder={newWorkoutPlan ?? ''}
        globalDefaultRestSeconds={restTimerSettings.defaultSeconds}
        onCreateExercise={saveExercise}
        onClose={() => { setNewWorkoutPlan(null); setEditingTemplate(null); }}
        onSave={(draft) => editingTemplate ? saveUpdatedTemplate({ ...draft, id: editingTemplate.id }) : saveTemplate(draft)}
      /> : null}
    </>
  );
}

function WorkoutRow({
  template,
  onPreview,
  onManage,
  onStart,
  logged = false,
}: {
  template: WorkoutTemplate;
  onPreview: () => void;
  onManage: () => void;
  onStart: () => void;
  logged?: boolean;
}) {
  return (
    <View style={styles.workoutRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Preview ${template.name}`}
        onPress={onPreview}
        style={({ pressed }) => [styles.workoutCopy, pressed && styles.pressed]}
      >
        <View style={styles.workoutNameRow}><Text style={styles.workoutName}>{template.name}</Text>{logged ? <Ionicons accessibilityLabel="Logged this week" name="checkmark-circle" color={colors.primary} size={17} /> : null}</View>
        <Text style={styles.workoutDetail}>{template.detail}</Text>
        <Text style={styles.workoutDetail} numberOfLines={2}>{template.exercises.slice(0, 3).map((exercise) => exercise.name).join(' · ')}{template.exercises.length > 3 ? ` +${template.exercises.length - 3}` : ''}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Manage ${template.name}`}
        onPress={onManage}
        hitSlop={8}
        style={({ pressed }) => [styles.manageButton, pressed && styles.pressed]}
      >
        <Text style={styles.manageButtonLabel}>•••</Text>
      </Pressable>
      <PrimaryButton label="Start" onPress={onStart} style={styles.startButton} />
    </View>
  );
}

function TemplatePreviewModal({
  template,
  historyCount,
  onClose,
  onStart,
  onEdit,
  onHistory,
}: {
  template: WorkoutTemplate | null;
  historyCount: number;
  onClose: () => void;
  onStart: () => void;
  onEdit: () => void;
  onHistory: () => void;
}) {
  return (
    <Modal transparent visible={Boolean(template)} animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          {template ? (
            <>
              <Text style={styles.modalTitle}>{template.name}</Text>
              {template.folder ? <Text style={styles.folder}>{template.folder}</Text> : null}
              <Text style={styles.modalDetail}>{template.detail}</Text>
              <ScrollView style={styles.exerciseList}>
                {template.exercises.map((exercise) => (
                  <View key={exercise.id} style={styles.previewExercise}>
                    {exercise.supersetId ? <Text style={styles.templateSupersetBadge}>SUPERSET</Text> : null}
                    <Text style={styles.exerciseName}>{exercise.name}</Text>
                    {exercise.sets.map((set, index) => (
                      <Text key={set.id} style={styles.previewSetText}>
                        {getSetDisplayName(exercise.sets, index)}: {formatTemplateSet(set, exercise.exerciseType)}
                      </Text>
                    ))}
                  </View>
                ))}
              </ScrollView>
              <View style={styles.twoButtonRow}>
                <PrimaryButton label={`History (${historyCount})`} onPress={onHistory} variant="secondary" style={styles.halfButton} />
                <PrimaryButton label="Edit Workout" onPress={onEdit} variant="secondary" style={styles.halfButton} />
              </View>
              <PrimaryButton label="Start Workout" onPress={onStart} />
              <PrimaryButton label="Close" onPress={onClose} variant="secondary" />
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function TemplateActionsModal({
  template,
  onClose,
  onPreview,
  onEdit,
  onDuplicate,
  onMove,
  onMoveUp,
  onMoveDown,
  onArchive,
  onDelete,
}: {
  template: WorkoutTemplate | null;
  onClose: () => void;
  onPreview: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onMove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal transparent visible={Boolean(template)} animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.actionsCard} onPress={(event) => event.stopPropagation()}>
          {template ? (
            <>
              <Text style={styles.actionsTitle}>{template.name}</Text>
              <Text style={styles.actionsSubtitle}>{template.folder}</Text>
              <PrimaryButton label="Preview Workout" onPress={onPreview} variant="secondary" />
              <PrimaryButton label="Edit Workout" onPress={onEdit} />
              <PrimaryButton label="Duplicate Workout" onPress={onDuplicate} variant="secondary" />
              <PrimaryButton label="Move to Plan" onPress={onMove} variant="secondary" />
              <View style={styles.twoButtonRow}>
                <PrimaryButton label="Move Up" onPress={onMoveUp} variant="secondary" style={styles.halfButton} />
                <PrimaryButton label="Move Down" onPress={onMoveDown} variant="secondary" style={styles.halfButton} />
              </View>
              <PrimaryButton label="Archive Workout" onPress={onArchive} variant="secondary" />
              <PrimaryButton label="Delete Saved Workout" onPress={onDelete} variant="danger" />
              <PrimaryButton label="Cancel" onPress={onClose} variant="secondary" />
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function FolderActionsModal({ folder, onClose, onRename, onMoveUp, onMoveDown, onArchive, onDelete }: {
  folder: WorkoutFolder | null;
  onClose: () => void;
  onRename: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal transparent visible={Boolean(folder)} animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.actionsCard} onPress={(event) => event.stopPropagation()}>
          {folder ? (
            <>
              <Text style={styles.actionsTitle}>{folder.name}</Text>
              <Text style={styles.actionsSubtitle}>Plan controls</Text>
              <PrimaryButton label="Rename Plan" onPress={onRename} />
              <View style={styles.twoButtonRow}>
                <PrimaryButton label="Move Up" onPress={onMoveUp} variant="secondary" style={styles.halfButton} />
                <PrimaryButton label="Move Down" onPress={onMoveDown} variant="secondary" style={styles.halfButton} />
              </View>
              <PrimaryButton label="Archive Plan" onPress={onArchive} variant="secondary" />
              <PrimaryButton label="Delete Empty Plan" onPress={onDelete} variant="danger" />
              <PrimaryButton label="Cancel" onPress={onClose} variant="secondary" />
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function FolderNameModal({ mode, folder, visible, onClose, onSave }: {
  mode: 'create' | 'rename';
  folder: WorkoutFolder | null;
  visible: boolean;
  onClose: () => void;
  onSave: (name: string) => boolean;
}) {
  const [name, setName] = useState(folder?.name ?? '');
  const value = name;
  const close = () => { setName(''); onClose(); };
  return (
    <KeyboardAwareModal visible={visible} onClose={close} cardStyle={styles.smallModalCard}>
      <Text style={styles.modalTitle}>{mode === 'create' ? 'New Plan' : 'Rename Plan'}</Text>
      <Text style={styles.modalDetail}>Give your training split a name. Add reusable workouts inside it.</Text>
      <TextInput
        value={value}
        onChangeText={setName}
        placeholder="Upper / Lower"
        placeholderTextColor={colors.textMuted}
        autoFocus
        style={styles.formInput}
      />
      <PrimaryButton label={mode === 'create' ? 'Create Plan' : 'Save Plan Name'} onPress={() => { if (onSave(value)) setName(''); }} />
      <PrimaryButton label="Cancel" onPress={close} variant="secondary" />
    </KeyboardAwareModal>
  );
}

function MoveTemplateModal({ template, folders, onClose, onMove }: {
  template: WorkoutTemplate | null;
  folders: WorkoutFolder[];
  onClose: () => void;
  onMove: (folderName: string) => void;
}) {
  return (
    <Modal transparent visible={Boolean(template)} animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.actionsCard} onPress={(event) => event.stopPropagation()}>
          {template ? (
            <>
              <Text style={styles.actionsTitle}>Move {template.name}</Text>
              <Text style={styles.actionsSubtitle}>Current plan: {template.folder || 'Unfiled'}</Text>
              <ScrollView style={styles.folderChoiceList}>
                <Pressable
                  disabled={!template.folder}
                  onPress={() => onMove('')}
                  style={({ pressed }) => [
                    styles.folderChoice,
                    !template.folder && styles.folderChoiceSelected,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.folderChoiceLabel, !template.folder && styles.folderChoiceLabelSelected]}>
                    Unfiled{!template.folder ? ' · Current' : ''}
                  </Text>
                </Pressable>
                {folders.map((folder) => (
                  <Pressable
                    key={folder.id}
                    disabled={folder.name === template.folder}
                    onPress={() => onMove(folder.name)}
                    style={({ pressed }) => [
                      styles.folderChoice,
                      folder.name === template.folder && styles.folderChoiceSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.folderChoiceLabel, folder.name === template.folder && styles.folderChoiceLabelSelected]}>
                      {folder.name}{folder.name === template.folder ? ' · Current' : ''}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
              <PrimaryButton label="Cancel" onPress={onClose} variant="secondary" />
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
function BuilderExercisePicker({
  exercises,
  onCancel,
  onCreateExercise,
  onAdd,
}: {
  exercises: ExerciseDefinition[];
  onCancel: () => void;
  onCreateExercise: (input: CreateExerciseInput) => ExerciseDefinition | null;
  onAdd: (definitions: ExerciseDefinition[], setCount: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedDefinitions, setSelectedDefinitions] = useState<ExerciseDefinition[]>([]);
  const selectedExerciseIds = selectedDefinitions.map((item) => item.id);
  const [setCount, setSetCount] = useState(3);
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'favorites' | 'custom'>('all');
  const [showCreateExercise, setShowCreateExercise] = useState(false);
  const [newExerciseName, setNewExerciseName] = useState('');
  const [newPrimaryMuscle, setNewPrimaryMuscle] = useState('Other');
  const [newEquipment, setNewEquipment] = useState('Other');
  const [newExerciseType, setNewExerciseType] =
    useState<ExerciseType>('Weight & Reps');
  const [newDefaultWeight, setNewDefaultWeight] = useState('');
  const [newDefaultReps, setNewDefaultReps] = useState('8');
  const [newDefaultDurationSeconds, setNewDefaultDurationSeconds] = useState('60');
  const [newDefaultDistance, setNewDefaultDistance] = useState('');
  const [createdMessage, setCreatedMessage] = useState<string | null>(null);

  const filteredExercises = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return exercises.filter((exercise) =>
      (libraryFilter === 'all' || (libraryFilter === 'favorites' ? exercise.favorite : exercise.isCustom)) &&
      (!normalized || `${exercise.name} ${exercise.detail} ${exercise.primaryMuscle} ${exercise.equipment}`.toLowerCase().includes(normalized)),
    ).sort((a, b) => a.name.localeCompare(b.name));
  }, [exercises, query, libraryFilter]);

  const resetExerciseDraft = () => {
    setNewExerciseName('');
    setNewPrimaryMuscle('Other');
    setNewEquipment('Other');
    setNewExerciseType('Weight & Reps');
    setNewDefaultWeight('');
    setNewDefaultReps('8');
    setNewDefaultDurationSeconds('60');
    setNewDefaultDistance('');
  };

  const toggleExercise = (definition: ExerciseDefinition) => {
    setSelectedDefinitions((current) => current.some((item) => item.id === definition.id)
      ? current.filter((item) => item.id !== definition.id)
      : [...current, definition]);
  };

  const submitNewExercise = () => {
    if (!newExerciseName.trim()) {
      showPrototypeNotice('Exercise name required', 'Enter a name for the exercise.');
      return;
    }
    if (!newPrimaryMuscle.trim() || !newEquipment.trim()) {
      showPrototypeNotice(
        'Exercise details required',
        'Enter a primary muscle and equipment type.',
      );
      return;
    }

    const reps = newDefaultReps.trim() ? Number(newDefaultReps) : undefined;
    const weight = newDefaultWeight.trim() ? Number(newDefaultWeight) : undefined;
    const durationSeconds = newDefaultDurationSeconds.trim()
      ? Number(newDefaultDurationSeconds)
      : undefined;
    const distance = newDefaultDistance.trim() ? Number(newDefaultDistance) : undefined;

    if (exerciseTypeUsesReps(newExerciseType) && (!Number.isFinite(reps) || (reps ?? 0) <= 0)) {
      showPrototypeNotice('Invalid reps', 'Default reps must be greater than zero.');
      return;
    }
    if (
      exerciseTypeUsesWeight(newExerciseType) &&
      weight !== undefined &&
      (!Number.isFinite(weight) || weight < 0)
    ) {
      showPrototypeNotice('Invalid weight', 'Default weight must be zero or greater.');
      return;
    }
    if (
      exerciseTypeUsesDuration(newExerciseType) &&
      (!Number.isFinite(durationSeconds) || (durationSeconds ?? 0) <= 0)
    ) {
      showPrototypeNotice('Invalid duration', 'Default duration must be greater than zero seconds.');
      return;
    }
    if (
      exerciseTypeUsesDistance(newExerciseType) &&
      distance !== undefined &&
      (!Number.isFinite(distance) || distance < 0)
    ) {
      showPrototypeNotice('Invalid distance', 'Default distance must be zero or greater.');
      return;
    }

    const created = onCreateExercise({
      name: newExerciseName,
      primaryMuscle: newPrimaryMuscle,
      equipment: newEquipment,
      exerciseType: newExerciseType,
      defaultWeight: exerciseTypeUsesWeight(newExerciseType) ? weight : undefined,
      defaultReps: exerciseTypeUsesReps(newExerciseType) ? reps : undefined,
      defaultDurationSeconds: exerciseTypeUsesDuration(newExerciseType)
        ? durationSeconds
        : undefined,
      defaultDistance: exerciseTypeUsesDistance(newExerciseType) ? distance : undefined,
    });

    if (!created) return;

    setSelectedDefinitions((current) => current.some((item) => item.id === created.id) ? current : [...current, created]);
    setQuery('');
    setCreatedMessage(`${created.name} saved to your exercise library and selected.`);
    setShowCreateExercise(false);
    resetExerciseDraft();
  };

  return (
    <>
      <Text style={styles.modalTitle}>Add exercises</Text>
      <Text style={styles.modalDetail}>Choose exercises in training order.</Text>
      {selectedDefinitions.length ? <View style={styles.selectedChips}>{selectedDefinitions.map((item, index) => (
        <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Remove ${item.name} from selection`} onPress={() => toggleExercise(item)} style={styles.selectedChip}>
          <Text style={styles.selectedChipText}>{index + 1}. {item.name} ×</Text>
        </Pressable>
      ))}</View> : null}
      <View style={styles.twoButtonRow}>
        <PrimaryButton label="Back" onPress={onCancel} variant="secondary" style={styles.halfButton} />
        <PrimaryButton label={`Add ${selectedDefinitions.length} exercise${selectedDefinitions.length === 1 ? '' : 's'}`} onPress={() => onAdd(selectedDefinitions, setCount)} disabled={!selectedDefinitions.length} style={styles.halfButton} />
      </View>
      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>Starting sets per exercise</Text>
        <View style={styles.stepper}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSetCount((current) => Math.max(1, current - 1))}
            style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
          >
            <Text style={styles.stepLabel}>−</Text>
          </Pressable>
          <Text style={styles.stepValue}>{setCount}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSetCount((current) => Math.min(10, current + 1))}
            style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
          >
            <Text style={styles.stepLabel}>+</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.fieldGroup}>
        <Text style={styles.fieldLabel}>
          Exercises · {selectedExerciseIds.length} selected
        </Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search name, muscle, equipment…"
          placeholderTextColor={colors.textMuted}
          style={styles.formInput}
        />
      </View>

      <View style={styles.selectedChips}>
        {(['all', 'favorites', 'custom'] as const).map((filter) => <Pressable key={filter} accessibilityRole="button" accessibilityState={{ selected: libraryFilter === filter }} onPress={() => setLibraryFilter(filter)} style={[styles.planChip, libraryFilter === filter && styles.planChipSelected]}><Text style={[styles.planChipLabel, libraryFilter === filter && styles.planChipLabelSelected]}>{filter === 'all' ? 'All' : filter === 'favorites' ? 'Favorites' : 'My exercises'}</Text></Pressable>)}
      </View>
      <PrimaryButton
        label={showCreateExercise ? 'Hide New Exercise Form' : '+ Create New Exercise'}
        onPress={() => {
          setCreatedMessage(null);
          setShowCreateExercise((current) => !current);
        }}
        variant="secondary"
      />

      {showCreateExercise ? (
        <View style={styles.inlineExerciseForm}>
          <Text style={styles.inlineFormTitle}>Create and add an exercise</Text>
          <Text style={styles.modalDetail}>
            The new exercise will be saved to My Exercises and selected for this template.
          </Text>

          <FormField
            label="Exercise name"
            value={newExerciseName}
            onChangeText={setNewExerciseName}
            placeholder="Cable Y Raise"
          />
          <FormField
            label="Primary muscle"
            value={newPrimaryMuscle}
            onChangeText={setNewPrimaryMuscle}
            placeholder="Shoulders"
          />
          <FormField
            label="Equipment"
            value={newEquipment}
            onChangeText={setNewEquipment}
            placeholder="Cable"
          />

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Tracking type</Text>
            <View style={styles.typeChoices}>
              {EXERCISE_TYPE_OPTIONS.map((option) => (
                <TypeChoice
                  key={option}
                  label={option}
                  selected={newExerciseType === option}
                  onPress={() => setNewExerciseType(option)}
                />
              ))}
            </View>
          </View>

          {exerciseTypeUsesWeight(newExerciseType) ? (
            <FormField
              label={
                newExerciseType === 'Bodyweight + Added Weight'
                  ? 'Default added weight (optional)'
                  : newExerciseType === 'Assisted Bodyweight'
                    ? 'Default assistance weight (optional)'
                    : 'Default weight (optional)'
              }
              value={newDefaultWeight}
              onChangeText={setNewDefaultWeight}
              placeholder="25"
              keyboardType="decimal-pad"
            />
          ) : null}
          {exerciseTypeUsesReps(newExerciseType) ? (
            <FormField
              label="Default reps"
              value={newDefaultReps}
              onChangeText={setNewDefaultReps}
              placeholder="8"
              keyboardType="number-pad"
            />
          ) : null}
          {exerciseTypeUsesDistance(newExerciseType) ? (
            <FormField
              label="Default distance (optional)"
              value={newDefaultDistance}
              onChangeText={setNewDefaultDistance}
              placeholder="1.0"
              keyboardType="decimal-pad"
            />
          ) : null}
          {exerciseTypeUsesDuration(newExerciseType) ? (
            <FormField
              label="Default duration (seconds)"
              value={newDefaultDurationSeconds}
              onChangeText={setNewDefaultDurationSeconds}
              placeholder="60"
              keyboardType="number-pad"
            />
          ) : null}

          <PrimaryButton label="Save & Add Exercise" onPress={submitNewExercise} />
          <PrimaryButton
            label="Cancel Exercise"
            onPress={() => {
              setShowCreateExercise(false);
              resetExerciseDraft();
            }}
            variant="secondary"
          />
        </View>
      ) : null}

      {createdMessage ? <Text style={styles.successMessage}>{createdMessage}</Text> : null}

      <View style={styles.selectionList}>
        {filteredExercises.map((exercise) => {
          const selected = selectedExerciseIds.includes(exercise.id);
          return (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
              key={exercise.id}
              onPress={() => toggleExercise(exercise)}
              style={({ pressed }) => [
                styles.selectionRow,
                selected && styles.selectionRowSelected,
                pressed && styles.pressed,
              ]}
            >
              <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                <Text style={styles.checkboxLabel}>{selected ? '✓' : ''}</Text>
              </View>
              <View style={styles.workoutCopy}>
                <Text style={styles.exerciseName}>{exercise.name}</Text>
                <Text style={styles.workoutDetail}>
                  {exercise.detail} · {exercise.exerciseType}
                  {exercise.isCustom ? ' · Custom' : ''}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {filteredExercises.length === 0 ? <Text style={styles.emptyFolderText}>No exercises match. Change the filter or create a new exercise.</Text> : null}
      <PrimaryButton label={`Add ${selectedDefinitions.length} exercise${selectedDefinitions.length === 1 ? '' : 's'}`} onPress={() => onAdd(selectedDefinitions, setCount)} disabled={!selectedDefinitions.length} />
    </>
  );
}

function TemplateEditorModal({
  exercises,
  folders,
  template,
  initialFolder,
  globalDefaultRestSeconds,
  onCreateExercise,
  onClose,
  onSave,
}: {
  exercises: ExerciseDefinition[];
  folders: WorkoutFolder[];
  template: WorkoutTemplate | null;
  initialFolder: string;
  globalDefaultRestSeconds: number;
  onCreateExercise: (input: CreateExerciseInput) => ExerciseDefinition | null;
  onClose: () => void;
  onSave: (input: CreateTemplateInput) => boolean;
}) {
  const [name, setName] = useState(template?.name ?? '');
  const [folder, setFolder] = useState(template?.folder ?? initialFolder);
  const [draftExercises, setDraftExercises] = useState<WorkoutExercise[]>(() => template?.exercises.map((exercise) => ({ ...exercise, sets: exercise.sets.map((set) => ({ ...set, setType: set.setType ?? 'normal' })) })) ?? []);
  const [pickerOpen, setPickerOpen] = useState(false);

  const updateSet = (
    exerciseId: string,
    setId: string,
    field: WorkoutMetricField | 'rpe' | 'rir',
    value: number | undefined,
  ) => {
    setDraftExercises((current) =>
      current.map((exercise) =>
        exercise.id !== exerciseId
          ? exercise
          : {
              ...exercise,
              sets: exercise.sets.map((set) => {
                if (set.id !== setId) return set;
                if (field === 'rpe') return { ...set, rpe: value === undefined ? undefined : Math.min(10, value), rir: undefined };
                if (field === 'rir') return { ...set, rir: value === undefined ? undefined : Math.min(10, value), rpe: undefined };
                return { ...set, [field]: value };
              }),
            },
      ),
    );
  };

  const [targetEditor, setTargetEditor] = useState<string | null>(null);
  const saveTargets = (exerciseId: string, setId: string, setRole: SetRole | undefined, targets: SetTargets | undefined) => {
    setDraftExercises(current => current.map(exercise => exercise.id !== exerciseId ? exercise : {
      ...exercise, sets: exercise.sets.map(set => set.id !== setId ? set : { ...set, setRole, targets, rpe: undefined, rir: undefined }),
    }));
    setTargetEditor(null);
  };

  const toggleSetType = (exerciseId: string, setId: string) => {
    setDraftExercises((current) =>
      current.map((exercise) =>
        exercise.id !== exerciseId
          ? exercise
          : {
              ...exercise,
              sets: exercise.sets.map((set) =>
                set.id === setId
                  ? {
                      ...set,
                      setType: nextSetType(set.setType),
                      setRole: undefined,
                    }
                  : set,
              ),
            },
      ),
    );
  };

  const updateExerciseRest = (exerciseId: string, seconds: number) => {
    const safeSeconds = Math.max(15, Math.min(3600, Math.round(seconds)));
    setDraftExercises((current) =>
      current.map((exercise) =>
        exercise.id === exerciseId ? { ...exercise, restSeconds: safeSeconds } : exercise,
      ),
    );
  };

  const addSetToExercise = (exerciseId: string) => {
    setDraftExercises((current) =>
      current.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        const last = exercise.sets.at(-1);
        return {
          ...exercise,
          sets: [
            ...exercise.sets,
            {
              id: createUuid(),
              weight: last?.weight,
              reps: last?.reps,
              durationSeconds: last?.durationSeconds,
              distance: last?.distance,
              targets: last ? templateTargets(last) : undefined,
              setRole: last?.setRole === 'backoff' ? 'backoff' : undefined,
              setType: 'normal',
              completed: false,
            },
          ],
        };
      }),
    );
  };

  const removeSetFromExercise = (exerciseId: string, setId: string) => {
    setDraftExercises((current) =>
      current.map((exercise) =>
        exercise.id !== exerciseId || exercise.sets.length <= 1
          ? exercise
          : { ...exercise, sets: exercise.sets.filter((set) => set.id !== setId) },
      ),
    );
  };

  const moveExercise = (exerciseId: string, direction: 'up' | 'down') => {
    setDraftExercises((current) => {
      const currentIndex = current.findIndex((exercise) => exercise.id === exerciseId);
      if (currentIndex < 0) return current;

      const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
      if (nextIndex < 0 || nextIndex >= current.length) return current;

      const reordered = [...current];
      [reordered[currentIndex], reordered[nextIndex]] = [
        reordered[nextIndex],
        reordered[currentIndex],
      ];
      return reordered;
    });
  };

  const removeExerciseFromTemplate = (exerciseId: string) => {
    setTargetEditor(null);
    setDraftExercises((current) => normalizeDraftSupersets(current.filter((exercise) => exercise.id !== exerciseId)));
  };

  const toggleTemplateSuperset = (exerciseId: string) => {
    setDraftExercises((current) => {
      const index = current.findIndex((exercise) => exercise.id === exerciseId);
      if (index < 0) return current;
      const selected = current[index];
      if (selected.supersetId) {
        return normalizeDraftSupersets(current.map((exercise) =>
          exercise.id === exerciseId ? { ...exercise, supersetId: undefined } : exercise,
        ));
      }
      const partner = current[index + 1] ?? current[index - 1];
      if (!partner) return current;
      const groupId = partner.supersetId ?? createUuid();
      return current.map((exercise) =>
        exercise.id === exerciseId || exercise.id === partner.id
          ? { ...exercise, supersetId: groupId }
          : exercise,
      );
    });
  };

  const addExercisesToTemplate = (definitions: ExerciseDefinition[], setCount: number) => {
    setDraftExercises((current) => [
      ...current,
      ...definitions.filter((definition) => !current.some((exercise) => exercise.exerciseDefinitionId === definition.id || exercise.name === definition.name))
        .map((definition) => makePlannedExercise(definition, globalDefaultRestSeconds, setCount)),
    ]);
    setPickerOpen(false);
  };

  const availableDefinitions = exercises.filter((definition) => !draftExercises.some((exercise) => exercise.exerciseDefinitionId === definition.id || exercise.name === definition.name));
  const plannedSets = draftExercises.reduce((total, exercise) => total + exercise.sets.length, 0);
  const initialDraft = useMemo(() => JSON.stringify({ name: template?.name ?? '', folder: template?.folder ?? initialFolder, exercises: template?.exercises.map((exercise) => ({ ...exercise, sets: exercise.sets.map((set) => ({ ...set, setType: set.setType ?? 'normal' })) })) ?? [] }), [template, initialFolder]);
  const closeEditor = async () => {
    if (JSON.stringify({ name, folder, exercises: draftExercises }) === initialDraft ||
      await askConfirmation('Discard unsaved changes?', 'Your saved workouts and history will stay unchanged. Any custom exercises you explicitly created will remain in your library.', 'Discard', true)) onClose();
  };

  const submit = () => {
    if (!name.trim()) {
      showPrototypeNotice('Workout name required', 'Enter a name for this workout.');
      return;
    }
    if (draftExercises.length === 0) {
      showPrototypeNotice('Add an exercise', 'A workout needs at least one exercise.');
      return;
    }
    onSave({ name, folder, exercises: draftExercises });
  };

  return (
    <KeyboardAwareModal
      visible
      onClose={pickerOpen ? () => setPickerOpen(false) : () => { void closeEditor(); }}
      cardStyle={styles.editorModalCard}
      contentContainerStyle={styles.editorContent}
      footer={!pickerOpen ? <View style={styles.twoButtonRow}><PrimaryButton label="Cancel" variant="secondary" onPress={() => { void closeEditor(); }} style={styles.halfButton} /><PrimaryButton label="Save Workout" onPress={submit} disabled={!name.trim() || !draftExercises.length || targetEditor !== null} style={styles.halfButton} /></View> : undefined}
    >
      {pickerOpen ? <BuilderExercisePicker exercises={availableDefinitions} onCreateExercise={onCreateExercise} onCancel={() => setPickerOpen(false)} onAdd={addExercisesToTemplate} /> : <>
      <Text style={styles.modalTitle}>{template ? 'Edit workout' : 'Build a workout'}</Text>
      <FormField label="Workout name" value={name} onChangeText={setName} placeholder="Upper A" />
      <Text style={styles.fieldLabel}>Training plan</Text>
      <View style={styles.selectedChips}>
        {[{ name: 'Unfiled', value: '' }, ...folders.map((item) => ({ name: item.name, value: item.name }))].map((item) => (
          <Pressable key={`folder-${item.value}`} accessibilityRole="button" accessibilityState={{ selected: folder === item.value }} onPress={() => setFolder(item.value)} style={[styles.planChip, folder === item.value && styles.planChipSelected]}>
            <Text style={[styles.planChipLabel, folder === item.value && styles.planChipLabelSelected]}>{item.name}</Text>
          </Pressable>
        ))}
      </View>
      {folder !== '' && !folders.some((item) => item.name === folder) ? <Text style={styles.workoutDetail}>New plan: {folder}</Text> : null}
      <FormField label="Or enter a new plan name" value={folder} onChangeText={setFolder} placeholder="Unfiled" />
      <View style={styles.planSummary}>
        <View style={styles.planSummaryCopy}><Text style={styles.planCount}>{draftExercises.length} exercises</Text><Text style={styles.workoutDetail}>{plannedSets} planned sets</Text></View>
        <Pressable accessibilityRole="button" onPress={() => setPickerOpen(true)} style={styles.planAddButton}><Ionicons name="add" size={19} color={colors.primary} /><Text style={styles.planAddText}>Exercises</Text></Pressable>
      </View>
      {!draftExercises.length ? <Text style={styles.emptyFolderText}>Choose any exercises from your library. Set your own reps, weight, effort, and rest for each one before saving.</Text> : <Text style={styles.workoutDetail}>Tap a set label to change its type. Use Targets for rep ranges, effort, and top/back-off sets.</Text>}

      {draftExercises.filter(exercise => targetsFromPlanNotes(exercise)).length > 1 ? (
        <PrimaryButton label="Apply targets from all matching plan notes" variant="secondary" onPress={() => {
          setTargetEditor(null);
          setDraftExercises(current => current.map(exercise => ({ ...exercise, sets: targetsFromPlanNotes(exercise) ?? exercise.sets })));
        }} />
      ) : null}
      {draftExercises.map((exercise, exerciseIndex) => (
        <View key={exercise.id} style={styles.templateExerciseCard}>
          <View style={styles.templateExerciseHeader}>
            <View style={styles.workoutCopy}>
              {exercise.supersetId ? <Text style={styles.templateSupersetBadge}>SUPERSET</Text> : null}
              <Text style={styles.exerciseName}>{exercise.name}</Text>
              <Text style={styles.workoutDetail}>
                {exercise.exerciseType} · {exercise.sets.length} planned set{exercise.sets.length === 1 ? '' : 's'}
              </Text>
            </View>
            <View style={styles.templateExerciseActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Move ${exercise.name} up`}
                accessibilityState={{ disabled: exerciseIndex === 0 }}
                disabled={exerciseIndex === 0}
                onPress={() => moveExercise(exercise.id, 'up')}
                style={({ pressed }) => [
                  styles.moveExerciseButton,
                  exerciseIndex === 0 && styles.disabledControl,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.moveExerciseButtonLabel}>↑</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Move ${exercise.name} down`}
                accessibilityState={{ disabled: exerciseIndex === draftExercises.length - 1 }}
                disabled={exerciseIndex === draftExercises.length - 1}
                onPress={() => moveExercise(exercise.id, 'down')}
                style={({ pressed }) => [
                  styles.moveExerciseButton,
                  exerciseIndex === draftExercises.length - 1 && styles.disabledControl,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.moveExerciseButtonLabel}>↓</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${exercise.name} from template`}
                onPress={() => removeExerciseFromTemplate(exercise.id)}
                style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
              >
                <Text style={styles.removeButtonLabel}>Remove</Text>
              </Pressable>
            </View>
          </View>

          {exercise.supersetId || draftExercises.length > 1 ? (
            <PrimaryButton
              label={exercise.supersetId ? 'Remove from Superset' : 'Superset with Adjacent Exercise'}
              onPress={() => toggleTemplateSuperset(exercise.id)}
              variant="secondary"
            />
          ) : null}

          <TextInput accessibilityLabel={`Notes for ${exercise.name}`} placeholder="Exercise cues / notes" placeholderTextColor={colors.textMuted} value={exercise.notes ?? ''} multiline onChangeText={(notes) => setDraftExercises((current) => current.map((item) => item.id === exercise.id ? { ...item, notes } : item))} style={styles.exerciseNoteInput} />
          <View style={styles.templateRestRow}>
            <Text style={styles.templateRestLabel}>Rest after sets</Text>
            <View style={styles.templateRestControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Decrease ${exercise.name} rest time by 15 seconds`}
                onPress={() => updateExerciseRest(exercise.id, (exercise.restSeconds ?? globalDefaultRestSeconds) - 15)}
                style={({ pressed }) => [styles.restStepButton, pressed && styles.pressed]}
              >
                <Text style={styles.restStepLabel}>−15</Text>
              </Pressable>
              <Text style={styles.templateRestValue}>{formatRestTime(exercise.restSeconds ?? globalDefaultRestSeconds)}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Increase ${exercise.name} rest time by 15 seconds`}
                onPress={() => updateExerciseRest(exercise.id, (exercise.restSeconds ?? globalDefaultRestSeconds) + 15)}
                style={({ pressed }) => [styles.restStepButton, pressed && styles.pressed]}
              >
                <Text style={styles.restStepLabel}>+15</Text>
              </Pressable>
            </View>
          </View>

          {targetsFromPlanNotes(exercise) ? (
            <PrimaryButton label="Apply targets from plan notes" variant="secondary" onPress={() => {
              setDraftExercises(current => current.map(item => item.id === exercise.id ? { ...item, sets: targetsFromPlanNotes(item) ?? item.sets } : item));
            }} />
          ) : null}
          <View style={styles.templateSetHeader}>
            <Text style={[styles.templateColumnLabel, styles.templateSetNumberColumn]}>SET</Text>
            {getMetricSlots(exercise.exerciseType).map((slot, slotIndex) => (
              <Text
                key={`${exercise.id}-header-${slotIndex}`}
                style={[styles.templateColumnLabel, styles.templateInputColumn]}
              >
                {slot?.label ?? ''}
              </Text>
            ))}
            <Text style={[styles.templateColumnLabel, styles.templateEffortColumn]}>TARGETS</Text>
            <Text style={[styles.templateColumnLabel, styles.templateRemoveColumn]}> </Text>
          </View>

          {exercise.sets.map((set, index) => (
            <View key={set.id} style={{ gap: 5 }}>
            <View style={styles.templateSetRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${getSetDisplayName(exercise.sets, index)}. Tap to cycle working, warm-up, drop, failure, or AMRAP.`}
                onPress={() => toggleSetType(exercise.id, set.id)}
                style={({ pressed }) => [
                  styles.templateSetNumberColumn,
                  styles.setTypeButton,
                  (set.setType ?? 'normal') === 'warmup' && styles.warmupSetTypeButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.templateSetNumber,
                    (set.setType ?? 'normal') === 'warmup' && styles.warmupSetNumber,
                  ]}
                >
                  {getSetLabel(exercise.sets, index)}
                </Text>
              </Pressable>
              {getMetricSlots(exercise.exerciseType).map((slot, slotIndex) =>
                slot ? (
                  <CompactNumberInput
                    key={`${set.id}-${slot.field}`}
                    value={set[slot.field]}
                    accessibilityLabel={`${exercise.name} set ${index + 1} ${slot.label}`}
                    decimal={slot.decimal}
                    onCommit={(value) => updateSet(exercise.id, set.id, slot.field, value)}
                  />
                ) : (
                  <View
                    key={`${set.id}-empty-${slotIndex}`}
                    style={styles.templateInputColumn}
                  />
                ),
              )}
              <View style={styles.templateEffortColumn}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Edit targets for ${exercise.name} set ${index + 1}`} disabled={targetEditor !== null && targetEditor !== set.id} onPress={() => setTargetEditor(targetEditor === set.id ? null : set.id)} style={[styles.effortModeButton, targetEditor !== null && targetEditor !== set.id && styles.disabledControl]}>
                  <Text style={styles.effortModeLabel}>{targetEditor === set.id ? 'Close' : 'Edit'}</Text>
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove set ${index + 1}`}
                onPress={() => { setTargetEditor(null); removeSetFromExercise(exercise.id, set.id); }}
                disabled={exercise.sets.length <= 1}
                style={({ pressed }) => [
                  styles.templateRemoveColumn,
                  styles.removeSetButton,
                  exercise.sets.length <= 1 && styles.disabledControl,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.removeSetLabel}>×</Text>
              </Pressable>
            </View>
              {set.setRole || templateTargets(set) ? <Text style={styles.workoutDetail}>{[set.setRole ? roleLabel(set.setRole) : '', formatTargets(templateTargets(set))].filter(Boolean).join(' · ')}</Text> : null}
              {targetEditor === set.id ? <SetTargetEditor key={set.id + (set.setType ?? 'normal')} set={set} exerciseType={exercise.exerciseType} onApply={(role, targets) => saveTargets(exercise.id, set.id, role, targets)} onCancel={() => setTargetEditor(null)} /> : null}
            </View>
          ))}

          <PrimaryButton
            label="+ Add Set"
            onPress={() => addSetToExercise(exercise.id)}
            variant="secondary"
          />
        </View>
      ))}

      {draftExercises.length > 0 ? <PrimaryButton label="+ Add Exercises" onPress={() => setPickerOpen(true)} variant="secondary" /> : <PrimaryButton label="Add Exercises" onPress={() => setPickerOpen(true)} />}
      </>}
    </KeyboardAwareModal>
  );
}

function CompactNumberInput({ value, onCommit, decimal = false, narrow = false, accessibilityLabel, maxValue }: {
  value?: number;
  onCommit: (value: number | undefined) => void;
  decimal?: boolean;
  narrow?: boolean;
  accessibilityLabel: string;
  maxValue?: number;
}) {
  return <View style={[styles.templateInputColumn, narrow && styles.narrowInputColumn]}>
    <WorkoutNumberInput value={value} onCommit={onCommit} decimal={decimal} maxValue={maxValue} accessibilityLabel={accessibilityLabel} style={styles.compactInput} />
  </View>;
}

const PLANNED_SET_TYPES = ['normal', 'warmup', 'drop', 'failure', 'amrap'] as const;
function nextSetType(type: WorkoutSet['setType']) {
  return PLANNED_SET_TYPES[(PLANNED_SET_TYPES.indexOf(type ?? 'normal') + 1) % PLANNED_SET_TYPES.length];
}

function normalizeDraftSupersets(exercises: WorkoutExercise[]) {
  const counts = new Map<string, number>();
  exercises.forEach((exercise) => {
    if (exercise.supersetId) counts.set(exercise.supersetId, (counts.get(exercise.supersetId) ?? 0) + 1);
  });
  return exercises.map((exercise) =>
    exercise.supersetId && (counts.get(exercise.supersetId) ?? 0) < 2
      ? { ...exercise, supersetId: undefined }
      : exercise,
  );
}

function getSetLabel(sets: WorkoutSet[], index: number) {
  const type = sets[index].setType ?? 'normal';
  if (sets[index].setRole === 'top' && type === 'normal') return 'T';
  if (sets[index].setRole === 'backoff' && type === 'normal') return 'B';
  if (type !== 'normal') return { warmup: 'W', drop: 'D', failure: 'F', amrap: 'A' }[type];
  return String(sets.slice(0, index + 1).filter((candidate) => (candidate.setType ?? 'normal') === 'normal').length);
}

function getSetDisplayName(sets: WorkoutSet[], index: number) {
  const label = getSetLabel(sets, index);
  return ({ W: 'Warm-up', D: 'Drop', F: 'Failure', A: 'AMRAP', T: 'Top set', B: 'Back-off' } as Record<string, string>)[label] ?? `Set ${label}`;
}

function formatRestTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatTemplateSet(set: WorkoutSet, exerciseType: ExerciseType) {
  const targets = formatTargets(templateTargets(set));
  return [formatSetMetrics(exerciseType, set), targets ? `Target: ${targets}` : ''].filter(Boolean).join(' · ');
}

function SetTargetEditor({ set, exerciseType, onApply, onCancel }: {
  set: WorkoutSet; exerciseType: ExerciseType; onApply: (role: SetRole | undefined, targets: SetTargets | undefined) => void; onCancel: () => void;
}) {
  const initial = templateTargets(set);
  const [role, setRole] = useState<SetRole | undefined>(set.setRole);
  const [reps, setReps] = useState(formatTargetRange(initial?.reps));
  const [mode, setMode] = useState<'rir' | 'rpe' | 'none'>(initial?.rir ? 'rir' : initial?.rpe !== undefined ? 'rpe' : 'none');
  const [effort, setEffort] = useState(initial?.rir ? formatTargetRange(initial.rir) : initial?.rpe !== undefined ? String(initial.rpe) : '');
  const usesReps = exerciseTypeUsesReps(exerciseType);
  const parsedReps = parseTargetRange(usesReps ? reps : '', 'reps');
  const parsedEffort = parseTargetRange(mode === 'none' ? '' : effort, mode === 'rpe' ? 'rpe' : 'rir');
  const valid = parsedReps.valid && parsedEffort.valid;
  return <View style={styles.targetPanel}>
    {(set.setType ?? 'normal') === 'normal' ? <View style={styles.targetChoices}>
      {([undefined, 'top', 'backoff'] as const).map(option => <Pressable key={option ?? 'working'} accessibilityRole="button" accessibilityState={{ selected: role === option }} onPress={() => setRole(option)} style={[styles.targetChoice, role === option && styles.targetChoiceActive]}><Text style={styles.workoutDetail}>{roleLabel(option)}</Text></Pressable>)}
    </View> : null}
    {usesReps ? <><Text style={styles.workoutDetail}>Rep target (e.g. 6–8)</Text><TextInput accessibilityLabel="Rep target" value={reps} onChangeText={setReps} placeholder="6-8" placeholderTextColor={colors.textMuted} style={styles.targetInput} /></> : null}
    <Text style={styles.workoutDetail}>Effort target</Text>
    <View style={styles.targetChoices}>{(['none', 'rir', 'rpe'] as const).map(option => <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected: mode === option }} onPress={() => { if (mode !== option) setEffort(''); setMode(option); }} style={[styles.targetChoice, mode === option && styles.targetChoiceActive]}><Text style={styles.workoutDetail}>{option === 'none' ? 'None' : option.toUpperCase()}</Text></Pressable>)}</View>
    {mode !== 'none' ? <TextInput accessibilityLabel={mode === 'rir' ? 'RIR target' : 'RPE target'} value={effort} onChangeText={setEffort} placeholder={mode === 'rir' ? '1-2' : '8'} placeholderTextColor={colors.textMuted} style={styles.targetInput} /> : null}
    {!valid ? <Text style={{ color: colors.danger }}>Enter an ascending rep range (1–1000) or effort (0–10).</Text> : null}
    <View style={styles.twoButtonRow}><PrimaryButton label="Cancel" variant="secondary" onPress={onCancel} style={styles.halfButton} /><PrimaryButton label="Apply" disabled={!valid} onPress={() => onApply((set.setType ?? 'normal') === 'normal' ? role : undefined, normalizeSetTargets({ reps: parsedReps.value, rir: mode === 'rir' ? parsedEffort.value : undefined, rpe: mode === 'rpe' ? parsedEffort.value?.[0] : undefined }, usesReps))} style={styles.halfButton} /></View>
  </View>;
}

function TypeChoice({
  label,
  selected,
  onPress,
}: {
  label: ExerciseType;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.typeChoice,
        selected && styles.typeChoiceSelected,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.typeChoiceLabel, selected && styles.typeChoiceLabelSelected]}>
        {label}
      </Text>
    </Pressable>
  );
}

function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'decimal-pad' | 'number-pad';
}) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType}
        inputAccessoryViewID={
          keyboardType === 'decimal-pad' || keyboardType === 'number-pad'
            ? NUMERIC_KEYBOARD_ACCESSORY_ID
            : undefined
        }
        returnKeyType={keyboardType === 'default' ? 'next' : 'done'}
        style={styles.formInput}
      />
    </View>
  );
}

function getEmptyWorkoutName() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Morning Workout';
  if (hour < 17) return 'Afternoon Workout';
  return 'Evening Workout';
}

function formatSavedWorkoutTime(timestamp: number) {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (elapsedMinutes < 1) return 'just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(timestamp));
}

function confirmAction(title: string, message: string, confirmLabel: string, onConfirm: () => void) {
  void askConfirmation(title, message, confirmLabel, true).then((confirmed) => {
    if (confirmed) onConfirm();
  });
}

const styles = StyleSheet.create({
  targetPanel: { padding: 12, gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surfaceElevated },
  targetChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  targetChoice: { paddingHorizontal: 10, paddingVertical: 9, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm },
  targetChoiceActive: { borderColor: colors.primary, backgroundColor: colors.surface },
  targetInput: { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: radius.sm, padding: 10, backgroundColor: colors.background },
  content: {
    padding: spacing.md,
    paddingBottom: 150,
    gap: spacing.md,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },
  workoutHero: { gap: spacing.sm, padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  heroTitle: { color: colors.text, fontSize: 26, fontWeight: '900' },
  heroSubtitle: { color: colors.textMuted, fontSize: 14, marginBottom: spacing.xs },
  planFilterRow: { gap: spacing.xs },
  planChip: { minHeight: 38, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, backgroundColor: colors.surfaceElevated },
  planChipSelected: { borderColor: colors.primary, backgroundColor: '#203C2C' },
  planChipLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  planChipLabelSelected: { color: colors.primary },
  planSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  planSummaryCopy: { flex: 1, minWidth: 0 },
  planCount: { color: colors.text, fontSize: 16, fontWeight: '800' },
  planProgressTrack: { height: 5, backgroundColor: colors.border, borderRadius: radius.pill, overflow: 'hidden' },
  planProgressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: radius.pill },
  planAddButton: { flexDirection: 'row', minHeight: 40, alignItems: 'center', gap: 4, paddingHorizontal: spacing.sm, borderColor: colors.border, backgroundColor: colors.surfaceElevated, borderWidth: 1, borderRadius: radius.sm },
  planAddText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  workoutNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  selectedChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  selectedChip: { padding: spacing.sm, backgroundColor: '#203C2C', borderRadius: radius.sm, borderColor: colors.primary, borderWidth: 1 },
  selectedChipText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  exerciseNoteInput: { minHeight: 40, padding: spacing.sm, color: colors.text, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, fontSize: 14 },

  search: {
    minHeight: 48,
    color: colors.text,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 15,
  },
  workoutRow: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  workoutCopy: {
    flex: 1,
    paddingVertical: spacing.sm,
  },
  pressed: {
    opacity: 0.65,
  },
  workoutName: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  workoutDetail: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 3,
    lineHeight: 18,
  },
  manageButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surfaceElevated,
  },
  manageButtonLabel: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 1,
    marginTop: -5,
  },
  startButton: {
    minHeight: 40,
    minWidth: 70,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '88%',
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  actionsCard: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  actionsTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: '900',
  },
  actionsSubtitle: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
    marginBottom: spacing.xs,
  },
  modalTitle: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
  },
  folder: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  modalDetail: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  exerciseList: {
    maxHeight: 360,
    flexShrink: 1,
  },
  previewExercise: {
    paddingVertical: spacing.sm,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  exerciseName: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  createModalCard: {
    maxWidth: 520,
  },
  createModalContent: {
    paddingBottom: spacing.xl,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  formInput: {
    minHeight: 48,
    color: colors.text,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
  },
  stepButton: {
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
  },
  stepLabel: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '900',
  },
  stepValue: {
    minWidth: 32,
    color: colors.primary,
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center',
  },
  inlineExerciseForm: {
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderColor: colors.primary,
    borderWidth: 1,
    backgroundColor: colors.surfaceElevated,
  },
  inlineFormTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
  },
  typeChoices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  typeChoice: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  typeChoiceSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  typeChoiceLabel: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '800',
  },
  typeChoiceLabelSelected: {
    color: colors.primary,
  },
  successMessage: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  selectionList: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  selectionRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  selectionRowSelected: {
    backgroundColor: colors.surfaceElevated,
  },
  checkbox: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderColor: colors.border,
    borderWidth: 1,
  },
  checkboxSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkboxLabel: {
    color: colors.background,
    fontSize: 16,
    fontWeight: '900',
  },
  previewSetText: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 4,
  },
  editorModalCard: { maxWidth: 720 },
  editorContent: { paddingHorizontal: spacing.sm, paddingBottom: spacing.lg },
  templateExerciseCard: {
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surfaceElevated,
  },
  templateSupersetBadge: { alignSelf: 'flex-start', color: colors.primary, backgroundColor: colors.surfaceElevated, borderColor: colors.primary, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3, fontSize: 9, fontWeight: '900', marginBottom: 4 },
  templateExerciseHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  templateRestRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.sm, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  templateRestLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '800' },
  templateRestControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  restStepButton: { minWidth: 46, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border },
  restStepLabel: { color: colors.primary, fontSize: 12, fontWeight: '900' },
  templateRestValue: { minWidth: 52, color: colors.text, fontSize: 14, fontWeight: '900', textAlign: 'center' },
  templateExerciseActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  moveExerciseButton: {
    width: 34,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  moveExerciseButtonLabel: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '900',
  },
  removeButton: {
    minHeight: 36,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderColor: colors.danger,
    borderWidth: 1,
  },
  removeButtonLabel: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '800',
  },
  templateSetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  templateSetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  templateColumnLabel: {
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '800',
    textAlign: 'center',
  },
  templateSetNumberColumn: {
    width: 36,
  },
  templateInputColumn: {
    minWidth: 0,
    flex: 1,
  },
  narrowInputColumn: {
    minWidth: 32,
    flex: 1,
  },
  templateEffortColumn: {
    width: 85,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  templateRemoveColumn: {
    width: 28,
  },
  templateSetNumber: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  setTypeButton: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.background,
  },
  warmupSetTypeButton: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceElevated,
  },
  warmupSetNumber: {
    color: colors.primary,
  },
  compactInput: {
    width: '100%',
    minHeight: 42,
    paddingHorizontal: 4,
    color: colors.text,
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.sm,
    fontSize: 14,
    fontWeight: '800',
    textAlign: 'center',
  },
  effortModeButton: {
    minHeight: 34,
    minWidth: 37,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.background,
  },
  effortModeLabel: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '900',
  },
  removeSetButton: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeSetLabel: {
    color: colors.danger,
    fontSize: 22,
    fontWeight: '900',
  },
  disabledControl: {
    opacity: 0.25,
  },
  editorPicker: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
  },
  addExerciseLabel: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '900',
  },

  folderManageButton: {
    width: 34,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surfaceElevated,
  },
  folderManageLabel: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1,
    marginTop: -4,
  },
  emptyFolderText: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
    paddingVertical: spacing.sm,
  },
  archivedRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  incompleteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  compactActionButton: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderColor: colors.border,
    borderWidth: 1,
    backgroundColor: colors.surfaceElevated,
  },
  compactActionLabel: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '900',
  },
  compactDangerButton: {
    borderColor: colors.danger,
  },
  compactDangerLabel: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '900',
  },
  twoButtonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfButton: {
    flex: 1,
    minWidth: 0,
  },
  smallModalCard: {
    maxWidth: 420,
  },
  folderChoiceList: {
    maxHeight: 320,
  },
  folderChoice: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  folderChoiceSelected: {
    opacity: 0.55,
  },
  folderChoiceLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  folderChoiceLabelSelected: {
    color: colors.primary,
  },

});
