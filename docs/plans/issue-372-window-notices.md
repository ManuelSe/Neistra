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

Run `corepack pnpm exec playwright test v.spec.ts i.spec.ts e.spec.ts w.spec.ts e.spec.ts r.spec.ts -.spec.ts n.spec.ts o.spec.ts t.spec.ts i.spec.ts f.spec.ts i.spec.ts c.spec.ts a.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts s.spec.ts  .spec.ts s.spec.ts e.spec.ts l.spec.ts e.spec.ts c.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts -.spec.ts t.spec.ts o.spec.ts o.spec.ts l.spec.ts s.spec.ts -.spec.ts n.spec.ts o.spec.ts t.spec.ts i.spec.ts c.spec.ts e.spec.ts s.spec.ts  .spec.ts m.spec.ts i.spec.ts n.spec.ts i.spec.ts m.spec.ts i.spec.ts z.spec.ts a.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts -.spec.ts n.spec.ts o.spec.ts t.spec.ts i.spec.ts c.spec.ts e.spec.ts s.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
