# Issue 247 — Index and stream trajectory frames with bounded memory

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #247](https://github.com/ManuelSe/Neistra/issues/247) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #245, #246.

## Essential acceptance

- Build a reusable source-bound index with large offsets, progress, cancellation and corruption recovery. Distinguish initial indexing from warm reopen.
- Provide random and sequential binary frame access with bounded caches and directional prefetch. Support reverse, stride, smoothing neighbors and rapid seek cancellation. Discard late responses after changing entry or source.
- Verify positions past 4 GiB, first and last frames, truncated files, cache eviction and memory stability during extended playback. Keep the UI responsive during stalls and expose buffering and retry.

## C4 — feat(trajectory): index and stream bounded frame windows

Corrupt an index and truncate its source independently. Force generation changes during forward and reverse prefetch. Assert bounded bytes, eviction and no late publication. Document first-open and warm costs, cache location and retry.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/integration/test_trajectory_streaming.py
```

## Evidence

C4 follows 252cfc43. See D-304 and [frame access](../FORMAT_MATRIX.md#frame-access).
All 50 integration and namespace tests passed, including a sparse DCD
with a record beyond 4 GiB, corruption recovery, aborted and concurrent
scans, eviction, warm reopen, late binding change, decoder retry and
truncation. Both binary formats match known coordinates and time.
Four web tests passed including 2,000 frames, reverse seeks, abort,
source changes and retry. Ruff, mypy, focused ESLint and web type
checking passed. Actual player feedback and presentation follow in
C5–C7. Large non-sparse runs and process memory measurements remain C12.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #247 closeout](https://github.com/ManuelSe/Neistra/issues/247#issuecomment-8010801260) was verified.
