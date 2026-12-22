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

Planned at abab4035. No implementation or qualification claimed.
