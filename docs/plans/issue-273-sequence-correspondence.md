# Issue 273 — Match observed protein residues

Authorized within agreed scope; not individually reviewed.
[Required child](https://github.com/ManuelSe/Neistra/issues/273) of [#268](issue-268-protein-alignment.md).
The parent invocation, shared branch, compatibility, release and rollback
contract apply to this checkpoint at docs/plans/issue-273-sequence-correspondence.md.

## C1 — Essential outcome

Prerequisites — None.

Build typed, reusable ordered pair and gap records from assigned protein components in source order. Use Gemmi sequence alignment and global one-to-one assignment with an unmatched option. Keep stable IDs on both sides, author and label numbering, insertion codes and chain identity. Allow explicit overrides and refuse unresolved equivalent chains. Report unmatched regions, confidence and coverage of each input independently.

## Acceptance and evidence

Compare with hand-labelled substitutions, missing loops and unequal chains with renamed or reordered chains, incomplete backbones, ambiguous assemblies and an explicit override. Missing anchors must not shift residue pairs.

Run `uv run pytest tests/unit/test_alignment_sequence.py` in the isolated environment.
Record results here before `feat(core): match observed protein residues`.
No separate release or migration planned. Revert dependent checkpoints together.

C1 passed all five correspondence tests and five historical tests, Ruff
and mypy. Gemmi takes three-letter names. Identity counts exact canonical
matches per paired column. Coverage divides paired columns by observed
protein residues on each side. Refuse alternatives within 2% of displaced
support and cap the input at 64 million cells and 16,384 candidate edges.

Review exposed competing sequence registers even in a single chain.
Compare optimal forward and reverse tracebacks using geometric support.
The two equal-sequence helix regressions now require user input, and a
geometrically resolved indel remains usable. This samples alternatives
without exhaustively enumerating all possible alignments. Also reject
nonfinite or inconsistent active-conformer coordinates before matching.
A mixed API fixture with a 13 Å discrepancy returns no batch preview.

## Delivery

Released in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) through [PR #346](https://github.com/ManuelSe/Neistra/pull/346).
See the [integrated evidence](issue-268-protein-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/273#issuecomment-8075833517).
