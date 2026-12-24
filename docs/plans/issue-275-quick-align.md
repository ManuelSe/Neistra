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
