# Issue 279 — Fit shape, combined overlap and pharmacophores

Authorized within agreed scope; not individually reviewed

[Required issue](https://github.com/ManuelSe/Neistra/issues/279) in the [parent delivery](issue-269-ligand-alignment.md).
Use its authority, base, isolated branch, shared verification, rollback and publication
contract. Checkpoint C2 requires C1. This entire outcome is essential.

## Acceptance

Separate geometry from explicit combined shape and chemical overlap and matching of same-family feature sites. Require noncollinear spatial support for feature-only fits. Document definitions, weights, units and chemical-state dependence. Exercise unrelated scaffolds, weak or ambiguous orientations, inadequate sites and a chemistry change at similar shape. Never present an atom RMSD for unmapped fits or infer affinity or binding mode.

## Evidence required

Run `uv run pytest tests/scientific/test_ligand_alignment_shape.py` plus the affected checks in the parent plan. Record results
in the parent ledger before release. Include the integrated browser and API
cases for user-visible behavior. Commit as `feat(alignment): fit shape, combined overlap and pharmacophores`.

## Delivery

Released in [v0.55.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.55.0) through [PR #348](https://github.com/ManuelSe/Neistra/pull/348).
See the [integrated evidence](issue-269-ligand-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/279#issuecomment-8087331787).
