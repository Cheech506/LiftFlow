# LF-038 — Workout plans, builder and logging

## Goal
Make LiftFlow usable for daily training before deploying it to MEDIA01. Retain the existing Expo iPhone/web experience and PostgreSQL synchronization.

## Changes
- Existing workout folders are now presented as training plans. The Workouts tab has plan filtering, new-plan and new-workout shortcuts, per-plan workout creation, searchable saved routines, and distinct routine completion progress for the current Monday–Sunday week.
- One builder handles both new and existing routines. Select multiple exercises in training order, create custom definitions, configure set targets, effort, notes, rest, superset groups and exercise order, then save the complete draft once. Canceling a routine draft leaves the saved routine untouched; custom exercises explicitly saved to the library remain available.
- The active session shows elapsed time, set completion and exercise count. Exercise selection supports searching and favorites/custom filters. Valid numeric edits are saved as entered, including decimals, so the user can mark a set complete without relying on blur. Previous performance, rest controls, and PR tracking remain intact.
- Finishing a workout keeps its saved routine unchanged by default. Updating the saved routine is an explicit secondary action.
- Fixed a pre-existing PostgreSQL foreign-key write-order bug exposed by the first real plan/template/session test. The service flushes definitions/folders, templates, sessions, then exercises before inserting dependent sets, within the same revision-guarded transaction.
- No new API endpoint, PostgreSQL migration, storage version, native dependency, existing history, or sync protocol change. Plans use the current folder model, rather than a new scheduling system. Weekly plan progress is based on distinct linked routines with completed sets, not calendar scheduling or a prescribed weekly frequency.

## Manual local acceptance checklist
1. Create an empty plan; add a routine within it, selecting exercises in order.
2. Create a custom exercise from the builder, set weight/reps and RIR or RPE, add a set, cycle its set type, change rest and add notes. Save; confirm order, numbers, notes, and grouping in the preview.
3. Edit the saved routine, change a target, then cancel; confirm the original is unchanged. Edit and save again.
4. Start the routine, log different weights/reps, mark sets complete, optionally use the previous-set button and effort/rest controls.
5. Finish without updating the saved routine. History must show actual logged values; the saved routine must retain planned values. Check the routine's weekly progress and exercise PR/history screens.
6. Repeat using the other linked client, confirming both clients see the same plan, routine, and finished workout through normal sync. Avoid simultaneous conflicting edits while testing.
7. Verify the corresponding relational rows in PostgreSQL. No database reset or migration is required.
8. Check the builder at a narrow phone width, with the keyboard open and with a long routine; confirm Save Workout remains accessible and all set columns are usable.
