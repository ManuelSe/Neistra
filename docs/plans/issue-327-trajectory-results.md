# Issue 327 — Attach topology-linked trajectories through the shared workspace player

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [327](https://github.com/ManuelSe/Neistra/issues/327), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

MD simulation and trajectory attachment using the existing player. Qualify Plain MD, OpenBPMD and GaMD. Coordinate with Neistra #289.

## Required verification

- [ ] Drive attachment from topology, atom map and time metadata. Negotiate required editors and preparation through the same handoff as #331. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Validate topology, atom order, segment timing and units before attaching PDB or PRMTOP with XTC or DCD. Keep unsupported files accessible.
- [ ] Inspect stability plots and replica manifests. Verify bounded playback, explicit frame extraction and restore without one entry per frame.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): attach topology-linked trajectories through the shared workspace player`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local qualification

Installed MD tree at 949241d179e80e5327593af230d16eb06963508a,
tested via identical sources from 30184ac5f6248cad1d1212de43f337320567e68a.
Wheel SHA-256 045d2e5c8cdb2b188b9fbe32fd80d2a5e0b5ac1aa18cbb1a2ea26a390ea96a2c.
See `tests/support/host_structure_qualification.py`.

Synthetic PDB pairs retained atoms 0 and 2 in order. XTC preserved
12.5, 12.75 and 13.5 ps and steps 100, 120 and 140. DCD preserved 2.5,
3 and 3.5 ps and steps 1250, 1500 and 1750. Attachment cases covered
confirmation, cancellation, archive restore and undo. Simulation, PRMTOP,
replica selection and live analysis chains remain unverified.
Release checks and publication remain open.
