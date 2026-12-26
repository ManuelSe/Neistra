# Issue 300 — Migrate molecular editing, minimization and job setup panels

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [300](https://github.com/ManuelSe/Neistra/issues/300), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Make workspace tool panels movable and consistent across Neistra](issue-291-workspace-panels.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #298.

## Essential outcome

Migrate editing, ligand and protein tools, minimization and job setup. Cover future alignment panels with the same shell. Preserve draft, preview, cancel and undo semantics. Keep navigation panes docked and true blocking dialogs modal. Test all supported browsers, themes, keyboard-only operation and simultaneous panels.

## Required verification

- [ ] Exercise ligand and protein edits with draft state and selections intact while moving panels. Check undo after applying changes.
- [ ] Verify keyboard focus returns to the launcher and that overlapping panels never intercept hidden controls.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): migrate molecular editing, minimization and job setup panels`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web test -- workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
