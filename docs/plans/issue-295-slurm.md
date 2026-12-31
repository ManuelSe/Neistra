# Issue 295 — Support direct Slurm execution, environment packs and saved compute profiles

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [295](https://github.com/ManuelSe/Neistra/issues/295), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Configure direct Slurm access for a personal login-node instance](issue-317-scheduler-policy.md), [Create Slurm environment packs from managed scientific environments](issue-318-create-pack.md), [Register, select and retire compatible Slurm environment packs](issue-319-pack-registry.md), [Save and load reusable Local and Slurm compute profiles](issue-320-profiles.md), [Submit, monitor and recover Slurm jobs on an existing cluster](issue-321-slurm-lifecycle.md).

## Essential outcome

Coordinate from a personal instance on a Slurm login node with shared storage. Respect site restrictions on builds and computation. Use CADDForge scheduling and pack support.

## Required verification

- [ ] Verify profile reuse across tools and browsers, pack compatibility, digest pinning and management of existing packs.
- [ ] Demonstrate a simulated allocation, cancellation and recovery through scheduler interruption. Defer SSH and shared user management.

Live allocation is outside the gate by owner decision. Report site behavior as unverified.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-295-slurm`
  after reconciling its base with released prerequisites.
- Compute policies, packs, profiles and registry reconciliation. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(slurm): support direct Slurm execution, environment packs and saved compute profiles`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k slurm` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

### Local integration

Under the trusted environment policy directory, enable schedule permission in
policy.json. Jobs → Compute accepts the instance key. Omit compute.json on a
local-only installation. On a personal Linux login node, create an operator-owned
compute.json using the fields in `neistra_api.compute_policy.Site`. Configure
user, command_directory, shared_root, platform, accounts, partitions and
resource maxima. Keep the private shared root outside the application store.
Neither local jobs nor builds are enabled on this target unless explicitly
allowed. Register administrator archives by source label, checksum and exact
environment digest. Browser clients cannot supply a command or archive path.

The installed Core ef911612 packer produced 708521036 bytes, SHA-256
`7bd571e6596f252170596f0e37ac9ebca896605f77bff61fe0fd9aedc284830a`.
Pinned and unpacked on a local simulated worker. After conda-unpack, imports
reported Core 0.26.1, Descriptors 0.14.0 and GUI 0.11.0. Registration, pinning
and retirement passed. This exercise tested packaging only. Rebuild with
corrected scientific distributions for production use.

### Scheduled runs checkpoint

The [integrated checks](issue-321-slurm-lifecycle.md#integration-status)
cover pack use, operator authorization, monitor updates, restart and
cancellation on a simulated scheduler. Public package qualification and
release review remain open.
