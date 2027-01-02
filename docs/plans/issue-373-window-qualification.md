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

Run `corepack pnpm exec playwright test workspace-panels.spec.ts release-journey.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `test(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

The inventory pairs 63 before and after images across 62 rows. Collection
used extra screenshot calls in disposable browser runs. A trajectory capture
timed out and passed on repeat. Capture runs do not count toward release tests.

## Window checks

The shared frame is documented in [Development](../DEVELOPMENT.md#adding-workspace-windows).
The [source check](../../apps/web/src/test/window-adoption.test.ts) parses
production TSX. It exercises both allowed and forbidden samples, checks
dialog hosts and independent placement controls, and verifies the five docks.
The compact shell delegates its header to a dock component. Anchored menus,
tooltips, notices and inline status remain outside the window contract.

The [pilot](issue-363-window-design.md#rendered-pilot) and
[management review](issue-368-window-management.md) exercise compact touch,
desktop, both themes, keyboard recovery and file validation. See the
[inventory](issue-362-window-inventory.md#baseline-route-register) for launchers.

Rows 1–62 use the shared frame directly, through Modal or via the dock
heading. The Edit inspection strip suspends its heading while the viewer
owns placement. Its Apply and Cancel remain with Edit. The fallback
alignment recovery aside in [App](../../apps/web/src/App.tsx) uses a movable
prompt without Close while publication is uncertain. This fallback received
source inspection only. The new View windows dropdown is an anchored menu.

The interaction project-switch regression distinguishes the personal fold
from inspection targets, filters and cached data. The gesture regression
counts placement writes through a move, resize and Escape rollback.
PanelPlacement coalesces pointer previews behind one outstanding animation
frame. Its cleanup cancels the frame, disconnects both observers and removes
window, viewport, focus, pointer and keyboard listeners.

All 4,245 web tests passed after correcting the prior project-switch
expectation. The desktop release journey passed. Both profiles recorded
one placement write per completed gesture and none on Escape. With a
simulated local run, Keep running received initial focus, Tab stayed inside
the prompt and two Escapes reverted movement then returned focus without
cancellation. Explicit confirmation sent one POST on each profile.
Twelve ligand and entry accessibility checks passed, plus five actual
zoom cases with one desktop-only route skipped on mobile.

### Review corrections

The first integrated review found that a persisted fold could leave focus
on a hidden control. Property options now reopens focused on Expand and
contains Tab on both profiles in light and dark. The same check precedes
custom autofocus for Style selection, Run job and Playback settings.
At 320 px a folded Selection could hide Measurements before focus moved.
Both companion activation and View now raise it first. The compact tool
tests passed on desktop and touch, including Escape and focus return.

Switching from 1200 to 390 px while waiting for atom 2 exposed a race.
The replacement viewer acquired a pick lease before its first scene sync.
It now waits for that sync. The ethanol test reproduced the failure and
then passed in both profiles across both transitions, retaining target 1
and active target 2. The original source invalidation checks still apply.

The [View menu](../assets/windows/after/compact-view-menu.png) now distinguishes
disabled actions and the [adjustment controls](../assets/windows/after/compact-move-menu.png)
use compact touch targets. The toolbar fit at widths 320, 390, 401 and
431 px. At 320 × 320 a [swipe](../assets/windows/after/short-settings.png)
in the expanded controls scrolls to Reset. The test uses native touch input.
These later captures supersede the initial compact toolbar appearance.

### Scroll and keyboard regressions

The candidate browser campaign exposed a stale Shift+Tab starting control
in the compact drawer check. It now starts at the first visible Selection
command and still requires usable focus outside the tool. The minimization
handoff checks Move, Collapse, Maximize and Close in order. A separate
desktop recapture test exposed a moving bottom resize edge over More settings.
Minimization now scrolls its body inside the fixed frame. The recapture
test passed unchanged in 8.9 seconds. Focused checks passed 48 unit and
17 browser cases with three existing platform skips.

The broader workflow sweep passed 53 cases with five platform skips
and four failures. All four passed on focused repeat after corrections.
Movement retains 44 px controls and the toolbar drops its gaps through
600 px to keep the theme button visible at 521 px. The breakpoint test
also checks Projects has returned focus before moving to the separator.
On the phone the modeling toolbar covered the third atom. The acquisition
test now collapses the toolbar with its ordinary button and still uses
real canvas taps, target order, original files and revision checks.

The desktop protein-alignment copy check exposed the same scrolling
edge issue over Create aligned copies. Protein alignment now uses the
shared scrolling body, with its feedback and settings inside the frame.
The existing ten browser cases passed on both profiles in total, including
the copy and recovery paths. Fifteen focused unit checks passed.

The mobile surface preview recovery case exposed the scrolling edge
over Manage surfaces on a touch device at desktop width. Style selection
now scrolls inside its frame. The keyboard movement check dismisses the
save notice before measuring the same 16 px step outside its reserved area.
Both surface workflows passed on both profiles. The focused selection
and surface run passed 22 browser cases with two existing exclusions
and 430 unit tests.
