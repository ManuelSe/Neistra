# Issue 252 — Smooth playback with a centered temporal average that persists on pause

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #252](https://github.com/ManuelSe/Neistra/issues/252) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #250, #251.

## Essential acceptance

- Correct periodic crossings and apply selected alignment consistently before averaging. Guard unresolved jumps. Test a known crossing, stationary fitted structure and independently computed mean.
- Document edge handling, including playback bounds, segment gaps and file ends. Never average across a loop seam or discontinuity. Bound memory and cancel stale windows after seeks.
- Keep the same smoothed view when paused, show a visible indicator and provide immediate access to original coordinates. Label the coordinate basis for measurements and snapshots. Analysis defaults to recorded samples.

## C9 — feat(trajectory): average contiguous display samples

Check 9, 0, 1 Å in a 10 Å box gives 10 Å or its equivalent. Reduce radius symmetrically near boundaries. Verify paused bypass, odd-window validation, seek cancellation and maximum live bytes. Document basis in help.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/scientific/test_trajectory_averaging.py
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

C9 passed 132 backend tests plus the solvent image regression (14 averaging tests total), Ruff, mypy, web type checking, focused lint, 45 player and export tests and 186 readout and measurement tests. Four desktop and mobile browser cases passed including boundary reduction and returning to the recorded frame. See D-309. Snapshot extraction is covered in C11.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #252 closeout](https://github.com/ManuelSe/Neistra/issues/252#issuecomment-8010811762) was verified.
