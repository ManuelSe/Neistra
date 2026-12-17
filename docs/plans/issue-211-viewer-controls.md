# Issue 211 — Collapsible viewer tools

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #211](https://github.com/ManuelSe/Neistra/issues/211) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## A3 — Essential outcome and acceptance

Prerequisite — Independent design, integrate after #210.

Group fit, center, orientation and representation under View, level and styling under Selection, editing, measurements, interactions and surfaces under Modeling. Inventory existing actions and shortcuts before moving them. Use compact icons, names, tooltips and active states. Collapse together to one reachable edge control. Restore in one action or with a documented shortcut outside text inputs. Persist preference locally with safe fallback.

Keep active operation, cancellation, errors and critical warnings available. Move focus to restore then back to the invoking group. Preserve camera, molecular data, selection and drafts without opening other panels. Check mouse, touch, keyboard, zoom, both themes, narrow and desktop screenshots, reload, overlap, reclaimed-space picking and cancellation while collapsed. No project schema change.

## Control inventory

- **View** keeps Fit all visible, Focus selection, Focus visible ligands, the
  Display launcher, Detach viewer and Show sequences. Display retains
  entry representation, labels, visibility, scenes, projection, isolation
  and zoom. A nonmodal panel can scroll beyond a short canvas.
- **Selection** keeps the current picking level, Selection tools and Style
  selection. The narrow layout uses the picking selector. Existing mouse
  gestures and keyboard modifiers retain their meanings.
- **Modeling** groups the three existing Transform, Edit and Minimize
  launchers with Measurements, interaction visibility, Interactions and
  a direct Surfaces action. Existing selection and display surface paths
  remain available. Ctrl+M, movement Space and contextual Escape retain
  their owners.
- **Collapse viewer tools** leaves a single edge button to restore ordinary
  tools. Alt+Shift+V toggles them outside editing fields and modal dialogs.
  A keyboard invocation from a tool restores its focus when available.
  The workspace preference falls back to session state when storage fails.
  Existing warnings, errors, recovery actions and active operations remain
  available. Toolbar visibility leaves molecular and camera state alone.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
corepack pnpm --dir apps/web exec vitest run viewer-tools-toggle viewer-toolbar viewer-controls viewer-adapter workspace-project-visit selection-style-dialog interaction-panel
corepack pnpm exec playwright test tests/e2e/viewer-tools-collapse.spec.ts --workers=1
corepack pnpm exec playwright test tests/e2e/viewer-controls.spec.ts tests/e2e/viewer-theme.spec.ts tests/e2e/viewer-information-zoom.spec.ts tests/e2e/viewer-native-ui.spec.ts
```

Expected commit — `feat(viewer): group and collapse workspace tools`.

## Progress

C0 planned against `1f177d06`. A3 work began in isolation on the A1
checkpoint `0e9e0fd4`. Browser inspection found an idle Edit launcher
persisted after collapse. Checking actual active and recovery states removed
it. At 200% browser zoom the initial Display panel had only 36.5 CSS pixels
available below the toolbar. Anchoring it in the browser viewport gave it
190 pixels at 720 × 430 while keeping the scene name through collapse and
restore. A separate 100% check exercised the same behavior at 1440 × 861.
Integrated A2 and release checks remain separate.

On the isolated A1 plus A3 working tree, TypeScript, ESLint on changed
frontend sources, 63 focused unit tests in seven files and all four new
browser cases passed. The latter exercised desktop and touch input, both
themes, 320 px width, a short 720 × 430 layout, keyboard focus and reload.
They checked warnings, unchanged project revision and camera, cancellation
of active movement and clearing a selection through a reclaimed canvas
pixel. Responsive transitions wait for actual control hit tests. Existing
modeling group geometry passed in both profiles and compact picking passed
on mobile during development. These checks precede integration with the
new import defaults.

The first integrated web suite passed 3,928 tests. The browser slice
passed 77 cases with 15 existing profile exclusions. Interim review and
follow-up tests identified focus, recovery and overlap issues. Keep the
minimization recovery launcher during an uncertain coordinate publication.
Closing a tool returns owned focus to Restore or the originating companion
control. Both compact panels leave the edge button reachable at 320 px.

Position the desktop palette beside Modeling when space permits, otherwise
below it. This keeps swatches accessible on a 1366 × 768 display. Orbit
checks verify a clear path beside the palette before dragging the same
distance. On zoomed displays retain enough room for a full touch target
below the sticky edit heading. The first correction run passed 36 with
two profile exclusions. Desktop color visibility and mobile editor zoom
failed, then passed after layout corrections. The extended companion test
reproduced pointer obstruction on both profiles and now passes with real
pointer and touch checks, including Escape, focus and both directions.

All four serial input checks passed after the corrections. Six alternating
pointer and keyboard cycles per input retained camera, selection, geometry,
renderer and work counters. No structure, molecular, metadata, presentation
or project requests were observed during the 24 cycles. A trusted click on
1STP picked a real residue beneath the former toolbar area. Median collapse
and restore observations including automation and two animation frames
ranged from 104 to 237 ms per transition across the four structures.

After all corrective changes, all 3,933 web tests in 203 files passed.
ESLint, TypeScript and the production build passed. The existing bundler
chunk-size warning remains. Full release and specialist checks follow.

The second release run on `b063051b` passed 15 steps. The desktop
presentation check sampled a mismatch after Redo. The API atom count
alone cannot show which scene is rendered. Before taking the source
raster, also require the expected rendered atom counts after placement,
Undo and Redo. Keep the same 95% threshold, pixel comparisons and timeout.
The workflow passed three consecutive desktop runs. The existing mobile
exclusion remained in force.

Candidate `2f589b76` passed 15 release steps and 376 desktop cases.
During the notice overlap check a responsive remount detached the toggle
between the visibility check and the measurement. Wait for the new native
viewer mount and both loaded entries on each resize. Four repetitions
per profile passed with the original geometric bounds and click checks.

## Delivered in v0.46.0

[Verified closeout for #211](https://github.com/ManuelSe/Neistra/issues/211#issuecomment-7818223103) ·
[Unit A release evidence](issue-202-workspace-ligands.md#unit-a-release-evidence)
