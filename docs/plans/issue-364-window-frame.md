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

Run `corepack pnpm exec playwright test w.spec.ts o.spec.ts r.spec.ts k.spec.ts s.spec.ts p.spec.ts a.spec.ts c.spec.ts e.spec.ts -.spec.ts p.spec.ts a.spec.ts n.spec.ts e.spec.ts l.spec.ts s.spec.ts  .spec.ts d.spec.ts e.spec.ts m.spec.ts o.spec.ts n.spec.ts s.spec.ts t.spec.ts r.spec.ts a.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts -.spec.ts j.spec.ts o.spec.ts b.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
