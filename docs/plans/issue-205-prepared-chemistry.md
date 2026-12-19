# Issue 205 — Evidence-preserving chemical interpretation

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #205](https://github.com/ManuelSe/Neistra/issues/205) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## C1 — Essential outcome and acceptance

Prerequisite — #204, #206 membership contract.

Bind verified source atoms, current graph, explicit H parents, connectivity, charge, geometry and offline reference to a single versioned interpretation. Qualify mapping, bond orders, aromaticity, valence, stereo and local protonation independently. Separate unknown, observed, derived and reference state. Retain conflicts locally and invalidate changed evidence. Never rewrite uploads, reprotonate, repair or infer a molecule from its residue label.

Verify both complete inputs against the parent inventory, representative bonds, H counts and phosphate charges. Test conflicting edges, ambiguous mapping, incomplete residues, covalent attachments and already qualified small molecules. Preserve D-269 to D-274 safeguards and requalify frozen controls. Demonstrate shared downstream consumption in #207 and #208 before release.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/scientific/test_ligand_qualification_boundaries.py tests/scientific/test_ligand_properties.py tests/scientific/test_ligand_profiles_frozen_fixtures.py
corepack pnpm --dir apps/web test -- ligand-properties
corepack pnpm exec playwright test tests/e2e/qualified-ligand-chemistry.spec.ts
```

Expected commit — `feat(chemistry): qualify locally supported prepared ligand evidence`.

## Progress

C1 implemented on the third feature branch after `a98ab04b`. Both complete
inputs matched all 84 planned values. The strict reference path remains
separate. See [D-290](../DECISIONS.md#d-290--bind-prepared-phosphate-variants-to-supplied-atoms-205).

Delivered in [v0.48.0](issue-202-workspace-ligands.md#unit-c-release-evidence)
via [PR #218](https://github.com/ManuelSe/Neistra/pull/218) at `7806a60d`.
[Verified closure](https://github.com/ManuelSe/Neistra/issues/205#issuecomment-7862196421).
