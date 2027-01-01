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

Run `corepack pnpm exec playwright test w.spec.ts o.spec.ts r.spec.ts k.spec.ts s.spec.ts p.spec.ts a.spec.ts c.spec.ts e.spec.ts -.spec.ts p.spec.ts a.spec.ts n.spec.ts e.spec.ts l.spec.ts s.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
