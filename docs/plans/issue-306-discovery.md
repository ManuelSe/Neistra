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

Intake only. Implementation, validation, review, publication and closeout pending.
