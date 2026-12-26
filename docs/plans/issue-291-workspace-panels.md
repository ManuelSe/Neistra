# Issue 291 — Make workspace tool panels movable and consistent across Neistra

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [291](https://github.com/ManuelSe/Neistra/issues/291), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Build an accessible movable panel with persistent placement](issue-298-panel-shell.md), [Migrate styling, surfaces and inspection tools to movable panels](issue-299-inspection-panels.md), [Migrate molecular editing, minimization and job setup panels](issue-300-editing-panels.md).

## Essential outcome

Give scientists room to work on visible structures while keeping tools open. Establish one panel design for existing tools and future job setup.

## Required verification

- [ ] Audit all launch routes and migrate floating tools. Preserve docked navigation and blocking dialogs.
- [ ] Verify accessible movement, focus, resizing, collapse, snapping and persistence across themes and viewport sizes. Defer sidebar docking and detached windows.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): make workspace tool panels movable and consistent across Neistra`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web test -- workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the launch audits in #299 and #300. Selection and Measurements retain
their established compact coordination. Browser runs covered native surface
preview movement, alignment and job setup. After correcting the Edit scroll
area and supplying the locked AmberTools prefix, 19 accessibility and compact
cases passed with one platform skip. Repeat notice stacking and full gates.
