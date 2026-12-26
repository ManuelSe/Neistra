# Issue 311 — Dispatch external jobs durably without blocking interactive work

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [311](https://github.com/ManuelSe/Neistra/issues/311), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #310, #306.

## Essential outcome

Provide separate local execution capacity, durable submission correlation, environment pinning, process-tree cancellation and restart reconciliation. Preserve existing interactive job responsiveness.

## Required verification

- [ ] Dispatch via the pinned Host API process in #306. Persist protocol, descriptor, environment, effective configuration and immutable binding snapshots. Verify environment update during execution and reconciliation after a lost acknowledgement.
- [ ] Persist a submission key before launch, then correlate the registry ID and environment digest. Separate monitoring from the single built-in worker slot and ordinary timeout policy.
- [ ] Exercise crashes on both sides of acknowledgement, controlled process-tree cancellation and concurrent minimization. Never retry an uncertain dispatch blindly.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): dispatch external jobs durably without blocking interactive work`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

An installation journal and producer key survive restart independently of the built-in worker. Pinning occurs during revision-guarded admission. Twelve simulated integration cases cover writes, activation, cancellation and recovery. After uncertain delivery the producer accepts only an identical request. Without a lookup-only capability, cancellation before receipt may briefly start work during reconciliation. Live process-tree and concurrent minimization checks remain open.

Integrated review, release and closeout are pending.
