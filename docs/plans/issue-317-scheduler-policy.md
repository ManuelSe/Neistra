# Issue 317 — Configure direct Slurm access for a personal login-node instance

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [317](https://github.com/ManuelSe/Neistra/issues/317), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Support direct Slurm execution, environment packs and saved compute profiles](issue-295-slurm.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Define administrator-managed execution profiles, scheduler identity, allowed resources, shared paths, platform and runtime compatibility. Use the existing login node and shared filesystem.

## Required verification

- [ ] Validate scheduler commands, account, approved partitions and shared paths under the scientist’s identity. Keep remote access private and restrict expensive work to approved targets.
- [ ] Test missing commands, unwritable paths and unavailable scheduler separately. Keep local-only operation available where permitted.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-295-slurm`
  after reconciling its base with released prerequisites.
- Compute policies, packs, profiles and registry reconciliation. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(slurm): configure direct Slurm access for a personal login-node instance`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k slurm` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [compute evidence](issue-295-slurm.md). Release checks and closeout remain open.
