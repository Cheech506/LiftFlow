# LF042 — Training targets and set-role progression

Apply to LF041. No database migration, reset, or re-import is required. The existing set JSON stored in the relational PostgreSQL rows carries the optional role, targets, and previous-performance metadata. Update both web and mobile clients before creating new role/target data; previous clients may not retain new optional fields when synchronizing. Keep an exported full JSON backup.

## Test checklist

1. In Workouts, open an already customized routine and choose Edit. If an exercise still has the original LF039 plan notes and the working-set count matches, select **Apply targets from plan notes** (or apply to all matching exercises). Review each row, edit ranges as needed and Save Workout. This does not change the existing set IDs, notes, weight, numeric reps or history. If your notes no longer match, use Edit under Targets instead.
2. Set a normal working set to Top set or Back-off, enter a rep range and optionally choose RIR (single or range) or RPE (single value). Apply and save. Starting the routine shows the target, previous completed values (if any), prior effort and date. Untagged legacy references are labeled; warm-ups never serve as working-set references. A tagged set can be compared independently with other tagged sets.
3. Tap a set label during the workout to change the role or log actual RIR/RPE. A planned effort is never automatically logged as actual effort. Finish the workout, check History, then Progress → select the same exercise, using the appropriate time range. Log a second session to compare the roles.
4. Refresh the web client and open the updated iPhone client. Confirm the same saved targets and history appear after sync. Export a full JSON backup and verify it contains sets with `targets`, `setRole`, and actual `rir` or `rpe` where logged. CSV history also includes the new columns.
5. Strong history remains unclassified unless explicitly recorded with a role; existing PR logic is unchanged. No historical role is inferred for the progression section.

Automated coverage includes range validation, plan-note conversion safety, role-based historical matching, actual effort isolation, separate progression history, and JSON/sync snapshot round trips. Native simulator and live PostgreSQL integration should be checked on your Mac before deploying to MEDIA01.
