# Issue 369 — Unify specialized dialogs, confirmations, warnings and docked panel headers

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #369](https://github.com/ManuelSe/Neistra/issues/369) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Retain explicit choices, compact drawers and resizable dock regions

- Use the shared header for movable input dialogs, destructive confirmations, scientific warnings and recovery prompts. Keep blocking interactions modal and omit unnecessary controls.
- Cover custom ligand dialogs, nested reviews and compact drawers. Match existing docked panel header styling and appropriate resize and collapse behavior.
- Verify keyboard dismissal, cancel versus confirm, focus return and no click-through. Document any remaining exceptions. Leave transient notices and popovers lightweight.

## Evidence required

Run `corepack pnpm exec playwright test l.spec.ts i.spec.ts g.spec.ts a.spec.ts n.spec.ts d.spec.ts -.spec.ts d.spec.ts e.spec.ts s.spec.ts i.spec.ts g.spec.ts n.spec.ts a.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts -.spec.ts a.spec.ts c.spec.ts c.spec.ts e.spec.ts s.spec.ts s.spec.ts  .spec.ts e.spec.ts n.spec.ts t.spec.ts r.spec.ts y.spec.ts -.spec.ts m.spec.ts e.spec.ts n.spec.ts u.spec.ts -.spec.ts a.spec.ts c.spec.ts c.spec.ts e.spec.ts s.spec.ts s.spec.ts i.spec.ts b.spec.ts i.spec.ts l.spec.ts i.spec.ts t.spec.ts y.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
