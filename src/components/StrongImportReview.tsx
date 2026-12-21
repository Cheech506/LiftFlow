import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { KeyboardAwareModal } from '@/components/KeyboardAwareModal';
import { PrimaryButton } from '@/components/PrimaryButton';
import { colors, radius, spacing } from '@/constants/theme';
import type { LiftFlowStateSnapshot } from '@/context/ActiveWorkoutContext';
import { formatStrongImportDateRange, prepareStrongImport, type StrongImportPlan, type StrongMatchChoices } from '@/lib/strongImport';

export function StrongImportReview({ text, snapshot, onCancel, onConfirm }: {
  text: string;
  snapshot: LiftFlowStateSnapshot;
  onCancel: () => void;
  onConfirm: (plan: StrongImportPlan) => void;
}) {
  const [choices, setChoices] = useState<StrongMatchChoices>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const plan = useMemo(() => prepareStrongImport(text, snapshot, choices), [text, snapshot, choices]);
  const { preview } = plan;
  const rows = [...preview.exerciseReviews].sort((a, b) =>
    Number(b.status === 'review') - Number(a.status === 'review') || a.sourceName.localeCompare(b.sourceName));
  return (
    <KeyboardAwareModal visible onClose={onCancel} cardStyle={styles.card}
      footer={<View style={styles.actions}>
        <PrimaryButton label="Cancel" variant="secondary" onPress={onCancel} />
        <PrimaryButton label={`Import ${preview.workoutsReady} workouts`}
          disabled={preview.unresolvedMatches > 0 || preview.workoutsReady === 0}
          onPress={() => onConfirm(plan)} />
      </View>}
    >
      <Text style={styles.title}>Review Strong import</Text>
      <Text style={styles.detail}>{formatStrongImportDateRange(preview)}</Text>
      <View style={styles.protection}>
        <Text style={styles.protectionTitle}>Your workout plans are protected</Text>
        <Text style={styles.detail}>{snapshot.templates.length} saved routines, their sets and notes, plus any active or unfinished workout remain unchanged.</Text>
      </View>
      <Text style={styles.summary}>{preview.workoutsReady} new workouts · {preview.duplicateWorkouts} duplicates skipped</Text>
      <Text style={styles.detail}>{preview.exercisesMatched} matched · {preview.exercisesToCreate} new exercises · {preview.invalidRows} invalid rows</Text>
      {preview.unresolvedMatches > 0 ? (
        <Text style={styles.warning}>Resolve {preview.unresolvedMatches} uncertain exercise match{preview.unresolvedMatches === 1 ? '' : 'es'} to continue.</Text>
      ) : null}
      <Text style={styles.detail}>Verify Strong exported weights in {snapshot.preferences.weightUnit} and distances in {snapshot.preferences.distanceUnit}. CSV values are imported in your current units.</Text>
      <Text style={styles.sectionTitle}>Exercise matches</Text>
      {rows.map((row) => {
        const showChoices = row.status === 'review' || expanded[row.key];
        return (
          <View key={row.key} style={styles.row}>
            <View style={styles.rowHeading}>
              <Text style={styles.name}>{row.sourceName}</Text>
              <Text style={[styles.status, row.status === 'review' && styles.warning]}>{row.status === 'review' ? 'Review' : row.status === 'matched' ? 'Matched' : 'New'}</Text>
            </View>
            <Text style={styles.detail}>{row.status === 'review' ? row.reason : row.status === 'matched' ? `Use existing: ${row.targetName}` : `Create: ${row.targetName}`}</Text>
            {row.candidates.length > 0 && row.status !== 'review' ? (
              <Pressable accessibilityRole="button" onPress={() => setExpanded((current) => ({ ...current, [row.key]: !current[row.key] }))}>
                <Text style={styles.link}>{showChoices ? 'Hide choices' : 'Change match'}</Text>
              </Pressable>
            ) : null}
            {showChoices ? (
              <View style={styles.choiceList}>
                {row.candidates.map((candidate) => (
                  <PrimaryButton key={candidate.id} variant="secondary" label={`${candidate.name} · ${candidate.equipment}${candidate.archived ? ' (archived)' : ''}`}
                    onPress={() => setChoices((current) => ({ ...current, [row.key]: candidate.id }))} />
                ))}
                <PrimaryButton variant="secondary" label="Keep separate as a new exercise"
                  onPress={() => setChoices((current) => ({ ...current, [row.key]: null }))} />
              </View>
            ) : null}
          </View>
        );
      })}
      {preview.warnings.length > 0 ? (
        <View style={styles.choiceList}>
          <Text style={styles.sectionTitle}>Import notes</Text>
          {preview.warnings.slice(0, 10).map((warning, index) => <Text key={index} style={styles.detail}>{warning}</Text>)}
        </View>
      ) : null}
      <Text style={styles.detail}>A full JSON safety backup opens before the import is applied. Check sync status afterward.</Text>
    </KeyboardAwareModal>
  );
}

const styles = StyleSheet.create({
  card: { maxWidth: 650 },
  title: { fontSize: 23, fontWeight: '800', color: colors.text },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  detail: { fontSize: 13, lineHeight: 19, color: colors.textMuted },
  summary: { fontSize: 17, fontWeight: '800', color: colors.text },
  protection: { padding: spacing.md, gap: spacing.xs, backgroundColor: colors.surfaceElevated, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  protectionTitle: { fontSize: 15, fontWeight: '800', color: colors.primary },
  warning: { color: colors.warning, fontWeight: '700', fontSize: 13 },
  row: { paddingVertical: spacing.sm, gap: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
  name: { color: colors.text, fontSize: 15, flex: 1, fontWeight: '700' },
  status: { fontSize: 12, color: colors.primary, fontWeight: '800' },
  link: { paddingVertical: spacing.xs, color: colors.primary, fontWeight: '700', fontSize: 13 },
  choiceList: { gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: spacing.sm },
});
