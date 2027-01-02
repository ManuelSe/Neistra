# Issue 360 — Consistent workspace windows

Authorized within agreed scope; not individually reviewed

The owner's plan and deliver request covers [ManuelSe/Neistra #360](https://github.com/ManuelSe/Neistra/issues/360)
through release, replies and cleanup. Reversible implementation choices are delegated.
Use the isolated issue-360-windows worktree on `feat/issue-360-windows` from
`master` at `d0efa772fd8d8252993ed53b6300d6ae892d3685`. This file is
`docs/plans/issue-360-windows.md`. On 2027-01-01 all thirteen issues were open
without comments. The twelve native leaves below are required. Their dependency
edges match the issues. No external prerequisites or cycles were found.

## Scope and delivery ledger

| Issue | Checkpoint and child contract | Requires | Stage |
| --- | --- | --- | --- |
| [#362](https://github.com/ManuelSe/Neistra/issues/362) | [Trace every launcher and variant before presentation changes](issue-362-window-inventory.md) | None | Baseline recorded |
| [#363](https://github.com/ManuelSe/Neistra/issues/363) | [Compare real content and long titles with active, inactive, hover, disabled and focus examples](issue-363-window-design.md) | 362 | Rendered pilot |
| [#364](https://github.com/ManuelSe/Neistra/issues/364) | [Pilot the shared frame in Selection and a cancel prompt with nested focus and remount checks](issue-364-window-frame.md) | 363 | Pilot implemented |
| [#365](https://github.com/ManuelSe/Neistra/issues/365) | [Exercise all resize edges, corners and title targets, lost capture and exact restore](issue-365-window-geometry.md) | 364 | Geometry verified |
| [#366](https://github.com/ManuelSe/Neistra/issues/366) | [Exercise separate activation and picking, nested cancellation and keyboard return](issue-366-window-focus.md) | 364 | Stack and job guards |
| [#367](https://github.com/ManuelSe/Neistra/issues/367) | [Match every tool route to its prior behavior including inspection, results and alternate launchers](issue-367-window-science.md) | 365, 366 | Hosts migrated |
| [#368](https://github.com/ManuelSe/Neistra/issues/368) | [Retain long lists, selected files, validation and footer access during resize](issue-368-window-management.md) | 365, 366 | Management scroll and focus |
| [#369](https://github.com/ManuelSe/Neistra/issues/369) | [Retain explicit choices, compact drawers and resizable dock regions](issue-369-window-dialogs.md) | 365, 366 | Docks and specialized dialogs |
| [#370](https://github.com/ManuelSe/Neistra/issues/370) | [Compare live focus and visibility across rotation, 320px, touch and browser zoom](issue-370-window-responsive.md) | 365, 366 | Rotation and zoom |
| [#371](https://github.com/ManuelSe/Neistra/issues/371) | [Test v1, malformed and unavailable storage, offscreen recovery and safe View actions](issue-371-window-layout.md) | 365, 366 | Layout verified |
| [#372](https://github.com/ManuelSe/Neistra/issues/372) | [Audit producer intent and verify timers, replacement and warning access with a modal open](issue-372-window-notices.md) | 362 | Notice behavior verified |
| [#373](https://github.com/ManuelSe/Neistra/issues/373) | [Reconcile source and rendered coverage, test guard failures and document authoring](issue-373-window-qualification.md) | 367, 368, 369, 370, 371, 372 | Guard and gallery verified |

Use one integrated PR and release because the adoption guard and layout commands
depend on every migrated route. Test and commit the increments separately in table
order. Track base, checkpoint evidence and remaining work here. PR, merge, reviews,
release, replies and cleanup are pending for every row. New material scope needs
a decision. #291 and #56 are baselines. Exclude downstream #361, new docking,
detachment, named layouts, inbox, authentication and catalog redesign.

## Behavior and compatibility

Inventory launchers and rendered variants first. Show the title, optional icon,
task actions and category controls. Use one typed frame for content, actions and
footer. Large tools and configuration windows move, resize, collapse and maximize.
Information may omit impractical maximize with documented reason. Small prompts
move and keep explicit choices. Preserve existing modality separately from size.
Docked regions share header styling and appropriate controls. Menus, tooltips,
dropdowns and notices retain their own interactions. Keep directional controls
in the window menu. Retain accessible alternatives and visible warnings.

Follow D-013, D-089, D-260 and D-290-PANELS. Keep stable browser-profile keys,
read validated v1 bounds, and keep transient fit, maximize and stacking separate
from saved normal bounds and explicit collapse. Keep bodies mounted and folded
content out of focus. Reset only personal layout. Owners retain drafts, job,
picking, close and cancellation semantics. No changes to molecular methods,
uploaded sources, API, history, archive schemas through 8 or database head 0021.
Roll back code with compatible preferences and retain a matched backup of the
store and artifacts. Never test downgrade on live data.

With ethanol enter C in Selection and start a named distance. Switch tools with
one atom picked. Move, fold, maximize, restore and reset without changing either
draft, pick identity, camera or history. Open job cancellation with Keep running
focused. Trap Tab. Escape cancels movement first and dismisses the prompt next,
returns focus and sends no cancellation. Confirm separately exactly once. Check
nested file selection and preserve edits during compact transitions. Complete
the measurement once and verify reopen and undo. Test both themes, keyboard,
touch, 320 CSS pixels and actual 200% zoom with warnings and a routine notice.
Check mounted listeners, frame work and storage writes during drag.

## Verification and publication

C0 checks links, graph and staged diff, then pushes and verifies the planning
commit. Each child supplies focused browser commands. Use isolated API, worker,
web ports and disposable stores per [development](../DEVELOPMENT.md).
At implementation milestones run `corepack pnpm --dir apps/web` with lint,
typecheck, test and build plus affected browser suites. Retain before and after
screenshots, keyboard and touch observations and exclusions. Review the full
diff and obtain all seven independent same-candidate assessments under the
repository correction cycle before pushing implementation.

Latest annotated v0.59.0 resolves to cfa63e8acec5346a992627650f9d6147ceb20b26.
Recheck before the provisional additive minor v0.60.0. Update pyproject.toml,
uv.lock, apps/web/package.json and apps/api/src/neistra_api/{main,archive_service}.py.
On clean final candidate and exact merged master run the complete
[development gate](../DEVELOPMENT.md), [portable performance workflows](../PERFORMANCE.md),
native dependencies, desktop and mobile runs including cold phases, migration
upgrade/downgrade/reapply and actual predecessor reader qualification in both
directions with both archive suffixes. Refresh Host inventory per D-290-HOST.
Follow [verification](../VERIFICATION.md) and [standalone publication](../STANDALONE_RELEASE.md).

Open `feat(workspace): standardize windows, panels and notifications` against
master with references only. Describe changes, exceptions, limits, compatibility,
evidence and follow-ups. Request available review and resolve findings. Require
all live protections, checks and approvals before a history-preserving merge commit.
Tag only the verified merge with an annotated version tag. Publish application,
qualification ZIP, checksum and package manifest. Verify downloads, hashes,
contents, HTTPS install, offline restart and upgrade. Record receipts, post
verified scope and evidence replies and close children before the parent.
Remove only owned branches and worktrees after retention and reachability checks.

## Progress

The branch contains C0 at af230c2e and the baseline at 7203a6a2. Shared
frames and the design pilot landed in 84702df8. Geometry and activation
followed in 71198c9d and 60fbb303. Scientific, management and dock hosts
landed in 4044b9ec, 6d8a811d and b6caef98. Rotation, personal layout and
notice checks followed in 9762158b, bc15554a and a7f25bb8.
[Qualification](issue-373-window-qualification.md) records integrated evidence.
Release qualification, seven specialist assessments and publication remain open.
