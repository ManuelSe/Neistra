# Issue 365 — Standardize title-bar dragging, resizing, collapse and maximize

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #365](https://github.com/ManuelSe/Neistra/issues/365) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #364.

## Exercise all resize edges, corners and title targets, lost capture and exact restore

- Support pointer and touch movement, edge and corner resizing, collapse in place, maximize within the workspace, double-click toggle and exact restore where supported.
- Keep buttons and content gestures independent. Provide accessible keyboard alternatives, cancel, center and reset actions in a compact window menu.
- Verify minimum sizes, small movable confirmations, restored bounds, interrupted drags and Escape priority without losing tool state or sending gestures into the viewer.

## Evidence required

Run `corepack pnpm exec playwright test workspace-panels.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

Geometry tests cover all eight resize directions and clamping. Four unit tests, web type checking and targeted lint passed. All 12 desktop and touch cases in window-frame.spec.ts and workspace-panels.spec.ts passed, including interrupted movement, prompt focus, menu rollback, wrapped controls and restoration. Remaining hosts migrate under #367–369.
