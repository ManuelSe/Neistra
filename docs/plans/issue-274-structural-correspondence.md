# Issue 274 — Match folds and fit rigid complexes

Authorized within agreed scope; not individually reviewed.
[Required child](https://github.com/ManuelSe/Neistra/issues/274) of [#268](issue-268-protein-alignment.md).
The parent invocation, shared branch, compatibility, release and rollback
contract apply to this checkpoint at docs/plans/issue-274-structural-correspondence.md.

## C2 — Essential outcome

Prerequisites — #273.

Compare established structural methods for licensing, distribution, timing and accuracy. Document choice and limits. Support structural pairing, Cα fitting and optional iterative rejection. Require finite noncollinear geometry, proper rotation and sufficient absolute and two-sided support after rejection. Report mapped, retained and rejected counts, coverage and RMSD in Å. Define normalization of additional scores.

## Acceptance and evidence

Use independent known rotations and translation, planar triples, collinear and reflected controls, unrelated proteins, similar low-identity folds and a moving domain. Check det +1 and orthogonality to 1e-10. Guard against very short accidental matches.

Run `uv run pytest tests/unit/test_alignment_structure.py tests/unit/test_superposition.py` in the isolated environment.
Record results here before `feat(core): match folds and fit rigid complexes`.
No separate release or migration planned. Revert dependent checkpoints together.
