# Issue 368 — Migrate management, Settings, project and file workflows to the shared window

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #368](https://github.com/ManuelSe/Neistra/issues/368) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Retain long lists, selected files, validation and footer access during resize

- Cover project browser and creation, Settings, plugin management, compute, import/export, archive and trajectory workflows, file browsers and their nested windows.
- Resize, move and maximize with realistic content. Keep validation, action buttons and long lists usable while preserving drafts, file choices and focus.
- Check desktop and compact paths and record visual evidence. Keep the plugin catalog and authentication redesign in the administration program.

## Evidence required

Run `corepack pnpm exec playwright test project-lifecycle.spec.ts export-archive.spec.ts workspace-trajectory-storage.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
