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

Planned at abab4035. No implementation or qualification claimed.
