# Issue 284 — Inspect confirmed structural correspondence

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #284](https://github.com/ManuelSe/Neistra/issues/284) is required by the owner's
[full parent delivery](issue-270-sequence-viewer.md). Inherit its branch, base, release,
compatibility and verification contract. C2 follows C1.

Expose typed current reference and output bindings for confirmed Quick Align and Apply, including copies. Restore the latest applied local protein receipt after reopening when valid. Without proof use Sequence. Switch only expanded viewers on success. Keep Sequence one action away. Test preview, failure, ligand, unchanged and stale cases. Group actual reference-first pairs by chain, preserving source order. Give each mobile independent insertion slots. Distinguish gaps, unmapped observed residues, missing data, substitutions and ambiguous or crossing evidence. Join retained indices through atom pairs to distinguish complete, partial, rejected and absent fit support. Test a structural match differing from sequence, a missing loop and unrelated insertions at the same boundary.

Run the shared checks including `corepack pnpm exec playwright test tests/e2e/protein-alignment.spec.ts --workers=1`.
Expected commit `feat(sequence): inspect confirmed structural correspondence`. Planned at C0.

C2 implemented the read-only current fit, output binding and sparse
per-reference chain blocks. Ruff, mypy and 74 targeted integration tests
passed with seven batch cases checked again after adding reopen coverage.
Web lint, types and 46 focused tests passed including seven projection
oracles. The multicomplex Apply and undo scenario passed both profiles.

## Release verification

[Closed #284](https://github.com/ManuelSe/Neistra/issues/284#issuecomment-8110757095) in [v0.56.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.56.0) through [PR #350](https://github.com/ManuelSe/Neistra/pull/350).
Checkpoint `a18ef1e9` and subsequent corrections passed the
[integrated checks](issue-270-sequence-viewer.md#release-verification).
Current-output mapping, fit support, Apply and undo passed. Legacy imports resolve the same history types.
