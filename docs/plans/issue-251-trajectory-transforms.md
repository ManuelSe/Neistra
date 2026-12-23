# Issue 251 — Align, center and handle periodic boundaries with contextual help

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #251](https://github.com/ManuelSe/Neistra/issues/251) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #249.

## Essential acceptance

- Support making molecules whole, molecular wrapping, solvent reimaging, continuous unwrapping and optional box display where supported. Explain missing connectivity, ambiguous jumps or invalid boxes. Never guess silently.
- Center on system, protein, ligand, molecule or selected atoms. Fit backbone, Cα, protein heavy atoms or a custom selection including a user-defined pocket to first, captured current or specified frame. Evaluate external compatible references later.
- Define the transformation order, center convention and reference identity. Preserve intended centering after fitting. Warn on insufficient or degenerate fits.
- Test orthogonal and triclinic boxes, split molecules and known rigid transforms. Verify sequential, reverse and random access agree, including history-dependent unwrapping. Preserve source coordinates.

## C8 — feat(trajectory): apply reversible display transforms

Compare nearest Cartesian images to exhaustive lattice enumeration, reject singular cells, ties and inconsistent cycles. Test proper float64 rotation on known rigid motions within 1e-6 Å, reject fewer than three noncollinear correspondences. Warn on undersampling. Document transform order and unsupported bases. External reference fitting is deferred.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/scientific/test_trajectory_transforms.py
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

C8 follows 57765930. See D-308 and [display operations](../FORMAT_MATRIX.md#display-transforms).
The 115 backend, scientific and namespace cases passed. An additional
four restart and segment-boundary tests address a scientific review
finding about continuous replay. Tests cover exhaustive skew-cell images,
split molecules, invalid cells, proper rotations, fixed references,
centering, cache invalidation and preservation of raw coordinates.
The 44 web tests plus the pocket selection test passed. Both desktop
and mobile native and project workflows passed, including cell display
and restoration. Ruff, mypy, focused ESLint and web type checking passed.
External compatible references remain deferred.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #251 closeout](https://github.com/ManuelSe/Neistra/issues/251#issuecomment-8010809809) was verified.
