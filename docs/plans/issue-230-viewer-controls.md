# Issue 230 — Picking shortcuts and interactive clipping

## Status and identity

Authorized within agreed scope; not individually reviewed.
The owner explicitly approved all additions in [#230](https://github.com/ManuelSe/Neistra/issues/230)
and requested planning and delivery through release, verified closeout and cleanup.
Use feat/issue-230-viewer-controls from master ee2347577c1462a8f438d21f1bdae894aea26916.
This contract lives at docs/plans/issue-230-viewer-controls.md.
At intake the issue was open without comments. No material question remains.

## Outcome and requirement disposition

Start with a visible protein and selected ligand. Inspect the pocket without
reframing or clearing the selection. Keep warnings visible and make recovery
available even when the slice contains no atoms.

| Requirement | Priority | Acceptance |
| --- | --- | --- |
| A/R/C/S | Essential | Focus by keyboard or canvas interaction. Switch atom/residue/chain/structure through toolbar semantics including measurement cancellation. Reflect the change immediately in wide and compact controls. Only the next pick changes selection. |
| Input ownership | Essential | Protect typing, dialogs, composition, modified keys and movement. Resolve native navigation conflicts. Preserve plain rotation, pan, zoom and touch. Cancel browser Ctrl-wheel only on the molecular viewport. End drags on release, interruption or teardown without pan. |
| Clipping | Essential | Ctrl-wheel up narrows around the midpoint, down widens. Ctrl-right drag up moves away, down toward the viewer at fixed thickness. Keep finite positive bounds in both projections. Render and pick through the same slice. |
| Recovery and feedback | Essential | Compact keyboard-accessible Reset clipping next to Fit restores full depth at current pose. Fit clears clipping and reframes. Brief passive feedback gives way to a clipped indicator. Preserve narrow layouts, collapsed tools and themes. |
| Visual state | Essential | Preserve selection, pose, zoom, coordinates, history and visibility. Keep adjustment local to the viewer without project writes, per-event molecular scans or geometry rebuilds. |
| Regression evidence | Supporting | Exercise rendered visibility, exposed picks, input isolation, reset, and numerical invariants independently. |

All issue requirements accepted. No deferred or rejected items or follow-ups.
D-154 and D-299 govern ownership. No new scientific methods, API, jobs, storage,
scene fields, archive formats or migrations. Reversible sensitivity and layout
choices are delegated. Revert viewer, patch and lockfile together if necessary.

## Checkpoints and evidence contract

- C0 records plan, decision and progress only. Check staged scope and
  `git diff --cached --check`, commit docs(plan) and verify the pushed SHA.
- C1 delivers one integrated viewer milestone, including toolbar, focused keys,
  gesture handling, camera adapter, pinned patch, documentation and tests.
  Commit `feat(viewer): add picking shortcuts and depth clipping`.
  Run `corepack pnpm install --frozen-lockfile`, web lint, typecheck,
  build, `corepack pnpm --dir apps/web exec vitest run viewer-clipping viewer-session-camera viewer-toolbar viewer-tools-toggle movement-navigation`
  and `corepack pnpm exec playwright test tests/e2e/viewer-clipping.spec.ts tests/e2e/viewer-controls.spec.ts --workers=1`
  with isolated ports and data.
- C2 prepares `chore(release): prepare v0.50.0`. Recheck history and collisions.
  New compatible controls after v0.49.0 (17fad9cc) warrant a minor increment.
  Update pyproject.toml, uv.lock, apps/web/package.json and
  apps/api/src/neistra_api/{main,archive_service}.py plus release notes.

## Verification, publication and recovery

Run the complete current DEVELOPMENT and VERIFICATION release policy on clean
final candidate and exact merged commit. Include frozen installs, migration
roundtrip, static checks, Python, supervisor, web, production build, full desktop
and mobile inventories, cold portable performance under D-148, scientific
checks and actual v0.49.0 bilateral archive readers for both suffixes.
Keep exclusions and limits intact. No strict reference timing claim.
Review the full diff and require all seven specialist agent verdicts on one
candidate before pushing implementation. Reassess corrections.
Open “feat(viewer): add picking shortcuts and interactive depth clipping”
against master. Reference #230 and close after publication. Require clear
checks, reviews and conversations before a history-preserving merge.
Verify merge ancestry and exact qualification before annotated v0.50.0.
Publish highlights, gestures, compatibility, limitations, scope and evidence.
Verify tag, notes, manifest, ZIP, hashes and public downloads. Verify final
issue reply and closure, integrate documentation receipts through a separate
PR and remove only owned temporary worktrees and branch after evidence retention.

## Progress

C0 established the isolated checkout and contract. Implementation and
qualification pending.

C0 pushed and verified at a12d8cb3. C1 passed frozen install, lint,
typecheck, build (large bundle advisory), 67 tests including shortcut and
measurement lease coverage, and both Chromium profiles for viewer-clipping,
viewer-controls and viewer-tools-collapse (11 passes, five existing exclusions).
The depth fixture verifies the center pixel and picked atom change from
oxygen to nitrogen, constant pose and selection during adjustment, fixed
thickness during translation and reset recovery. Chromium emulation uses
device pixels for injected wheel input. Normalize test deltas by device
scale while keeping identical assertions. Next prepare final qualification.

C2 updates the five version sources and release notes for 0.50.0.

Review of a8c95e6f reproduced a collapsed slice after an extreme camera
restore. Stop that qualification and retain automatic bounds whenever the
scaled interval cannot be represented. The regression now checks both
projection modes, view translation and inverse matrix. Focused validation
passed 69 tests, scoped lint, typecheck and both rendered clipping cases.

Qualification of 77de630c stopped on a development server reconnect.
The affected measurement workflow passed four isolated repetitions across
both themes. A clean run then exposed a separate toolbar wrap over an atom
at actual 200% zoom. Use compact labels through 740px to preserve canvas
access and button sizes. Both profiles passed all 12 cases in
measurement-accessibility, viewer-clipping and viewer-tools-collapse,
including the unchanged actual zoom check. Repeat full qualification.

## Release verification

[PR #231](https://github.com/ManuelSe/Neistra/pull/231) merged the reviewed
candidate `a347b3a13ab6cfd2d3a51d665b1604ec86b757af` into
`eb3826e4e4d11b05300de83ea3178d9a0d96d083` with an identical tree.
An earlier run hit three worker deadlines. All six related cases passed
in isolation. Both final clean runs passed all 43 steps without changing
limits. Each passed 6,072 Python tests with 481 warnings, 3,989 frontend
tests, 14 supervisor tests and 417 desktop plus 358 mobile browser cases.
The same 75 exclusions remained. Both cold campaigns and both reader
directions with v0.49.0 passed, including both archive suffixes. No
migration required. Strict reference-host timing remains unqualified.

Local self-review and all seven specialist agent assessments passed on
the final candidate. Scientific theory, scientific implementation and
architecture verified the restored projection correction. UI and UX
confirmed the responsive toolbar and keyboard recovery. Performance
confirmed constant-size gesture processing. Reference review confirmed
separate depth and thickness controls. No unresolved findings.

The annotated [v0.50.0 release](https://github.com/ManuelSe/Neistra/releases/tag/v0.50.0)
points to the qualified merge. Anonymous downloads matched all three
assets. All 227 ZIP members verified against the manifest. ZIP SHA-256
`dbd46fa47909787ccc4dc6d497cda6675275636a250f6468cd08ab5136f82baa`.
[Issue #230 closed](https://github.com/ManuelSe/Neistra/issues/230#issuecomment-7901814557)
after publication with all requested controls delivered.
