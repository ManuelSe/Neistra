# Issue 362 — Inventory every window, panel and dialog launch path

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #362](https://github.com/ManuelSe/Neistra/issues/362) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are none.

## Trace every launcher and variant before presentation changes

- Inspect every reachable screen from menus, shortcuts, toolbars, contextual actions, jobs, results, settings and recovery flows. Include nested dialogs, inspection modes and responsive drawers.
- Record source, launch route, screenshot, category, blocking behavior, controls, persistence, focus and known gaps for each variant.
- Assign a migration target or explain each exception. Distinguish windows from menus, tooltips and notices. Use this inventory for final coverage.

## Evidence required

Run `corepack pnpm exec playwright test workspace-panels.spec.ts project-lifecycle.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `docs(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
