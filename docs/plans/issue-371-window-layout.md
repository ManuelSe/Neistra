# Issue 371 — Persist and recover personal window layouts with boundary snapping

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #371](https://github.com/ManuelSe/Neistra/issues/371) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Test v1, malformed and unavailable storage, offscreen recovery and safe View actions

- Remember normal bounds and collapsed state per window and personal workspace. Retain compatible existing preferences. Never persist placement into shared scientific content.
- Snap to workspace boundaries while keeping controls visible. Restore sensibly after monitor, viewport or zoom changes. Support centering and individual resets.
- Offer View actions for showing, arranging, collapsing, safely closing tool windows and resetting layout. Protect unsaved work. Defer named layouts, new docking and detachment.

## Evidence required

Run `corepack pnpm exec playwright test workspace-panels.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

Layout behavior verified in focused tests. See D-360-LAYOUT.

### Personal layout

The View windows menu lists open windows. Show expands and focuses a window,
Arrange tiles the available area below the viewer controls, and Collapse
keeps existing drafts mounted. Only read-only information windows may close
as a group. Measurement target order, editable tools, jobs and modal prompts
retain their own close actions. Reset clears the two personal window key
prefixes, including closed windows. Existing splitters retain their own
settings. Normal bounds survive temporary fitting, rotation and maximize.
A transient picking strip never persists as a user fold.

The desktop and touch View regression verified both drafts, order, reopening,
and reset with unrelated preferences and project data unchanged. Unit checks
also cover corrupt fold values, v1 bounds and denied storage.

The ethanol regression also retained the ordered first target and camera
without a renderer remount, saved atoms 1 and 2 once, reopened the 1.51 Å
distance and removed it with Undo on both Chromium profiles.
