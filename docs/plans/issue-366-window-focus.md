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

Run `corepack pnpm exec playwright test s.spec.ts e.spec.ts l.spec.ts e.spec.ts c.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts -.spec.ts t.spec.ts o.spec.ts o.spec.ts l.spec.ts s.spec.ts -.spec.ts k.spec.ts e.spec.ts y.spec.ts b.spec.ts o.spec.ts a.spec.ts r.spec.ts d.spec.ts  .spec.ts m.spec.ts e.spec.ts a.spec.ts s.spec.ts u.spec.ts r.spec.ts e.spec.ts m.spec.ts e.spec.ts n.spec.ts t.spec.ts -.spec.ts a.spec.ts c.spec.ts c.spec.ts e.spec.ts s.spec.ts s.spec.ts i.spec.ts b.spec.ts i.spec.ts l.spec.ts i.spec.ts t.spec.ts y.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
