# Issue 319 — Register, select and retire compatible Slurm environment packs

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [319](https://github.com/ManuelSe/Neistra/issues/319), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Support direct Slurm execution, environment packs and saved compute profiles](issue-295-slurm.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #318.

## Essential outcome

List compatible approved packs, register existing administrator packs, validate integrity and compute-node access, select a default per profile and pin the digest per job. Show cache policy and support cleanup without breaking active jobs.

## Required verification

- [ ] Check archive identity, platform, tool versions and shared visibility before use. Explain incompatible or unverifiable packs.
- [ ] Test a replaced archive, missing checksum and removal while referenced. Pin active jobs to immutable pack versions and expose cache behavior.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-295-slurm`
  after reconciling its base with released prerequisites.
- Compute policies, packs, profiles and registry reconciliation. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(slurm): register, select and retire compatible Slurm environment packs`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k slurm` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [compute evidence](issue-295-slurm.md). Release checks and closeout remain open.

### Scheduled runs checkpoint

The [integrated checks](issue-321-slurm-lifecycle.md#integration-status)
cover pack use, operator authorization, monitor updates, restart and
cancellation on a simulated scheduler. Public package qualification and
release review remain open.
