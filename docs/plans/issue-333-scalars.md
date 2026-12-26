# Issue 333 — Qualify scalar scientific results with units and reference conditions

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [333](https://github.com/ManuelSe/Neistra/issues/333), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

QM transfer free energy with ligand and solvent roles, backend readiness, reference conditions and units.

## Required verification

- [ ] Display declared scalar quantities, method context and reference conditions without client-side scientific conversions. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Assign distinct ligand and solvent inputs. Verify PySCF and xTB availability independently of Local or Slurm selection.
- [ ] Test concentration versus mole-fraction settings, required density and failed engine output. Retain temperature, units and COSMO surface files.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify scalar scientific results with units and reference conditions`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local protocol test

Linux x86-64, Python 3.12.16, Core ef911612 and QM 875860e6. Run
tests.support.host_scalar_qualification with the isolated Python executable
and digest. The PySCF 2.9.0 smoke case uses methane and ethanol, 298.15 K,
0.789 g/mL, one conformer and STO-3G without optimization. It checks the
standard state, direction, conditions, units and surface hashes. A successful
run reported −0.07705 kcal/mol. This tiny case tests transport only.
Missing xTB, invalid basis and missing density must not report success.
The native calculation failed with the default 8 MiB process stack and
also failed on one retry at 64 MiB. Treat native stability as open.
No process limit changes are made by Neistra.
