# Issue 372 — Audit notification lifetimes and preserve automatic dismissal of simple feedback

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #372](https://github.com/ManuelSe/Neistra/issues/372) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #362.

## Audit producer intent and verify timers, replacement and warning access with a modal open

- Classify routine successes, saved changes, imports, exports and job progress separately from errors, important scientific warnings and actionable recovery. Remove accidental persistence.
- Expire simple feedback after 10 seconds. Protect keyboard focus, manual dismissal, replacement timers and modal focus. Keep consequential messages available.
- Test actual workflow producers, a real-time expiry, message replacement and non-obstruction of window controls. Keep future inbox records independent from banner timers.

## Evidence required

Run `corepack pnpm exec playwright test viewer-notifications.spec.ts selection-tools-notices.spec.ts minimization-notices.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

The application keeps one transient React banner under D-089 and D-153.
Routine saves, clean edits and imports, job submissions and cancellation
acknowledgements use the ten-second deadline. Molecular warnings, surface
removal warnings, errors and requests to inspect or reconcile an outcome stay
available until dismissed or replaced. An unchanged pose import keeps its
warning text. Imported job results use the returned entry's warnings. Both
compact and desktop job panels forward the lifetime with the message.

Export review, download links, job progress and results retain their workflow
lifetimes. Banner expiry has no storage or job side effects and creates no
inbox dependency.

### Focused checks

- [Application producers](../../apps/web/src/test/notification-producers.test.tsx)
  and [notice lifetime](../../apps/web/src/test/notifications.test.tsx) exercise
  replacement, warning metadata, keyboard deferral and dismissal across dialogs,
  alerts and compact drawers. These and the job, new molecule, installed run
  and pose browser suites passed 61 tests.
- [Viewer notices](../../tests/e2e/viewer-notifications.spec.ts) measure real
  elapsed time for a checkpoint, verify identical replacements and retain
  import warnings across a modal while focus stays inside it.
- [Selection tools](../../tests/e2e/selection-tools-notices.spec.ts) cover window
  controls, long diagnostics, open drafts and zoom. [Quick minimization](../../tests/e2e/minimization-notices.spec.ts)
  checks access to warned results and Undo/Redo.

The isolated browser command above passed 32 of 36 routes on the first
run. The same command with `--last-failed` passed all four remaining routes
without changing deadlines. Live reloads occurred during the initial desktop
draft and focus checks and the light zoom check. The mobile diagnostic test
timed out waiting for Control+End to reach the bottom on its first run.
Browser scheduling and keyboard focus can delay expiry. These checks cover
the current single banner only.
