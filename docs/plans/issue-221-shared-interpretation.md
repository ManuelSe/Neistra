# Issue [221](https://github.com/ManuelSe/Neistra/issues/221) — Share inferred bond orders, charges and valence across molecular workflows

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

Give editing, depiction, descriptors, contacts and preparation a common, deterministic interpretation of incomplete molecular data. Record the product principle in docs/PRODUCT_SPEC.md and the architectural rationale in docs/DECISIONS.md.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Preserve explicit user decisions and uploaded evidence separately. Track the source, assumptions, conflicts and affected atoms or bonds for each inferred fact. Distinguish unknown charge from confirmed zero.
- Combine trusted mappings to templates or retained chemistry with connectivity, geometry, valence, aromaticity, resonance and hydrogen inventory. Prefer a plausible working assignment when evidence is incomplete. Use a neutral or single-bond default only where chemically reasonable. Avoid overwriting an explicit charge or inferring solely from a residue name.
- Resolve ties reproducibly and allow overrides. Keep genuinely conflicting sites editable and localize uncertainty to dependent results. No blanket sanitization failure for unrelated sites.
- Define typed interfaces, precedence, scope, cache identity and bounded work. Verify consistent decisions for imports, existing projects and editor-created molecules. Include missing orders, charged groups, ambiguous aromatic systems, metal links, malformed sites, alternative atom orderings and known explicit graphs.
- Build on #205 and #52. Predicted pH-dependent populations are a separate capability.

## C1 — Core evidence and interpretation, product specification

Resolve supported common valences locally. Compare shuffled atoms, incomplete PDB and mmCIF, explicit controls, ring ambiguity, charged groups and metal links. Check provenance, conflicts, bounds and invariant outputs.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
.venv/bin/uv run pytest tests/scientific/{test_ccd_match,test_prepared_instance,test_ligand_qualification_boundaries,test_ligand_coordination}.py
```

Expected commit `feat(chemistry): interpret incomplete local evidence consistently`. Revert dependent checkpoints first.

## Evidence

C0 at 711e1943 recorded the initial scope.

C1 adds a disposable interpretation over real edges and a sparse typed
record of choices. Retained template evidence is grouped by dependency,
bound to original bytes and checked against stable local identities.
Geometry checks use all supplied frames up to 32 and ring perception is
limited to 256 sites per context. Missing evidence outside supported cases
stays unresolved. No new topology or pH prediction is implied.

Focused checks on Python 3.12 and RDKit 2026.03.4 passed the planned suites
plus test_working_chemistry and test_retained_chemistry (107 tests), Ruff
and mypy. PN0 source replay preserved twelve aromatic orders and the real
coordination after H181 substitution, with the affected local charges
retired. Consumer and integrated acceptance were pending at this checkpoint.

## Release

[Closed with verification](https://github.com/ManuelSe/Neistra/issues/221#issuecomment-7880064575)
in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) through
[PR #228](https://github.com/ManuelSe/Neistra/pull/228).
Both 43-step runs passed. See the [integrated results](issue-220-working-chemistry.md#release-verification)
for compatibility and limitations.
