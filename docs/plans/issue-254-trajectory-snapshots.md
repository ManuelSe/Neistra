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

C11 follows 72606c42. See D-311 and the format matrix. Ruff, mypy, 152 backend cases, 382 web cases, scoped lint, web type checking and eight Chromium cases passed. Joined XTC tested reverse stepping, replacement of just the second source, stale identity and archive restore. PRMTOP and DCD verified exact recorded extraction during a fitted five-sample average, XYZ export, edit, undo and source removal. Explicit order confirmation is necessary because coordinates alone cannot identify particles. One decoder is active, so switching parts can stall a draw.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #254 closeout](https://github.com/ManuelSe/Neistra/issues/254#issuecomment-8010815832) was verified.
