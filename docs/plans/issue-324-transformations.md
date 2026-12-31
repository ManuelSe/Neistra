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

## Integration status

MD #11 at 2280c6ae4efd281571a47bc29fa01c7f85ef2f01 merged as
a1b79852d7fa04a89800f1c7315b768cf55552aa. Local wheel SHA-256
`9448cb30210be6b1ddde875a44e39fa9d1c1d56994dc71d8ef20c2f2d41fc398`.
Installed environment digest
`00c4286e821235185c241a93f92f430cf5e427a99b64bd826095713ade4830f0`.

`tests/support/host_spatial_qualification.py` ran the installed CPU
minimizer with AmberTools 24.8, synthetic capped alanine and ethanol.
Verified four output files, chemistry and nine atom correspondences within
0.00056 Å. Ten iterations ended at the limit with three quality flags.
No convergence inference. A degenerate fixture yielded a nonfinite force
diagnostic. Readiness did not detect missing automatic preparation commands.
Upstream review accepted a malformed atom map. No invalid job was submitted.
The client checks one-to-one references and exact input digests before review.
The producer retains chemistry and completeness checks. Explicit force-field
control for the minimizer and cofactor qualification remain open.

### Conditional preparation follow-up

Pinned Core `04a99bb06a821a7f0c336ccdba1cc0d56c29ccdf` and MD
`6601a3c0acc7c0b73805eb402b832bcb137c3480` (merged as `8b4627b7`).
Wheel SHA-256 in that order
`2ee196bef597aff3af0695a93b5eb36649ee9c1eef2a98610091a0c0a5563c01`
and `21b3d5b80a6b403cfa7106f5dbc9f2e81925a2ffef43aba8aa123df2bba83653`.
This supersedes the earlier automatic preparation and malformed map findings.
Automatic preparation review blocked without AmberTools. With AmberTools
24.8 all four conditional checks passed. The bounded CPU run again reached
the iteration limit with three quality flags.

Prepared Amber input removes those four requirements. The producer accepted
placeholder files at review. Their parameters were never executed or verified.
The automatic profile is fixed. Repair accepts an explicit XML list.
Map review now rejects missing fields, duplicate pairs and mismatched
digests. A nonexistent serial and index still passed provider validation.
Neistra additionally verifies mapped serials and original template indices
including explicit hydrogens, and rejects mismatched elements before review.

### Lifecycle scope

For automatic minimization, review the producer's fixed ff14SB, GAFF2
and TIP3P profile or supply prepared Amber inputs. Repair retains its
XML choices. Arbitrary automatic minimizer force fields are unavailable.
The correspondence preview verifies retained outputs. Keep new results
separate because this evidence cannot authorize in-place replacement.
