# Issue 363 — Design the common title bar, window states and controls

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #363](https://github.com/ManuelSe/Neistra/issues/363) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #362.

## Compare real content and long titles with active, inactive, hover, disabled and focus examples

- Show compact headers with optional tool icon, legible title, aligned controls, subtle boundaries and restrained active/inactive treatment. Keep movement arrows out of normal view.
- Provide rendered examples for scientific tools, large settings, information panels, blocking dialogs and compact layouts. Include long titles, warnings and disabled controls.
- Review both themes, hover, focus, keyboard, touch targets and 200% zoom. Specify which controls each category offers and how they behave.

## Evidence required

Run `corepack pnpm exec playwright test w.spec.ts o.spec.ts r.spec.ts k.spec.ts s.spec.ts p.spec.ts a.spec.ts c.spec.ts e.spec.ts -.spec.ts p.spec.ts a.spec.ts n.spec.ts e.spec.ts l.spec.ts s.spec.ts  .spec.ts v.spec.ts i.spec.ts e.spec.ts w.spec.ts e.spec.ts r.spec.ts -.spec.ts w.spec.ts a.spec.ts r.spec.ts n.spec.ts i.spec.ts n.spec.ts g.spec.ts -.spec.ts d.spec.ts e.spec.ts t.spec.ts a.spec.ts i.spec.ts l.spec.ts s.spec.ts -.spec.ts z.spec.ts o.spec.ts o.spec.ts m.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
