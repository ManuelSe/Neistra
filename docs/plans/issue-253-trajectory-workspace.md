# Issue 253 — Keep styles, selections and measurements usable throughout playback

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #253](https://github.com/ManuelSe/Neistra/issues/253) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #250, #251.

## Essential acceptance

- Test cartoon protein, stick ligand, colored ball-and-stick pocket, hidden lipids, line waters, ion spheres and transparent static reference together. Change styles while running and verify unrelated entries stay unchanged.
- Support quick visibility toggles for protein, ligand, nucleic acids, water, ions and lipids where identifiable. Permit the entire solvated system. Measure the performance benefit of hiding solvent.
- Keep picking, sequence selection, clipping and camera usable. Update distance, angle and dihedral readouts with explicit coordinate basis. Never present stale surfaces or contacts as current. Expose pause/on-demand refresh for costly geometry.

## C10 — feat(workspace): inspect moving structures

Verify mixed styles and atom IDs against actual presented frames before and after reloading. Compare measurements to independently computed values and ensure invalidated geometry disappears. Document refresh actions and visibility cost.

Planned focused commands from the repository root

```bash
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

C10 follows 933b3d22. See D-310 and [measured solvent visibility](../PERFORMANCE.md#trajectory-solvent-visibility-253). All six Chromium cases passed on desktop and mobile including mixed native layers, displayed pocket seeds, stale geometry retirement, Show all and stepping after style refresh. The player disables input while reopening. Backend verification covered 136 regression tests, nonfinite contact rejection and 39 group and transform checks. Web type checking, scoped lint and 379 tests passed. Selection writes coalesce and reject inconsistent server acknowledgements.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #253 closeout](https://github.com/ManuelSe/Neistra/issues/253#issuecomment-8010813753) was verified.
