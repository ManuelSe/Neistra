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

C0 scope recorded. Verification pending.
