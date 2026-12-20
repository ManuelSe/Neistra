# Issue [225](https://github.com/ManuelSe/Neistra/issues/225) — Refresh ligand properties and 2D drawings from the interpreted current molecule

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

Show useful current properties and recognizable drawings throughout editing, including after an exact dictionary match is lost.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Use the interpreted current structure and standalone calculation model. Compute each of the 14 rows independently where possible. An unresolved site should affect only results that depend on it. Do not publish stale dictionary values for a derivative.
- Keep counts, molecular formula, charge, mass, drawing, profiles and property filters consistent with the species each represents. Distinguish reference, inferred, incomplete and virtually capped results. Show real attachment sites without implying that virtual caps were added to the project.
- Refresh on committed edits, corrections, activation, undo and redo without reselection. Handle reordered responses, exclusion, reinclusion, save and reopen. Preserve the project-wide descriptor filter exception agreed in #202.
- Establish independent expected values and tolerances for original PN0 and the methylated derivative. Verify all 14 rows, atom mapping, bond orders, stereo and drawing content through both edit routes. Include covalent and metal-bound controls and a genuinely unresolved case with some valid rows.

## C5 — Property inputs and calculations, API proof/cache, drawing, profiles, filters and panel

Compare both routes to parent oracles, verify drawing atom mapping and real boundary markers, partial rows, A→B→A responses and all 44 frozen controls. Review and append provenance when changing pinned code.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
.venv/bin/uv run pytest tests/scientific/{test_ligand_properties,test_prepared_properties,test_ligand_profiles_frozen_fixtures}.py tests/integration/test_ligand_property_lifecycle.py tests/unit/test_ligand_profiles_fixture_provenance.py
corepack pnpm --dir apps/web exec vitest run ligand-properties ligand-information-publications ligand-profiles
corepack pnpm exec playwright test ligand-committed-refresh qualified-ligand-chemistry
```

Expected commit `feat(ligands): refresh current descriptors and drawings after edits`. Revert dependent checkpoints first.

## Evidence

C0 at 711e1943 recorded the initial scope.

C5 after 475fc509 implements D-295. The 239 focused API, scientific and
provenance cases passed, including all 44 frozen specimens and both PN0
routes through workers, drawings, all 14 current values, history and
archive restore. The two worker tests emitted Python fork warnings.
544 web tests and four browser cases passed, covering committed refresh
and reference properties on desktop and mobile. Explicitly unknown
charges can retain a topology-only ring count. No model-dependent field
is assumed valid merely because another row succeeded.

## Release

[Closed with verification](https://github.com/ManuelSe/Neistra/issues/225#issuecomment-7880065234)
in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) through
[PR #228](https://github.com/ManuelSe/Neistra/pull/228).
Both 43-step runs passed. See the [integrated results](issue-220-working-chemistry.md#release-verification)
for compatibility and limitations.
