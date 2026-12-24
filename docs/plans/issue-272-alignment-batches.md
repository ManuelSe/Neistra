# Issue 272 — Publish one reversible alignment batch

Authorized within agreed scope; not individually reviewed.
[Required child](https://github.com/ManuelSe/Neistra/issues/272) of [#268](issue-268-protein-alignment.md).
The parent invocation, shared branch, compatibility, release and rollback
contract apply to this checkpoint at docs/plans/issue-272-alignment-batches.md.

## C3 — Essential outcome

Prerequisites — #273, #274.

Add typed preview and apply for included static structures. Compute off the event loop with cancellation and bounded resources. Recheck revision, artifacts, identities and locks at publication. Preserve a locked reference. Require writable in-place mobiles. Transform all atoms in all conformers including solvent, metals, cofactors and ligands, or create independent copies with fresh identities. Record reference, inputs, mapping, transform, method and diagnostics per mobile in one local command.

## Acceptance and evidence

Test preview and cancel with no writes, stale requests, interrupted second mobile, ambiguous mixed batches, loss of response, copy recovery, exact batch Undo/Redo, save, reopen, export and archive import. Check originals byte-for-byte and internal distances within 1e-8 Å on ordinary fixtures.

Run `uv run pytest tests/integration/test_alignment_batches.py tests/integration/test_coordinate_commands.py tests/integration/test_archive_roundtrip.py tests/unit/test_transforms.py` in the isolated environment.
Record results here before `feat(api): publish one reversible alignment batch`.
No separate release or migration planned. Revert dependent checkpoints together.
