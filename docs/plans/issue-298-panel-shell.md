# Issue 298 — Build an accessible movable panel with persistent placement

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [298](https://github.com/ManuelSe/Neistra/issues/298), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Make workspace tool panels movable and consistent across Neistra](issue-291-workspace-panels.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Define a shared panel shell with an accessible title bar, pointer and keyboard movement, focus return, stacking, edge snapping, collapse, suitable resizing, reset position and viewport bounds. Keep anchored defaults on first use. Remember placement per user, panel and device. Refit on resize, zoom and layout changes. Provide a compact narrow-window fallback.

## Required verification

- [ ] Drag and keyboard-move two panels without losing focus or triggering viewer gestures. Snap, collapse, restore, resize and reset independently.
- [ ] Reopen on smaller and zoomed displays. Keep the header reachable and preserve first-use placement.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): build an accessible movable panel with persistent placement`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web test -- workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

The grip supports pointer capture, arrow keys, Shift to resize, Home to
reset, and click controls for touch or switch access. The rectangle is
stored only after an adjustment. Unit cases cover corrupt storage, fitting
and edge snapping. The two-panel browser test covers independent movement,
collapse, reopening, reset and viewport changes. Continue interruption,
touch and narrow-window qualification.

## Release verification

[PR #352](https://github.com/ManuelSe/Neistra/pull/352) shipped this scope in [v0.57.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.57.0). [Verified outcome](https://github.com/ManuelSe/Neistra/issues/298#issuecomment-8140578854).

See [the panel verification](issue-291-workspace-panels.md#release-verification).
