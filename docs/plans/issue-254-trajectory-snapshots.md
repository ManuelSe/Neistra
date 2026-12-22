# Issue 254 — Extract editable snapshots and load consecutive trajectory segments

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #254](https://github.com/ManuelSe/Neistra/issues/254) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #250, #251, #252.

## Essential acceptance

- Extract the exact recorded frame by default. State frame, time, source segment and applied transformations explicitly, particularly when smoothing is visible. Verify editing the copy cannot affect its source.
- Allow ordered same-simulation segments as one timeline. Validate topology, order, units and timestamps. Flag overlaps, restarts and gaps and require an explicit resolution for ambiguity.
- Verify seeking, stepping, provenance and relinking across segment boundaries. Do not blend discontinuous segments. Preserve independent trajectory imports.

## C11 — feat(trajectory): join segments and extract recorded structures

Test seam provenance, duplicate timestamps, reordered topology, relink, independent editing and undo. Confirm exported coordinates against an independent decoded frame while averaging is active. Document conflict choices and snapshot basis.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/integration/test_trajectory_segments.py
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

Planned at abab4035. No implementation or qualification claimed.
