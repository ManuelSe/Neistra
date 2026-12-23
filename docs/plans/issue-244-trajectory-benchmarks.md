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

C1 measured both paths on the agreed Linux workstation. See
[results and limits](../PERFORMANCE.md#trajectory-feasibility-244) and
[raw measurements](../assets/trajectory/feasibility.json). Eight initial
accelerated cases, twelve integrated cases, both reader environments and
eight Python checks passed. Ruff, mypy, web typecheck and focused ESLint
passed. FPS hypotheses missed. Use D-302 in C2 and C5. The stop proxy does
not establish interactive pause latency. No application release yet.

### Reproduce the probes

Use an empty scratch directory in DATA on local storage and the repository
environment for generation. Run rendering before I/O. Keep the default
software-rendered e2e profile separate.

```bash
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
config=tests/qualification/trajectory/playwright.config.ts
corepack pnpm exec playwright test -c "$config" --workers=1
TRAJECTORY_FRAMES=60 TRAJECTORY_COPIES=6,60,100 corepack pnpm exec playwright test -c "$config" --workers=1
.venv/bin/python -m tests.support.trajectory_benchmark generate "$DATA/case"
.venv/bin/python -m tests.support.trajectory_depth "$DATA/deep.dcd" generate
for copies in 6 60 100; do
  for ext in xtc dcd; do
    .venv/bin/python -m tests.support.trajectory_transfer "$DATA/$copies.$ext" --copies "$copies" --generate 48
  done
done
for package in mdtraj==1.11.2 MDAnalysis==2.11.0; do
  name=${package%%=*}
  envdir="$DATA/$name"
  mkdir "$envdir"
  cp pyproject.toml uv.lock "$envdir/"
  .venv/bin/uv add --directory "$envdir" "$package"
  .venv/bin/uv sync --directory "$envdir" --offline --locked --check
  python="$envdir/.venv/bin/python"
  "$python" -m tests.support.trajectory_depth "$DATA/deep.dcd" "$name"
  for ext in xtc dcd; do
    "$python" -m tests.support.trajectory_benchmark probe "$name" "$DATA/case/frames.$ext" --output "$DATA/$name-$ext.json"
    "$python" -m tests.support.trajectory_benchmark probe "$name" "$DATA/case/frames.$ext" --cold --samples 32 --output "$DATA/cold-$name-$ext.json"
    for copies in 6 60 100; do
      node tests/qualification/trajectory-transfer/probe.mjs "$python" "$name" "$DATA/$copies.$ext"
    done
  done
done
```

For integrated playback run the following pair in separate terminals
with the same DATA. Repeat for each reader, size and extension. Stop the
probe after each test. The first command owns the loopback port.

```bash
"$DATA/MDAnalysis/.venv/bin/python" -m tests.support.trajectory_transfer "$DATA/6.xtc" --serve MDAnalysis --port 52443
TRAJECTORY_URL='http://127.0.0.1:52443/{atoms}/{frame}' TRAJECTORY_PATH=targeted TRAJECTORY_FRAMES=24 TRAJECTORY_COPIES=6 corepack pnpm exec playwright test -c tests/qualification/trajectory/playwright.config.ts --workers=1
```

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #244 closeout](https://github.com/ManuelSe/Neistra/issues/244#issuecomment-8010795459) was verified.
