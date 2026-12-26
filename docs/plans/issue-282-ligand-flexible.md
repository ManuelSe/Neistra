# Issue 282 — Explore alternative mobile conformations

Authorized within agreed scope; not individually reviewed

[Required issue](https://github.com/ManuelSe/Neistra/issues/282) in the [parent delivery](issue-269-ligand-alignment.md).
Use its authority, base, isolated branch, shared verification, rollback and publication
contract. Checkpoint C4 requires C1–3. This entire outcome is essential.

## Acceptance

Require explicit Flexible mode. Bound seeded single-thread conformer sampling and optimization. Document supported methods and limits. Preserve maps and stereo, reject unsupported constraints, unresolved stereogenic sites and nonconvergence without rigid fallback. Only replace the active frame. Show internal change after rigid motion removal, scores, settings, version and sample counts. Test rotatable and constrained controls, rejection, reproducibility and inactive frames. Verify progress, cancellation, persistence, export and exact batch recovery at integration.

## Evidence required

Run `uv run pytest tests/scientific/test_ligand_alignment_flexible.py` plus the affected checks in the parent plan. Record results
in the parent ledger before release. Include the integrated browser and API
cases for user-visible behavior. Commit as `feat(alignment): explore alternative mobile conformations`.

## Delivery

Released in [v0.55.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.55.0) through [PR #348](https://github.com/ManuelSe/Neistra/pull/348).
See the [integrated evidence](issue-269-ligand-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/282#issuecomment-8087335492).
