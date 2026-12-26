# Issue 324 — Qualify mapped structure transformations with repair and minimization

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [324](https://github.com/ManuelSe/Neistra/issues/324), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Fix Structure and minimization with explicit force fields, chemistry diagnostics and mapped structural results.

## Required verification

- [ ] Use shared structure input and mapped replacement previews with producer-supplied diagnostics and force-field choices. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Keep the external minimizer distinct from built-in actions. Require explicit force-field choices and preserve normalization, charge, alias and bond diagnostics.
- [ ] Verify repaired PDB and minimized component identity on fixtures with cofactors. Exercise missing OpenMM and invalid chemistry.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify mapped structure transformations with repair and minimization`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local qualification

Installed MD tree at 949241d179e80e5327593af230d16eb06963508a,
tested via identical sources from 30184ac5f6248cad1d1212de43f337320567e68a.
Wheel SHA-256 045d2e5c8cdb2b188b9fbe32fd80d2a5e0b5ac1aa18cbb1a2ea26a390ea96a2c.
See `tests/support/host_structure_qualification.py`.

Repair preserved eight heavy atom identities and coordinates with OpenMM.
Checked normalization, aliases, states, links and custom XML rejection.
Separate PDB import passed including idempotency and incompatible frame
and unit rejection. Mapped replacement, cofactors and minimization remain open.
Release checks and publication remain open.
