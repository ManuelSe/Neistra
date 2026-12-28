# Issue 306 — Discover installed tools through one allowlisted CADDForge adapter

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [306](https://github.com/ManuelSe/Neistra/issues/306), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Browse installed tools and generate settings with explicit input roles](issue-293-tool-setup.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Add one trusted adapter and versioned catalog joining core discovery and GUI descriptors. Isolate failures. Cache per environment digest and invalidate on changes.

## Required verification

- [ ] Launch the process from idorsia/caddforge-core#9 inside the approved environment. Negotiate protocol versions and capabilities. Keep scientific imports outside Neistra and apply bounded messages, timeouts, scoped handles and orderly process replacement.
- [ ] Refresh a running application on installation, selection, update and rollback. Key caches by environment and protocol, invalidate browser queries and protect active jobs. Reject mismatched review fingerprints. Exercise #345 without production tool lists or version switches.
- [ ] Resolve section/name and distribution version across both registries. Include tools lacking rich metadata and exclude internal pipeline controllers from ordinary browsing.
- [ ] Test duplicate IDs, a broken optional import and an environment swap without restarting the API. Reject stale catalog digests.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-293-tool-setup`
  after reconciling its base with released prerequisites.
- Host subprocess client, Jobs forms and immutable bindings. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(tool-setup): discover installed tools through one allowlisted CADDForge adapter`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k host_adapter` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Transport and discovery checkpoint

The synchronous client runs the pinned interpreter with isolated imports and a
private workspace on POSIX. Only server code constructs the environment. Each
session negotiates version 1.0 and capabilities, limits frames to the lesser of
4 MiB and the advertised bound, and applies one deadline across each write and
reply. A well-framed operation error permits correction. A lost or malformed
reply ends the session without replay. Shutdown failure cannot revoke a prior
acknowledgement. Keep sessions off the API event loop.

Discovery uses a fresh session per cache miss. A single active cache compares
the immutable environment and protocol, discards the previous entry before
refresh and returns independent copies. Existing sessions keep their original
environment. The host supplies the combined descriptor. Check public visibility,
section/name, provider distribution and version, optional workbench tool ID,
contract and descriptor fingerprints. Preserve operation blockers, quarantine
duplicates and retain failure diagnostics. This protocol exposes the core
provider identity and no independent GUI distribution version. A missing
optional workbench can look identical to an unavailable optional import.

Focused validation passed on the three Python files with Ruff format, Ruff
check, strict mypy and `.venv/bin/uv run --frozen pytest tests/unit/jobs/test_host_adapter.py -q`.
All 14 cases passed against a synthetic process. They cover negotiation,
framing, read and write timeouts, shutdown, lost acknowledgements, validation
recovery, restricted launch, partial catalogs, identity conflicts, stale
digests, invalidation, replacement and rollback.

This checkpoint does not establish browser refresh, prefix pin retention for
durable jobs, authorization of artifact handles, or full #345 adoption.
Track those in the coupled integration workflow. Review and delivery remain
pending.

### Installed-wheel transport qualification

On Linux x86-64 with Python 3.12.16, Java 21.0.10 and pyocl-idor 0.8.3,
build isolated wheels from these upstream source revisions using `uv build --wheel`.
Install them together in a disposable environment, record the complete dependency
freeze and append wheel hashes. These builds are unreleased.

| Distribution | Revision | Wheel SHA-256 |
| --- | --- | --- |
| Core 0.26.1 | 75d89d980465cf98c33314b91497abd911c88113 | 2897a6f57fe37eab5e59c39e13a97be73293e7151a74089d5b146c81a1b4a445 |
| Descriptors 0.14.0 | 277bc0a77d46d03d533b24d422d301603c06ac34 | a4ecb38e96cfc30566266969c048e2641980c1457f8dc69d4dd0c96b974eb4ea |
| GUI 0.11.0 | 053e1c235d44171b40a8696020b40da641db6123 | 08e8bda76e234fc0e34bffed54238ed36838b80c34483190dbf934feaaf2d04f |

Run `PYTHONPATH=apps/api/src .venv/bin/python tests/support/host_alignment_qualification.py "$runtime/bin/python" "$lock"`.
The installed protocol 1.0 run passed. Three identical, same-title ethanol
inputs retained three source IDs. A stale review failed before dispatch.
A fresh process recovered the same job key and verified the committed snapshot,
chunk offsets, lengths, SHA-256, ordered source and reference IDs, frame and
one-based merged SDF positions. The initial consumer discarded the connection
after a well-framed rejection. The correction preserves it and the rerun passed.
The [upstream coordination report](https://github.com/idorsia/caddforge-core/issues/3#issuecomment-8091186482)
identifies missing optional provider provenance. This transport check does
not cover edited workspace structures, failed rows, undo or browser adoption.
