# Issue 299 — Migrate styling, surfaces and inspection tools to movable panels

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [299](https://github.com/ManuelSe/Neistra/issues/299), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Make workspace tool panels movable and consistent across Neistra](issue-291-workspace-panels.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #298.

## Essential outcome

Migrate styling, surfaces, interactions and information tools. Preserve picking, live previews and shortcuts. Audit every tool launch route and list exceptions explicitly.

## Required verification

- [ ] Inventory all floating inspection tools and verify that each uses the shared shell or document a genuine modal exception.
- [ ] Move an open panel during a surface preview and while picking. Check light and dark themes, focus and cancellation.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): migrate styling, surfaces and inspection tools to movable panels`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web test -- workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Inspection route audit

The title controls attach to the existing dialog. Each route retains its own
selection, draft, launch anchor and focus return.

| Launch route | Owner | Treatment |
| --- | --- | --- |
| Viewer toolbar → Selection tools and Measurements | SelectionTools, MeasurementTool | Shared placement under #298. Selection retains its own collapse control. |
| Viewer toolbar → Style selection | SelectionStyleDialog → SelectionPalette | Move the palette and retain the active selection. |
| Toolbar, Style selection or Display → create or manage surfaces | SurfaceManager → SurfaceEditor | One manager for all routes. Keep appearance previews active while transferring focus to placement controls. |
| Viewer toolbar → Interactions | InteractionPanel | Retain its existing collapse control, captured target and status. |
| Viewer toolbar → Open viewer controls | ViewerControls | Display, camera and scene controls share one movable window, including with no active structure. |
| Viewer status → warnings | ViewerWarningDetails | Keep outside-click dismissal and the keyboard-scrollable warning list. |
| Viewer information strip → Atom details or Measurement targets | ViewerInformationStrip | Separate placement keys for inspection and ordering. Preserve the source guards. |
| Entry actions → Details or Components → Details | EntryDetails, ComponentDetails | Desktop inspection is modeless. In the compact Projects drawer keep modal focus and placement above the drawer. Omit collapse inside that blocking drawer. |
| Trajectory transport → frame, time or playback settings | PlayerControls | Each popup has its own placement. The transport stays docked. |

The project browser, information inspector, sequence view, history and job monitor
remain docked or in their compact navigation drawers. Tooltips, action menus,
passive viewer labels and notices have no independent task window. Editing,
movement, alignment, minimization and job setup belong to #300.

Blocking dialogs retain their existing focus scopes. Projects, import, export,
folder grants, installation settings and archive operations own file or project
transactions. Entry changes, group membership, ligand designation, new molecules,
property preferences and job cancellation require an explicit choice. Trajectory
visibility, display transforms and frame extraction operate on paused input and
require explicit apply, cancel or extraction before resuming playback.

Focused ESLint passed on the changed inspection components and unit test.
The following command passed 114 tests in nine suites, including preview
retention through movement and resize, Escape cancellation and explicit save.

```bash
corepack pnpm --dir apps/web exec vitest run --maxWorkers=2 \
  surface-manager.test surface-editor.test project-navigation.test \
  interaction-panel.test selection-style-dialog.test trajectory-controls.test \
  viewer-information-strip.test viewer-controls.test viewer-warning-details.test
```

The browser case in `tests/e2e/surface-workflow.spec.ts` checks native opacity,
camera, selection count, source draft and project revision around movement.
Browser qualification, integrated review and release are pending.

## Release verification

[PR #352](https://github.com/ManuelSe/Neistra/pull/352) shipped this scope in [v0.57.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.57.0). [Verified outcome](https://github.com/ManuelSe/Neistra/issues/299#issuecomment-8140580284).

See [the panel verification](issue-291-workspace-panels.md#release-verification).
