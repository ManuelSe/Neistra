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

C3 verified local publication and the spawned preview/apply path. Six
batch tests and the broader 164-test run covered locked sources, copy
names, archive export, rollback, deduplication and replay. The API journey
separately verified mixed rejection, a no-write preview, changed options,
aligned copy creation and stale replay. Ruff and mypy passed. Archive
tests still emit existing multiprocessing deprecation warnings.

D-314 history qualification repeated all 44 offline trials against
ProjectService 0aebc4d977bab18111c5cc9091e2af5463ad178345fb94bb0f95aaac871e8a45.
The receipt SHA-256 is 586a916e5012ed1fa310db2786b72de452dd00cf042f5150288af763b3555a9b.
The receipt covers fixture behavior only. No timing claim.

The API now admits at most one sixteenth of the worker memory budget in
normalized input bytes, counting repeated artifacts. Twelve entries using
the same source tested rejection before staging. Check cancellation between
mobiles. The one-click path omits transient coordinate spans in the response.
Both API tests passed after correcting the cancellation context.

Use the existing attempt journal and server registry for Apply. Keep
the reference artifact as the stable attempt identity, with selection
recorded for history separately from the fit digest. The pending attempt
survives navigation. A refreshed project alone cannot prove an outcome.
Check the receipt before another edit. Apply never replays automatically.
Desktop and mobile browser tests dropped a successful copy response and
verified recovery with one submission. All 18 journal tests passed,
including pending receipt followed by a late commit after navigation.

## Delivery

Released in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) through [PR #346](https://github.com/ManuelSe/Neistra/pull/346).
See the [integrated evidence](issue-268-protein-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/272#issuecomment-8075835392).
