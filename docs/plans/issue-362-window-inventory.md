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

## Baseline route register

The Before column uses the d0efa772 runtime. After shows the corresponding
Chromium views during integration. Several launchers can share one view.
Some captures show the opening transition.
The focus column combines the starting policy and the state to preserve.

| Key | Current controls, modality and placement | Gap and migration target |
| --- | --- | --- |
| F | Nonmodal tool, grip, arrows, resize steps, reset and usually fold. Browser v1 rectangle, tool-specific focus. | Whole-title drag, edge resize, maximize and persistent fold in the shared tool frame. |
| I | Nonmodal information with the same grip, rectangle and close controls. | Shared information frame, keep reading and navigation. |
| P | Nonmodal short input anchored to the player with a saved grip rectangle. | Shared small input, movement and close only. |
| M | Blocking Modal with close and workflow actions, first eligible control and launcher return. No placement. | Full shared frame with containment, nested ownership and normal bounds. |
| S | Blocking Modal with the same focus policy and no placement. | Movable small frame, explicit actions, no resize, fold or maximize. |
| C | Custom blocking dialog with own header, close and action row. No placement. | Shared configuration frame with current focus and choice semantics. |
| B | Blocking information inside a drawer, v1 grip and close. | Shared nested information frame, remain above drawer. |
| D | Nonmodal dock, separator and collapse or hide, browser preferences. | Shared dock header, keep existing axis, keyboard resizing and collapse. |
| A | Blocking drawer, backdrop and Escape, transient position and trapped Tab. | Shared compact header, preserve breakpoint and focus return. |
| T | Nonmodal player dock with player-owned collapse, no free placement. | Shared dock styling with player actions intact. |

| ID | Source | Launch route and variant | Key | Focus or special state | Before | After |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | [App](../../apps/web/src/App.tsx) | Projects via brand or project switcher | M | Project list, return to switcher | [Desktop](../assets/windows/before/desktop-projects.jpg) [Compact](../assets/windows/before/compact-projects.jpg) | [Desktop](../assets/windows/after/desktop-projects.jpg) [Compact](../assets/windows/after/compact-projects.jpg) |
| 2 | [App](../../apps/web/src/App.tsx) | Projects → Create, or empty workspace → Create project | S | Name field, preserve form | [Desktop](../assets/windows/before/desktop-create-project.jpg) | [Desktop](../assets/windows/after/desktop-create-project.jpg) |
| 3 | [App](../../apps/web/src/App.tsx) | Entry actions → Rename | S | Name field, return via entry ticket | [Desktop](../assets/windows/before/desktop-rename-structure.jpg) | [Desktop](../assets/windows/after/desktop-rename-structure.jpg) |
| 4 | [App](../../apps/web/src/App.tsx) | Entry actions → Delete | S | Cancel, return via entry ticket | [Desktop](../assets/windows/before/desktop-delete-structure.jpg) | [Desktop](../assets/windows/after/desktop-delete-structure.jpg) |
| 5 | [NewMoleculeDialog](../../apps/web/src/components/NewMoleculeDialog.tsx) | Project browser or empty canvas → New molecule | S | Name field, continue to Edit | [Desktop](../assets/windows/before/desktop-new-molecule.jpg) | [Desktop](../assets/windows/after/desktop-new-molecule.jpg) |
| 6 | [GroupMembershipDialog](../../apps/web/src/components/GroupMembershipDialog.tsx) | Entries → Create group | S | Name and selected entries | [Desktop](../assets/windows/before/desktop-create-group.jpg) | [Desktop](../assets/windows/after/desktop-create-group.jpg) |
| 7 | [GroupMembershipDialog](../../apps/web/src/components/GroupMembershipDialog.tsx) | Entries → Move to group | S | Destination and selection | [Desktop](../assets/windows/before/desktop-move-to-group.jpg) | [Desktop](../assets/windows/after/desktop-move-to-group.jpg) |
| 8 | [ImportDialog](../../apps/web/src/components/ImportDialog.tsx) | Top bar or empty canvas → Import structures | M | File picker, progress, retry and warning review | [Desktop](../assets/windows/before/desktop-import-structures.jpg) | [Desktop](../assets/windows/after/desktop-import-structures.jpg) |
| 9 | [ArchiveImportDialog](../../apps/web/src/components/ArchiveImportDialog.tsx) | Projects → Import project archive | M | File choice and conflict recovery | [Desktop](../assets/windows/before/desktop-import-project-archive.jpg) | [Desktop](../assets/windows/after/desktop-import-project-archive.jpg) |
| 10 | [ExportDialog](../../apps/web/src/components/ExportDialog.tsx) | Top bar → Export, including archive and selection modes | M | Scope, format and warning review | [Desktop](../assets/windows/before/desktop-export.jpg) | [Desktop](../assets/windows/after/desktop-export.jpg) |
| 11 | [StorageSettingsDialog](../../apps/web/src/trajectory/StorageSettingsDialog.tsx) | Settings gear or trajectory storage setup | M | Return to gear or nested launcher | [Desktop](../assets/windows/before/desktop-settings.jpg) | [Desktop](../assets/windows/after/desktop-settings.jpg) |
| 12 | [TrajectoryDialog](../../apps/web/src/trajectory/TrajectoryDialog.tsx) | Import → trajectory or recording drop | M | Pairing, segment order, storage and validation | [Desktop](../assets/windows/before/desktop-import-trajectory.jpg) | [Desktop](../assets/windows/after/desktop-import-trajectory.jpg) |
| 13 | [TrajectoryDialog](../../apps/web/src/trajectory/TrajectoryDialog.tsx) | Entry menu or details → Trajectory files | M | Relink and recover, return to entry | [Desktop](../assets/windows/before/desktop-trajectory-files.jpg) | [Desktop](../assets/windows/after/desktop-trajectory-files.jpg) |
| 14 | [FolderBrowser](../../apps/web/src/trajectory/FolderBrowser.tsx) | Pairing → Browse topology | M | Authorized folders, return to pairing | [Desktop](../assets/windows/before/desktop-browse-topology.jpg) | [Desktop](../assets/windows/after/desktop-browse-topology.jpg) |
| 15 | [FolderBrowser](../../apps/web/src/trajectory/FolderBrowser.tsx) | Pairing → Browse trajectory or numbered segment | M | Preserve chosen segment and scroll | [Desktop](../assets/windows/before/desktop-browse-trajectory.jpg) | [Desktop](../assets/windows/after/desktop-browse-trajectory.jpg) |
| 16 | [TransformControls](../../apps/web/src/trajectory/TransformControls.tsx) | Player → Display transforms | M | Reference frame and preview | [Desktop](../assets/windows/before/desktop-display-transforms.jpg) | [Desktop](../assets/windows/after/desktop-display-transforms.jpg) |
| 17 | [Visibility](../../apps/web/src/trajectory/Visibility.tsx) | Player → Trajectory visibility | M | Component selection | [Desktop](../assets/windows/before/desktop-trajectory-visibility.jpg) | [Desktop](../assets/windows/after/desktop-trajectory-visibility.jpg) |
| 18 | [Snapshot](../../apps/web/src/trajectory/Snapshot.tsx) | Player → Extract frame | S | Recorded frame name | [Desktop](../assets/windows/before/desktop-extract-frame.jpg) | [Desktop](../assets/windows/after/desktop-extract-frame.jpg) |
| 19 | [PlayerControls](../../apps/web/src/trajectory/PlayerControls.tsx) | Player → frame count | P | Input, return to readout or dock | [Desktop](../assets/windows/before/desktop-jump-to-frame.jpg) | [Desktop](../assets/windows/after/desktop-jump-to-frame.jpg) |
| 20 | [PlayerControls](../../apps/web/src/trajectory/PlayerControls.tsx) | Player → recorded time | P | Input, available for timed sources | [Desktop](../assets/windows/before/desktop-jump-to-time.jpg) | [Desktop](../assets/windows/after/desktop-jump-to-time.jpg) |
| 21 | [PlayerControls](../../apps/web/src/trajectory/PlayerControls.tsx) | Player → Playback settings | F | First input, preserve player anchor | [Desktop](../assets/windows/before/desktop-playback-settings.jpg) | [Desktop](../assets/windows/after/desktop-playback-settings.jpg) |
| 22 | [PluginManager](../../apps/web/src/components/PluginManager.tsx) | Built-in Jobs or Run job → Manage plugins | M | Environment controls, return to owning button | [Desktop](../assets/windows/before/desktop-manage-plugins.jpg) | [Desktop](../assets/windows/after/desktop-manage-plugins.jpg) |
| 23 | [ComputeDialog](../../apps/web/src/host/ComputeDialog.tsx) | Jobs or Runs → Compute | M | Profile form, return to trigger | [Desktop](../assets/windows/before/desktop-compute.jpg) | [Desktop](../assets/windows/after/desktop-compute.jpg) |
| 24 | [PipelineEditor](../../apps/web/src/host/PipelineEditor.tsx) | Jobs or Runs → Pipelines | F | Heading, preserve stages and return to trigger | [Desktop](../assets/windows/before/desktop-pipelines.jpg) | [Desktop](../assets/windows/after/desktop-pipelines.jpg) |
| 25 | [JobSubmitDialog](../../apps/web/src/components/JobSubmitDialog.tsx) | Top Jobs, lower Jobs → New, Runs → New or reuse | F | Selector or heading, preserve submitted work | [Desktop](../assets/windows/before/desktop-run-job.jpg) [Compact](../assets/windows/before/compact-run-job.jpg) | [Desktop](../assets/windows/after/desktop-run-job.jpg) [Compact](../assets/windows/after/compact-run-job.jpg) |
| 26 | [JobsPanel](../../apps/web/src/components/JobsPanel.tsx) | Built-in job details → Cancel | S | Keep running, cancel only on explicit action | [Desktop](../assets/windows/before/desktop-cancel-job.jpg) | [Desktop](../assets/windows/after/desktop-cancel-job.jpg) |
| 27 | [InstalledRuns](../../apps/web/src/host/InstalledRuns.tsx) | Runs → Cancel run | S | Keep running, scheduled variant also has operator input | [Desktop](../assets/windows/before/desktop-cancel-run-review.jpg) | [Desktop](../assets/windows/after/desktop-cancel-run-review.jpg) |
| 28 | [InstalledRuns](../../apps/web/src/host/InstalledRuns.tsx) | Runs → result file → Import structures | S | Confirm exact output and project | [Desktop](../assets/windows/before/desktop-import-structures-review.jpg) | [Desktop](../assets/windows/after/desktop-import-structures-review.jpg) |
| 29 | [InstalledRuns](../../apps/web/src/host/InstalledRuns.tsx) | Runs → primary result → Import primary PDB | S | Review primary file | [Desktop](../assets/windows/before/desktop-import-primary-pdb-review.jpg) | [Desktop](../assets/windows/after/desktop-import-primary-pdb-review.jpg) |
| 30 | [PoseBrowser](../../apps/web/src/host/PoseBrowser.tsx) | Result browser → Import selected pairs | S | Review paired selection | [Desktop](../assets/windows/before/desktop-import-selected-pairs-review.jpg) | [Desktop](../assets/windows/after/desktop-import-selected-pairs-review.jpg) |
| 31 | [TrajectoryResult](../../apps/web/src/host/TrajectoryResult.tsx) | Result browser → Add trajectory | S | Linked result review | [Desktop](../assets/windows/before/desktop-add-trajectory-review.jpg) | [Desktop](../assets/windows/after/desktop-add-trajectory-review.jpg) |
| 32 | [workflow](../../apps/web/src/alignment/workflow.tsx) | Align or Alignment options → protein, review and preview | F | Focusable aside, preserve compact preview and dismissal rules | [Desktop](../assets/windows/before/desktop-protein-alignment-results.jpg) | [Desktop](../assets/windows/after/desktop-protein-alignment-results.jpg) |
| 33 | [LigandPanel](../../apps/web/src/alignment/LigandPanel.tsx) | Alignment options → Ligand Superposition | F | Aside and feedback, preserve pair picks | [Desktop](../assets/windows/before/desktop-ligand-superposition.jpg) | [Desktop](../assets/windows/after/desktop-ligand-superposition.jpg) |
| 34 | [MolecularEditPanel](../../apps/web/src/components/MolecularEditPanel.tsx) | Edit molecule → More editing tools, molecule or protein | F | Panel or projected input, Back restores launcher | [Desktop](../assets/windows/before/desktop-edit-molecule.jpg) | [Desktop](../assets/windows/after/desktop-edit-molecule.jpg) |
| 35 | [MolecularEditPanel](../../apps/web/src/components/MolecularEditPanel.tsx) | Edit → compact proposal and recovery | F | No grip while inspecting, retain Apply and Cancel | [Compact](../assets/windows/before/compact-edit-molecule.jpg) | [Compact](../assets/windows/after/compact-edit-molecule.jpg) |
| 36 | [SelectionTools](../../apps/web/src/components/SelectionTools.tsx) | Selection tools → query and operations | F | Heading, own fold and visit-aware return | [Desktop](../assets/windows/before/desktop-selection-tools.jpg) [Compact](../assets/windows/before/compact-selection-tools.jpg) | [Desktop](../assets/windows/after/desktop-selection-tools.jpg) [Compact](../assets/windows/after/compact-selection-tools.jpg) |
| 37 | [SelectionPalette](../../apps/web/src/components/SelectionPalette.tsx) | Style selection | F | First available style, viewer fallback | [Desktop](../assets/windows/before/desktop-style-selection.jpg) | [Desktop](../assets/windows/after/desktop-style-selection.jpg) |
| 38 | [MeasurementTool](../../apps/web/src/components/MeasurementTool.tsx) | Measurements → ordered picks, saved distances and close contacts | F | Heading or review, retain minimized pick mode | [Desktop](../assets/windows/before/desktop-measurements.jpg) | [Desktop](../assets/windows/after/desktop-measurements.jpg) |
| 39 | [InteractionPanel](../../apps/web/src/components/InteractionPanel.tsx) | Interactions → scope, contacts and help | F | Workflow control, own collapse | [Desktop](../assets/windows/before/desktop-interactions.jpg) | [Desktop](../assets/windows/after/desktop-interactions.jpg) |
| 40 | [MovementOverlay](../../apps/web/src/components/MovementOverlay.tsx) | Movement toolbar → More movement tools | F | First enabled button, preserve manipulation mode | [Desktop](../assets/windows/before/desktop-more-movement-tools.jpg) | [Desktop](../assets/windows/after/desktop-more-movement-tools.jpg) |
| 41 | [MovementOverlay](../../apps/web/src/components/MovementOverlay.tsx) | Movement toolbar → help and scientific limits | I | First enabled button, keep warning accessible | [Desktop](../assets/windows/before/desktop-movement-help-and-scientific-limits.jpg) | [Desktop](../assets/windows/after/desktop-movement-help-and-scientific-limits.jpg) |
| 42 | [MinimizationPanel](../../apps/web/src/components/MinimizationPanel.tsx) | Minimize selection → setup and live review, or Ctrl+M → quick run | F | Panel, guarded close during work | [Desktop](../assets/windows/before/desktop-minimize-selection.jpg) | [Desktop](../assets/windows/after/desktop-minimize-selection.jpg) |
| 43 | [SurfaceManager](../../apps/web/src/components/SurfaceManager.tsx) | Surfaces or viewer controls → surface creation and management | F | Conditional focus for explicit launch | [Desktop](../assets/windows/before/desktop-surfaces.jpg) | [Desktop](../assets/windows/after/desktop-surfaces.jpg) |
| 44 | [ViewerControls](../../apps/web/src/components/ViewerControls.tsx) | Open viewer controls → display, navigation and scenes | F | Panel when invoked from launcher | [Desktop](../assets/windows/before/desktop-viewer-controls.jpg) | [Desktop](../assets/windows/after/desktop-viewer-controls.jpg) |
| 45 | [ViewerInformationStrip](../../apps/web/src/components/ViewerInformationStrip.tsx) | Selection readout → Atom details | I | Content, preserve atom paging and retry | [Desktop](../assets/windows/before/desktop-atom-details.jpg) | [Desktop](../assets/windows/after/desktop-atom-details.jpg) |
| 46 | [ViewerInformationStrip](../../apps/web/src/components/ViewerInformationStrip.tsx) | Selection readout → Order or Inspect measurement targets | I | Content, preserve ordered identity | [Desktop](../assets/windows/before/desktop-measurement-targets.jpg) | [Desktop](../assets/windows/after/desktop-measurement-targets.jpg) |
| 47 | [ViewerWarningDetails](../../apps/web/src/components/ViewerWarningDetails.tsx) | Visible structure warning count → Inspect | I | Content and scrollable warning list | [Desktop](../assets/windows/before/desktop-structure-warnings.jpg) [Compact](../assets/windows/before/compact-structure-warnings.jpg) | [Desktop](../assets/windows/after/desktop-structure-warnings.jpg) [Compact](../assets/windows/after/compact-structure-warnings.jpg) |
| 48 | [EntryDetails](../../apps/web/src/components/EntryDetails.tsx) | Entry actions → Details | I | Content, restore row or fallback | [Desktop](../assets/windows/before/desktop-entry-details.jpg) | [Desktop](../assets/windows/after/desktop-entry-details.jpg) |
| 49 | [EntryDetails](../../apps/web/src/components/EntryDetails.tsx) | Project drawer → entry actions → Details | B | Content inside nested modal, no fold | [Compact](../assets/windows/before/compact-entry-details.jpg) | [Compact](../assets/windows/after/compact-entry-details.jpg) |
| 50 | [ComponentDetails](../../apps/web/src/components/ComponentDetails.tsx) | Components → row information or hierarchy warning details | I | Content, restore virtual row or fallback | [Desktop](../assets/windows/before/desktop-component-details.jpg) | [Desktop](../assets/windows/after/desktop-component-details.jpg) |
| 51 | [ComponentDetails](../../apps/web/src/components/ComponentDetails.tsx) | Project drawer → Components → Details | B | Nested modal with no fold | [Compact](../assets/windows/before/compact-component-details.jpg) | [Compact](../assets/windows/after/compact-component-details.jpg) |
| 52 | [LigandDesignationControls](../../apps/web/src/components/LigandDesignationControls.tsx) | Ligand information → choose, add or replace, or hierarchy → assign | C | Heading, preserve candidate and paging | [Desktop](../assets/windows/before/desktop-choose-ligand-of-interest.jpg) | [Desktop](../assets/windows/after/desktop-choose-ligand-of-interest.jpg) |
| 53 | [LigandProperties](../../apps/web/src/components/LigandProperties.tsx) | Ligand information → Property options | C | First checkbox, property draft and trigger return | [Desktop](../assets/windows/before/desktop-property-options.jpg) | [Desktop](../assets/windows/after/desktop-property-options.jpg) |
| 54 | [ProjectBrowser](../../apps/web/src/components/ProjectBrowser.tsx) | Left project browser → Entries and Components | D | Entry and hierarchy keyboard navigation | [Desktop](../assets/windows/before/desktop-docks.jpg) | [Desktop](../assets/windows/after/desktop-docks.jpg) |
| 55 | [LowerPanel](../../apps/web/src/components/LowerPanel.tsx) | Lower tabs → properties, history, jobs, logs, runs and results | D | Tab keyboard navigation and inline results | [Desktop](../assets/windows/before/desktop-docks.jpg) | [Desktop](../assets/windows/after/desktop-docks.jpg) |
| 56 | [LigandInformationPanel](../../apps/web/src/components/LigandInformationPanel.tsx) | Right pane → Ligand information | D | Retain reading position and focus | [Desktop](../assets/windows/before/desktop-docks.jpg) | [Desktop](../assets/windows/after/desktop-docks.jpg) |
| 57 | [App](../../apps/web/src/App.tsx) | Compact → Project browser | A | First action, contain Tab, return to trigger | [Compact](../assets/windows/before/compact-browser.jpg) | [Compact](../assets/windows/after/compact-browser.jpg) |
| 58 | [App](../../apps/web/src/App.tsx) | Compact → Ligand information | A | Resume reading or first eligible control | [Compact](../assets/windows/before/compact-ligand.jpg) | [Compact](../assets/windows/after/compact-ligand.jpg) |
| 59 | [App](../../apps/web/src/App.tsx) | Compact → History and jobs | A | Tab controls and nested job prompts | [Compact](../assets/windows/before/compact-history.jpg) | [Compact](../assets/windows/after/compact-history.jpg) |
| 60 | [SequenceViewer](../../apps/web/src/components/SequenceViewer.tsx) | Protein chains → Sequence or Alignment, or Show sequences after hiding | D | Resize, fold and hide, restore toolbar focus | [Desktop](../assets/windows/before/desktop-sequences.png) | [Desktop](../assets/windows/after/desktop-sequences.png) |
| 61 | [PlayerControls](../../apps/web/src/trajectory/PlayerControls.tsx) | Show recording → trajectory player | T | Player controls, collapse and readout fallback | [Desktop](../assets/windows/before/desktop-playback-settings.jpg) | [Desktop](../assets/windows/after/desktop-playback-settings.jpg) |
| 62 | [MolecularEditPanel](../../apps/web/src/components/MolecularEditPanel.tsx) | Edit → Inspect placement | F | Compact inspection strip, Apply and Cancel remain reachable | [Desktop](../assets/windows/before/desktop-inspection.png) | [Desktop](../assets/windows/after/desktop-inspection.png) |

## Coverage boundaries

The baseline source sweep covered 18 placement sites, 20 Modal sites and the two
custom ligand dialogs, custom mobile shell, alignment asides and dock headers.
The count is by JSX site. Movement, viewer information, player, entry, project,
group and result titles depend on workflow state. The Edit inspection strip
temporarily removes the grip. Selection and Interactions own their fold state.
An active Run job notice can cover its header. Edit, Run job and Selection place
Close at different positions. Compact Edit crowds the activity label.

Keep entry and alignment menus, sequence key popover, tooltips, selects, inline
disclosures, file inputs and viewer toolbars within their current owners.
Movement commands and camera recovery stay visible in place. The latter is
an actionable status. Neither is an independent window. Built-in logs, result
tables, reports, plots, monitor and previews remain embedded in Jobs. History
is mounted embedded in LowerPanel. The application notice is covered by
[#372](issue-372-window-notices.md), independently of window layout.

Captures use disposable fixture projects. Installed run cancellation and the
four result confirmations use synthetic run responses in the actual Jobs
interface. No live provider, scheduler or import was exercised by those
confirmations. The player is visible beneath Playback settings. Browser
screenshots document appearance only. They do not establish keyboard, touch
or final release acceptance.

## Progress

On 2027-01-01 the focused command passed nine cases with the existing
desktop-only entry command case skipped on mobile. The placement inspection
and release journey passed unmodified on Chromium. Two instrumented collection
runs timed out on the release journey and Undo-partial residue state. Both
original cases passed on rerun. The capture runs are excluded from gate totals.
The two folder browsers, four detail and movement cases and simulated result
reviews were also exercised separately. See [qualification](issue-373-window-qualification.md)
for shared frame coverage and exceptions.
