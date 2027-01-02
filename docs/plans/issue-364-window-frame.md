# Issue 364 — Implement one reusable window component for all window categories

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #364](https://github.com/ManuelSe/Neistra/issues/364) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #363.

## Pilot the shared frame in Selection and a cancel prompt with nested focus and remount checks

- Provide shared content, action and footer slots with explicit category defaults. Use one consistent close action and accessible name. Keep scientific state in the owning workflow.
- Demonstrate the same implementation in a floating scientific tool and a blocking dialog. Preserve focus return, cancellation, unsaved work and modality.
- Cover nested use, removal and remounting, compact presentation, state preservation and accessible labels with component and browser tests.

## Evidence required

Run `corepack pnpm exec playwright test workspace-panels.spec.ts demonstration-job.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

The pilot uses WindowFrame inside Selection, Structure warnings and Modal.
Modal identifies blocking content and skips window controls for initial focus.
Component tests cover nested Escape, draft retention, focus return and remount.
The browser checks include real job cancellation, nested storage settings,
320 px touch and both themes. See [examples](issue-363-window-design.md#rendered-pilot).

Pilot verification passed lint, typecheck, production build and 4,227 web tests
with eight workers. The higher concurrency run had one five-second timeout in
advanced editing. The rerun retained the original timeout. Browser evidence
includes nine frame, placement and zoom cases, two keyboard traversals and
eight job, nested storage and theme cases. Project-specific exclusions remain
unchanged. The dedicated zoom case also passed with saved viewport captures.
The first placement check caught a menu focus change moving Close before
click. Keeping the trailing group together and returning to the menu trigger
after Reset corrected it. Blocking dialog controls use generic labels to avoid
matching the name of the confirmation itself. Later geometry, stacking,
migration and layout work remain separate checkpoints.
