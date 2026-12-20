# Issue [223](https://github.com/ManuelSe/Neistra/issues/223) — Automatically complete hydrogens and adjust local geometry after molecular edits

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

Apply automatic local hydrogen maintenance to every chemistry-changing edit. Include element and charge changes, additions, deletions, fragments, bond creation, breaking and order changes.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Use interpreted charge and bond order. For PN0 H181→C infer neutral carbon and a single bond. Create three explicit H. Adjust the former C–H spacing to appropriate C–C spacing with tetrahedral methyl geometry. Compare direct substitution to methyl fragment replacement.
- Reconcile H counts in both directions at affected neighbors. Avoid duplicates and protect deliberate H deletion, explicit user choices, protected H and unaffected stereo. Coordinate-only transforms should leave chemistry unchanged.
- Handle all conformers and retain unaffected coordinates. Commit the edit, geometry, membership and H changes as one undoable action. Preview and cancel must be reversible without persistent changes.
- Test hidden versus missing H, ordinary substitutions, aromatic cases, charged sites and ambiguous evidence. If a defensible completion is impossible, preserve the editable draft with actionable site-specific feedback.
- This child owns automatic behavior and the PN0 regression. Broader element and valence qualification remains coordinated with #114. Isotope and radical authoring remains #83.

## C3 — Editing model, selection, fragments, geometry and H reconciliation

Compare real atoms and every conformer using the parent geometry oracle. Check deletion intent, protected H, both directions of reconciliation, incomplete drafts and cancellation.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
.venv/bin/uv run pytest tests/{unit/editing,scientific,integration}/test_automatic_hydrogens.py tests/scientific/{test_hydrogen_qualification,test_edit_fragments}.py tests/integration/test_aromatic_automatic_hydrogens.py
corepack pnpm exec playwright test automatic-hydrogen-editing
```

Expected commit `feat(editing): maintain hydrogens and local geometry after chemistry edits`. Revert dependent checkpoints first.

## Evidence

C0 at 711e1943 recorded the initial scope.

C3 after 0022b35a uses a temporary covalent view for automatic maintenance.
Only real H, local geometry and stereo changes enter the draft. A persistent
site record suppresses later additions after deliberate H removal. The
archive and downgrade checks for that record ship with C4.

366 focused editing, geometry and integration tests and eight desktop/mobile
automatic H browser cases passed. H181 substitution and methyl replacement
yielded 52 PN0 atoms across two conformers with retained Fe coordination.
The new C–C distance uses the existing 1.52 Å radius sum and methyl C–H
uses 1.09 Å. The C17 control inverted C1 alone. Unsupported sites retain
drafts. Integrated properties and inspection are covered separately.

## Release

[Closed with verification](https://github.com/ManuelSe/Neistra/issues/223#issuecomment-7880064561)
in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) through
[PR #228](https://github.com/ManuelSe/Neistra/pull/228).
Both 43-step runs passed. See the [integrated results](issue-220-working-chemistry.md#release-verification)
for compatibility and limitations.
