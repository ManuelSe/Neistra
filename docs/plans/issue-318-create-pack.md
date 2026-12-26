# Issue 318 — Create Slurm environment packs from managed scientific environments

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [318](https://github.com/ManuelSe/Neistra/issues/318), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Support direct Slurm execution, environment packs and saved compute profiles](issue-295-slurm.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #302.

## Essential outcome

Add Compute → Environments → Create pack using the existing CADDForge create_env_pack API on an approved Conda prefix. Show progress, checksum, size, failures and recovery. Use immutable versions and controlled storage. Never accept an arbitrary executable archive from a browser.

## Required verification

- [ ] Invoke the existing Core packer in an approved location. Show progress, archive size and SHA-256 digest. Keep prior versions available on failed builds.
- [ ] Validate missing files, interrupted publication, concurrent requests and a successful unpack on a compatible worker.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-295-slurm`
  after reconciling its base with released prerequisites.
- Compute policies, packs, profiles and registry reconciliation. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(slurm): create Slurm environment packs from managed scientific environments`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k slurm` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [compute evidence](issue-295-slurm.md). Release checks and closeout remain open.
