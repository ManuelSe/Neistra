# Issue 370 — Verify responsive window behavior, accessibility and touch operation

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #370](https://github.com/ManuelSe/Neistra/issues/370) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Compare live focus and visibility across rotation, 320px, touch and browser zoom

- Test both themes, 320 CSS pixels, 200% zoom, keyboard-only navigation, touch, long titles and large content.
- Preserve readable bodies, reachable actions, clear focus, screen reader names, alternatives to dragging and appropriate target sizes.
- Verify breakpoint transitions, orientation changes and on-screen warnings never strand controls or discard edits. Add automated checks and visual evidence.

## Evidence required

Run `corepack pnpm exec playwright test viewer-warning-details-zoom.spec.ts ligand-information-zoom.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `test(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

The [frame regression](../../tests/e2e/window-frame.spec.ts) passed the 320 × 700 to 700 × 320 to 1100 × 800 transition on desktop and touch. It checks prompt focus, draft retention and exact bounds after opening animations settle. The [pilot](issue-363-window-design.md#rendered-pilot) documents both themes. The [management regression](issue-368-window-management.md) covers long file names and independently scrolling validation. Both device profiles passed compact editing, ligand alignment and surface controls, including zoom and touch. See also the notice checks under #372.
