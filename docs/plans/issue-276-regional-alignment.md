# Issue 276 — Preview regional and manual fits

Authorized within agreed scope; not individually reviewed.
[Required child](https://github.com/ManuelSe/Neistra/issues/276) of [#268](issue-268-protein-alignment.md).
The parent invocation, shared branch, compatibility, release and rollback
contract apply to this checkpoint at docs/plans/issue-276-regional-alignment.md.

## C6 — Essential outcome

Prerequisites — #275.

Offer reference and mobile selection in a nonmodal panel. Default to Automatic, whole protein and in-place. Explain sequence, structure and common identity. Reveal chain mapping, Cα or backbone and outlier settings on demand. Support chains, domains, selected residues or atoms, editable ordered residue and atom pairs with geometry validation, and a reference bound ligand with adjustable radius in Å. Map the pocket to ligand-free mobiles. Show pair counts and coverage warnings.

## Acceptance and evidence

Test an independently defined moving domain. A local fit improves pocket overlap over a global fit while the mobile stays rigid. Check inclusive heavy-atom radius boundaries, reorder, insufficient pairs, copies, preview cancellation, changed input invalidation and Apply.

Run `uv run pytest tests/unit/test_alignment_regions.py && corepack pnpm exec playwright test tests/e2e/protein-alignment.spec.ts --workers=1` in the isolated environment.
Record results here before `feat(alignment): preview regional and manual fits`.
No separate release or migration planned. Revert dependent checkpoints together.

C6 manual order, cancel, reference pocket and ligand-free mobile copy
passed desktop and mobile Chromium. The independent 6 Å region improved
over global fitting while the measured whole-entry span was preserved.
Three form tests cover changing reference, narrowing, chain mapping,
domains, selected atoms and residues, copies and pair editing. Preview
feedback receives focus and starting another alignment is blocked until
the draft closes. The final review and qualification are recorded below.

## Delivery

Released in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) through [PR #346](https://github.com/ManuelSe/Neistra/pull/346).
See the [integrated evidence](issue-268-protein-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/276#issuecomment-8075838283).
