# Issue 373 — Qualify the complete migration and prevent independent window implementations

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #373](https://github.com/ManuelSe/Neistra/issues/373) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #367, #368, #369, #370, #371, #372.

## Reconcile source and rendered coverage, test guard failures and document authoring

- Reconcile every inventory route with the rendered result, including new routes since intake. Demonstrate shared component reuse and review every exception.
- Add maintainable checks that detect new independent window headers or custom dialog implementations outside the shared component, with explicit treatment for legitimate non-window surfaces.
- Record before/after visual results, run interaction and accessibility regressions and check molecular workflows, focus, concurrent tools and notifications. Document how to add a new window.

## Evidence required

Run `corepack pnpm exec playwright test w.spec.ts o.spec.ts r.spec.ts k.spec.ts s.spec.ts p.spec.ts a.spec.ts c.spec.ts e.spec.ts -.spec.ts p.spec.ts a.spec.ts n.spec.ts e.spec.ts l.spec.ts s.spec.ts  .spec.ts r.spec.ts e.spec.ts l.spec.ts e.spec.ts a.spec.ts s.spec.ts e.spec.ts -.spec.ts j.spec.ts o.spec.ts u.spec.ts r.spec.ts n.spec.ts e.spec.ts y.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `test(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
