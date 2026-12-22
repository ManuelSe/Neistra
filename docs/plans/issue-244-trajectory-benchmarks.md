# Issue 244 — Benchmark trajectory rendering, decoding and random access

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #244](https://github.com/ManuelSe/Neistra/issues/244) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — None.

## Essential acceptance

- Isolate predecoded rendering first, then measure XTC/DCD indexing, decode, transfer and integrated playback. Compare indexed reader candidates including deployment size, license and standalone packaging.
- Record hardware, browser, versions, datasets, visible atoms, styles, p50/p95 frame times, delivered FPS, dropped frames, memory and cold/warm seek latency. Measure while rotating and zooming.
- Proposed targets on an agreed workstation are 60 FPS at 5–10k atoms, 30 FPS for 50–100k with cartoon and ligand, 24 FPS for 100k fully visible with simple styles. Probe 500k+ for graceful degradation.
- Test cached seek under 50 ms, local indexed uncached seek under 250 ms and pause under 100 ms. These are hypotheses. Document misses, bottlenecks and scope decisions before committing to release thresholds.

## C1 — perf(trajectory): measure rendering and indexed access

Measure nonrigid frames before I/O. Compare the existing model commit with a targeted prototype. Count distinct presentations during camera motion, check picks and coordinate identity, report throttling, queue depth and memory. Compare low-level MDTraj and MDAnalysis in separate environments including transitive footprint and packaged install. Split application misses from physical cold reads. Record decisions and misses in PERFORMANCE before production choices.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/scientific/test_trajectory_benchmark.py
corepack pnpm exec playwright test -c tests/qualification/trajectory/playwright.config.ts --workers=1
```

## Evidence

Planned at abab4035. No implementation or qualification claimed.
