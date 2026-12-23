# Issue 255 — Qualify trajectory playback performance and scientific correctness

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #255](https://github.com/ManuelSe/Neistra/issues/255) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #252, #253, #254.

## Essential acceptance

- Exercise PDB and PRMTOP with XTC and DCD, fully solvated and protein/ligand views, near-100 GB local data, random seeks, reverse, smooth playback, transforms and long loops. Report hardware, memory plateau, first frame, indexing, seek latency and delivered FPS.
- Cross-check independently decoded samples, frame labels, periodic crossings, pocket fit, temporal means, selection identity and snapshot coordinates. Test missing files, relinking, corrupt data and cancelled operations.
- Provide small reproducible CI fixtures plus instructions for large local qualification without committing giant files. Document unsupported combinations, measured limits and unverified platforms.

## C12 — test(trajectory): qualify large-file playback and recovery

Repeat C1 with the installed application, all pairs on small independent fixtures and a generated non-sparse near-100 GB local workflow. Verify allocation, offsets, memory plateau and first versus warm runs. Publish generator commands, hashes, platform, missed targets and recovery evidence. Never commit large generated data.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/scientific/test_trajectory_qualification.py
corepack pnpm exec playwright test -c tests/qualification/trajectory/playwright.config.ts --workers=1
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

See [installed measurements](../PERFORMANCE.md#installed-trajectory-qualification-255)
and [raw results](../assets/trajectory/installed.json) at C11 commit 7fcc7fe3.
The 99.87 GB linked DCD passed exact seeks and extraction. Four 90-second
modes delivered 24.16–24.21 FPS over 72 wraps with rotation and zoom
checked separately. Managed ZIP64 roundtrip verified frame 36,000.
All four small pairs passed. Independent decoding checked both codecs.
Larger scenes still miss the #244 hypotheses. Platform limits remain.

C12 added recovery for interrupted exports and backups, mixed timing
labels, snapshot binding checks, large fit selections and rollback when
switching players mid-draw. Ruff lint, mypy, 164 backend, 18 standalone
maintenance and upgrade tests, TypeScript, ESLint and 384 web tests passed.
All eight desktop and mobile scenarios passed. The runner terminated
after seven results. The remaining mobile surface case passed separately.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #255 closeout](https://github.com/ManuelSe/Neistra/issues/255#issuecomment-8010817818) was verified.
