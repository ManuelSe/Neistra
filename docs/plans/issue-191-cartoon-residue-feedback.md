# Issue 191 — Cartoon-only residue feedback and viewer information

## Status and scope

Released in [v0.45.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.45.0) with [PR #200](https://github.com/ManuelSe/Neistra/pull/200)
from qualified merge `01d7384c`. The owner requested
[#191](https://github.com/ManuelSe/Neistra/issues/191) with #141, #52 and #197
and delegated grouping. Deliver with [#141](issue-141-local-viewer-appearance.md)
on `feat/issue-141-local-viewer-appearance`, C0 base `c7ee8755` and provisional
release `v0.45.0` after verified `v0.44.0`. The joint plan governs full release
and cleanup; verify #191 and its issue reply separately.

| Outcome | Classification | Treatment |
| --- | --- | --- |
| Hover outline | Essential | In Residue mode, outline the real atom positions of one hovered cartoon-only protein residue. Clear on next hit, empty canvas, pointer leave, pick-mode transition or retired source; leave canonical selection intact. |
| Persistent selection outline | Essential | Outline every completely selected cartoon-only residue independently of source and pick mode. Sequence ranges, direct residue picks, deselection and remount all derive from current canonical membership. |
| Information strip | Essential | Native ribbon hits show name, author number including insertion code, and chain in both Atom and Residue modes. Direct atom hits retain atom feedback. Preserve selection and measurement readouts and their separate authority. |
| Passive and current | Essential | Use actual representation provenance and current loaded membership. Follow effective entry, component, isolation and channel visibility. Keep outlines non-pickable and unpersisted. Preserve measurement, rendering, camera and surface protections. |
| Saved overlays, new representations, chemistry, multi-residue hover | Outside scope | Transient display derives from existing canonical state. No backend, migration or durable-setting change for this checkpoint. |

## Checkpoints and tests

Persist with the joint C0. In C3 extend the existing native hover identity to
distinguish a verified cartoon locus and direct atom. Use actual committed
positions with current source/artifact/scene guards and keep overlay buffers
bounded and generation-safe. Camera, molecule, measurement and picking ownership
stay independent. Preserve remount, preview, context loss and disposal rules.

Use actual ribbon hits in 1STP or 1FAP and exact A:Leu131A and A:Met131B in
1FJS. Include 2REG repeated author numbering across chains. Move between
residues, empty space and off-canvas. In both modes verify precise residue text,
genuine atom text and a retained measurement readout. Verify selections from 3D,
Sequence single/range, Atom-mode sequence, incremental deselection, touch and
hidden-state clearing. Inspect actual outlines, hit ownership, both themes and
narrow layouts. Verify no additional hover-originated molecular reads or writes.

Run frontend lint, types, focused viewer/selection/information Vitest and isolated
`viewer-hover.spec.ts`, `viewer-information.spec.ts`, `sequence-viewer.spec.ts`
and `surface-passive-picking.spec.ts`, including dedicated new native scenarios.
Commit `feat(viewer): outline cartoon-only residues during inspection`.

## Progress and evidence

| Stage | Observation | Next action |
| --- | --- | --- |
| Intake at `c7ee8755` | The pinned cartoon renderer resolves whole residue loci. Current strip handling requires a unique atom, and no passive atom-position outline exists for cartoon-only residues. The public 1FJS fixture has both designated insertion codes. | Qualify native residue identity and visibility against the new channel projection. |
| C3 native feedback | 1FJS desktop verified actual ribbon hits for A:LEU131A and A:MET131B, the direct CD1 atom in both picking modes, the retained distance readout, passive native geometry, and outlines after responsive remount. Mobile verified touch picking and Sequence outline selection. Both 2REG cases verified A:GLU29 and B:GLU29 as independent targets and retired outlines when polymer was hidden. The existing 10,000-residue Sequence check installed all 30,000 selected atom outlines in both browser profiles. Scoped frontend typecheck, lint and 34 tests passed. | Integrate the verified chemistry release and run the complete viewer gate. |
| Retired hover replay | A real Shift event replayed the native direct CD1 hit after a persisted atom-detail visibility change replaced its representation with the pointer still over the atom. The viewer withheld stale inspection and highlighting. The amended 1FJS case and the other seven focused desktop and mobile cases passed. | Recheck the same interaction in the integrated release gate. |
| Coordinate availability | The outline eligibility check uses the same source facts and warnings as coordinate inspection. Both focused cases withheld finite placeholders from a source marked as lacking coordinates. The same finite points qualified with coordinates available. Residue and selection identity retain their existing paths. | Recheck the complete integrated workflows and preserve the coordinate boundary. |
| Published v0.45.0 | The exact candidate and merge passed the complete desktop and mobile browser suites, including the 1FJS insertion-code and 2REG repeated-numbering controls. The shared qualification evidence was verified on the published release. | [Issue reply](https://github.com/ManuelSe/Neistra/issues/191#issuecomment-7694744105) verified. |
