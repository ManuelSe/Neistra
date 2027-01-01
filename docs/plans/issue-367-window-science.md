# Issue 367 — Migrate scientific tools, editors and inspection panels to the shared window

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #367](https://github.com/ManuelSe/Neistra/issues/367) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Match every tool route to its prior behavior including inspection, results and alternate launchers

- Cover alignment, molecular editing, minimization, movements, selection, styling, surfaces, interactions, measurements, atom and component details, warnings and viewer controls.
- Cover trajectory tools, analysis, job setup, pipelines and results. Preserve previews, picking, live job state and existing molecular semantics.
- Verify multiple tools side by side, collapse and restore during editing, and narrow-screen inspection. Attach migration evidence to every applicable inventory entry.

## Evidence required

Run `corepack pnpm exec playwright test c.spec.ts o.spec.ts m.spec.ts p.spec.ts a.spec.ts c.spec.ts t.spec.ts -.spec.ts e.spec.ts d.spec.ts i.spec.ts t.spec.ts -.spec.ts w.spec.ts o.spec.ts r.spec.ts k.spec.ts f.spec.ts l.spec.ts o.spec.ts w.spec.ts s.spec.ts  .spec.ts l.spec.ts i.spec.ts g.spec.ts a.spec.ts n.spec.ts d.spec.ts -.spec.ts a.spec.ts l.spec.ts i.spec.ts g.spec.ts n.spec.ts m.spec.ts e.spec.ts n.spec.ts t.spec.ts  .spec.ts m.spec.ts e.spec.ts a.spec.ts s.spec.ts u.spec.ts r.spec.ts e.spec.ts m.spec.ts e.spec.ts n.spec.ts t.spec.ts s.spec.ts  .spec.ts t.spec.ts r.spec.ts a.spec.ts j.spec.ts e.spec.ts c.spec.ts t.spec.ts o.spec.ts r.spec.ts y.spec.ts / --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
