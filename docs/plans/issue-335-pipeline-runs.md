# Issue 335 — Monitor durable pipeline parents and recover individual stages

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [335](https://github.com/ManuelSe/Neistra/issues/335), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Build a visual pipeline editor with reusable scientific job stages](issue-297-pipelines.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #334.

## Essential outcome

Submit through CADDForge's durable pipeline parent. Show stage progress, logs, failures, cancellation and reviewed recovery. Test a two-tool pipeline with real output bindings and no duplicate execution.

## Required verification

- [ ] Use native pipeline submission and preserve parent ownership, child provenance and checksums. Monitoring timeouts must leave scientific work recoverable.
- [ ] Test cancellation, restart between stages, uncertain acknowledgement and reviewed resume with a completed stage reused.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-297-pipelines`
  after reconciling its base with released prerequisites.
- Pipeline graph, staged execution and template editor. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(pipelines): monitor durable pipeline parents and recover individual stages`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k pipeline` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Integration status

Local checkpoint on `feat/issue-297-pipelines`, base `b1e7ac24`.
Core 0.28.0 at `040ad69e520467031789d1b629f21405bce3b36b` ran two
installed fixture tools with a file link on Python 3.12 Linux. Dropping
the submit response led to one lookup. After the API reopened, cancelling
the second stage kept the first five-byte output. The recovery plan
identified the first child for reuse and the second for retry. Dropping
the resume response led to observation of the new attempt. Exactly one
submission and one resume occurred. The first child and digest stayed
unchanged and the second file matched three copies of the first.

Regression tests include stale draft rejection, changed bytes and child
ownership, partial preparation, queued and uncertain recovery cancellation,
and a rejected recovery with a changed fingerprint. The UI test exercises
saved review, effective settings and single submission. The graph uses
one local compute target. Publication and integrated review remain open.
