# Issue 315 — Inspect typed job results and reuse compatible outputs

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [315](https://github.com/ManuelSe/Neistra/issues/315), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #313.

## Essential outcome

Add typed metrics, tables, plots, property joins and prior-result reuse. Require exact row identity, units and producer-defined ranking. Keep unknown files downloadable.

## Required verification

- [ ] Select renderers by negotiated result capability. Use producer-provided identities and associations. Keep unknown artifacts downloadable and block ambiguous joins. Verify older snapshots after a plugin update without reinterpreting them under new defaults.
- [ ] Show units, uncertainty and row provenance. Join properties only with explicit unambiguous identity. Keep serialized models opaque and unknown formats downloadable.
- [ ] Verify partial results, duplicate names, missing rows and passing a compatible committed artifact into a new draft.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): inspect typed job results and reuse compatible outputs`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.
