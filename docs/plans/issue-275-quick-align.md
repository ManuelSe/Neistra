# Issue 275 — Align all included proteins in one action

Authorized within agreed scope; not individually reviewed.
[Required child](https://github.com/ManuelSe/Neistra/issues/275) of [#268](issue-268-protein-alignment.md).
The parent invocation, shared branch, compatibility, release and rollback
contract apply to this checkpoint at docs/plans/issue-275-quick-align.md.

## C5 — Essential outcome

Prerequisites — #271, #272, #273, #274.

Select sequence or structural correspondence per mobile with a reason. Keep settings off the primary path. Provide cancellable progress and concise results with Details, per-mobile coverage, counts, rejection, RMSD in Å and revision-guarded Undo. Any failed mobile prevents application. Explain the remedy and allow explicit narrowing in Protein Alignment.

## Acceptance and evidence

Run the parent browser scenario with proteins alone and with complexes. Check default and explicit references, cancellation, unchanged mixed failures, reopen, Undo/Redo, export, focus recovery and no stale Undo after another command.

Run `corepack pnpm exec playwright test tests/e2e/protein-alignment.spec.ts --workers=1` in the isolated environment.
Record results here before `feat(web): align all included proteins in one action`.
No separate release or migration planned. Revert dependent checkpoints together.

C5 desktop and mobile Chromium both passed pinned alignment with a selected
standalone ligand, an excluded protein, two complete mobiles, Undo/Redo,
save, reload and export. Both also passed the mixed-batch journey with
explicit narrowing. First diagnostic stopped on an inaccessible test locator.
The rerun used the combobox role and verified all six integrated cases.
Local Ruff, mypy, web lint, typecheck and 19 focused web tests passed.

The integrated review added workspace reservation during computation
and preview to pause competing coordinate changes, measurements and
ligand-derived values. A 4,070-case web run exposed an extra render during
partial structure reads. Hold membership pending until all included
structures resolve. Focused cache ownership regressions passed.

## Delivery

Released in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) through [PR #346](https://github.com/ManuelSe/Neistra/pull/346).
See the [integrated evidence](issue-268-protein-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/275#issuecomment-8075837305).
