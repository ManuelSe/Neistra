# Issue 278 — Match identical ligands and common scaffolds

Authorized within agreed scope; not individually reviewed

[Required issue](https://github.com/ManuelSe/Neistra/issues/278) in the [parent delivery](issue-269-ligand-alignment.md).
Use its authority, base, isolated branch, shared verification, rollback and publication
contract. Checkpoint C1 requires None. This entire outcome is essential.

## Acceptance

Use the current observed active coordinates and chemically qualified graph. Resolve reordered heavy atoms and equivalent symmetries deterministically. Bound connected ring-consistent maximum common substructure search and enumeration. Report incomplete chemistry, timeout, insufficient support, ambiguity and truncated mappings. Inspect pairs, both coverage fractions, count and mapped RMSD in Å. Check asymmetric permutations and rigid distances to 1e-6 Å, symmetry, substituted rings, unrelated controls, E/Z and tetrahedral conflicts, underdetermination and reflections.

## Evidence required

Run `uv run pytest tests/scientific/test_ligand_alignment_mapping.py` plus the affected checks in the parent plan. Record results
in the parent ledger before release. Include the integrated browser and API
cases for user-visible behavior. Commit as `feat(alignment): match identical ligands and common scaffolds`.

## Delivery

Released in [v0.55.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.55.0) through [PR #348](https://github.com/ManuelSe/Neistra/pull/348).
See the [integrated evidence](issue-269-ligand-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/278#issuecomment-8087330668).
