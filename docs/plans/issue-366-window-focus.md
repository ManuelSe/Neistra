# Issue 366 — Coordinate active windows, stacking and keyboard focus across simultaneous tools

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #366](https://github.com/ManuelSe/Neistra/issues/366) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #364.

## Exercise separate activation and picking, nested cancellation and keyboard return

- Bring the selected window forward without resetting drafts. Test several overlapping scientific tools, including selection and measurements.
- Keep blocking dialogs above their owners. Restore focus on close and prevent background commands, camera controls or Escape from handling the same action twice.
- Verify that notices, menus and nested dialogs remain reachable and that closing a window never implicitly cancels an active job.

## Evidence required

Run `corepack pnpm exec playwright test selection-tools-keyboard.spec.ts measurement-accessibility.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

The stack regression checks three peers and a modal. Fifty focused minimization tests passed. The held-submission browser test passed on desktop and touch. Measurement at 320 pixels and actual browser zoom and keyboard traversal passed on desktop. Full cross-tool checks continue during migration. See D-360-ACTIVATION.
