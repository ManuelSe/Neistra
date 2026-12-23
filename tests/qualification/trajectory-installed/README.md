# Installed playback measurement

Use a disposable production installation and fresh project store with
`NEISTRA_TRAJECTORY_ROOT` pointing at the generated files. The probe creates
a project, changes the shared camera, and leaves that project in the store.
The Linux host must have the pinned Chromium build, desktop display and
accelerated Radeon 780M. Close competing GPU work. Keep Chromium foreground.
Set SUPERVISOR to the PID of the running installation supervisor.

```bash
node tests/qualification/trajectory-installed/run.mjs --smoke --supervisor "$SUPERVISOR" > small.json
node tests/qualification/trajectory-installed/run.mjs --large --seconds 90 --supervisor "$SUPERVISOR" > large.json
```

The URL defaults to http://127.0.0.1:18742. Set `--url` to change it.
Default small files are pair.pdb and frames.xtc with 48 samples.
The large run expects large.pdb and large.dcd with 832,000 samples.
Override names or counts via `--topology`, `--segment` and `--frames`.
The production UI links source files by relative path. Link timings
include hashing. Validation includes indexing, reader startup and preview.
Fresh project and browser state do not imply a cold OS page cache.

Manual seek and pause latencies run from the browser click to a settled
player readout. FPS uses intervals between distinct acknowledged frame
labels during every-frame loops at a requested 24 FPS. Sample order must
match in both directions. These observations include UI publication,
without claiming physical monitor scanout. A separate navigation check
reads persisted camera changes during playback. Four runs cover solvent
hidden, visible, reverse and centered three-frame averaging. Large-file
averaging includes a Cα fit. Inspect the wrap counts before interpreting
loop or memory results. Use longer durations for slower modes.

Memory samples in bytes include Chromium process RSS, page JS heap and
optionally launcher process-tree RSS. RSS sums can double count shared
pages and exclude graphics memory. JS heap sampling does not force GC.
Compare successive windows after warmup and report observed variation.
The smoke option reduces the loop range and defaults to four seconds
per mode. Keep short diagnostics separate from sustained measurements.

For sustained cache turnover, pass `--range 480` with `--large`. This
extends each loop beyond the 256-packet limit. Check actual wrap counts
and record the range alongside the timing results.
