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

Run `corepack pnpm exec playwright test v.spec.ts i.spec.ts e.spec.ts w.spec.ts e.spec.ts r.spec.ts -.spec.ts w.spec.ts a.spec.ts r.spec.ts n.spec.ts i.spec.ts n.spec.ts g.spec.ts -.spec.ts d.spec.ts e.spec.ts t.spec.ts a.spec.ts i.spec.ts l.spec.ts s.spec.ts -.spec.ts z.spec.ts o.spec.ts o.spec.ts m.spec.ts  .spec.ts l.spec.ts i.spec.ts g.spec.ts a.spec.ts n.spec.ts d.spec.ts -.spec.ts i.spec.ts n.spec.ts f.spec.ts o.spec.ts r.spec.ts m.spec.ts a.spec.ts t.spec.ts i.spec.ts o.spec.ts n.spec.ts -.spec.ts z.spec.ts o.spec.ts o.spec.ts m.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `test(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

C0 scope recorded. Verification pending.
