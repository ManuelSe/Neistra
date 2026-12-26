# Issue 320 — Save and load reusable Local and Slurm compute profiles

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [320](https://github.com/ManuelSe/Neistra/issues/320), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Support direct Slurm execution, environment packs and saved compute profiles](issue-295-slurm.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Save, load, edit, duplicate, delete and set defaults for named Local and Slurm compute profiles across projects. Store all allowed backend settings in the personal instance, including partition, account, resource requests, time limits, environment pack and cache settings. Exclude credentials and tool parameters. Replace prior backend settings fully on load, validate availability and allow per-run overrides. Snapshot effective values and pack digest on submission. Test profile changes, stale packs and browser changes. Reuse for preparation jobs and pipeline stages.

## Required verification

- [ ] Round-trip backend, account, partition, nodes, tasks, CPUs, GPU, memory, time, distribution, permitted scheduler options, pack and caching. Never persist secrets. Support Save as, rename, duplicate, update, delete and defaults.
- [ ] Switch profiles without retaining stale fields. Override one run without changing the profile. Verify across projects and browsers that edits cannot affect submitted jobs. Allow local profiles without a cluster.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-295-slurm`
  after reconciling its base with released prerequisites.
- Compute policies, packs, profiles and registry reconciliation. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(slurm): save and load reusable Local and Slurm compute profiles`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k slurm` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [compute evidence](issue-295-slurm.md). Release checks and closeout remain open.
