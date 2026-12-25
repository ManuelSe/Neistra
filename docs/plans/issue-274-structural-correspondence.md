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

C2 uses the externally installed Biopython 1.89 CE extension under its
distributed license terms. The existing installer resolves wheels through
uv. No source is vendored. This supports C-alpha traces with only NumPy.
Biotite's structural alphabet requires additional backbone atoms and more
dependencies. The alternative tmtools wrapper has GPLv3 distribution terms.
CE took about 8 ms for a 121-residue self comparison here, excluding startup.
This is a local observation only.

Use eight-residue fragments and gaps up to 30. Require 16 mapped positions
and half of both traces. Sum 1/(1+(distance/3 Å)^2) over pairs and require
45% of the longer trace in effective support. These conservative heuristic
filters can miss distant or partial matches. They do not establish homology.
The final fit uses float64 and discards unstable or reflected solutions.
After trimming, recover pairs brought inside the cutoff by the refined fit.

Eight focused and strict legacy tests passed with Ruff and mypy. The
sequence-substituted 1stp trace recovered at least 115 correct pairs, the
unrelated 2reg control was rejected, and the known displaced six-point
domain left exactly the 24 prescribed anchors.

An ideal repeating helix exposed a register ambiguity in the first adapter.
Block CE paths within 2% of the top support when the transformed mobile
positions differ by at least 1 Å RMS. The adversarial helix now requires
manual pairs. Explicit recovery and an unrelated length-matched 121-residue
control pass. Details distinguish global mapping from local retained support.

## Delivery

Released in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) through [PR #346](https://github.com/ManuelSe/Neistra/pull/346).
See the [integrated evidence](issue-268-protein-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/274#issuecomment-8075834445).
