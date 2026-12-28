# Issue 326 — Qualify one-to-many property, conformer and molecular state results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [326](https://github.com/ManuelSe/Neistra/issues/326), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Remaining descriptors with one-to-many mapping, conformer ranking and SMILES handling.

## Required verification

- [ ] Consume declared parent and product identities, coordinate status and ranking from the result rather than deriving them from row order. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Explain coordinate loss or regeneration before running. Link PSA and cluster rows to source records and preserve state and conformer multiplicity.
- [ ] Test rejected molecules, ranked selection and coordinate-free products. Never infer a 3D pose from SMILES.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify one-to-many property, conformer and molecular state results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Installed checkpoint

Linux x86-64, Python 3.12, Core 64473fc9a52d20f2b4e3868b4759790c08e53416,
Descriptors 0.14.0 from 55ae2f80886a1e15fbc62d6820c9e920390aa41c,
GUI 9faff2876f687421ca87c675e9cc40c410ca4257. Private 116-package lock
6b9abca749a4a663593d4c765b6ac862f0030c553d4c897f882e4b6377152e52.
These are local builds. The earlier f240b71f producer returned incompatible
review and output IDs for Dimorphite. No prefix or index heuristic is used.

- The installed Playwright API case in tests/installed/descriptor-host.spec.ts
  verified duplicate labels and a rejected second input. Clustering retained
  1 and 3. Dimorphite returned four variants and a failed seed, all linked
  by reviewed ID. No row had a 3D record.
- tests/support/host_descriptor_qualification.py checked centroids, charges,
  variant identities and coordinate-free files. With existing SHA-verified
  ANI2x weights on CPU it checked four regenerated SDF structures against
  the parent graph, record positions, within-seed ranks and Hartree energies.
  At 298.15 K, recalculation from reported samples returned 23.919662 and
  24.344195 Å² for pentanol and ethanol. This checks legacy averaging only.
  Unclassified atoms may have zero radius. An inaccessible weight cache
  passed readiness but failed execution with two diagnostics and no PSA CSV.
- Backend fixtures exercised reversed records, repeated parents, missing
  positions and changed input evidence. The focused suite passed 64 cases.
  The installed CPU test selected one regenerated conformer from a ranked
  table. A repeated selection preserved the project revision. Both installed
  API cases passed together. GPU execution and published packages remain open.
