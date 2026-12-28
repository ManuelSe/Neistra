# Issue 294 — Run external scientific jobs independently and browse durable results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [294](https://github.com/ManuelSe/Neistra/issues/294), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Dispatch external jobs durably without blocking interactive work](issue-311-dispatch.md), [Keep external runs and their history independent of workspace inclusion](issue-312-monitoring.md), [Retain large job artifacts with verified streaming and archive recovery](issue-313-artifacts.md), [Add primary structure results as an undoable group per run](issue-314-incorporation.md), [Inspect typed job results and reuse compatible outputs](issue-315-typed-results.md), [Browse and compare scientific results independently of the job monitor](issue-316-results-browser.md).

## Essential outcome

Separate admission, external execution, retained results and optional incorporation. Keep current built-in job behavior unless explicitly changed.

## Required verification

- [ ] Use the shared Host API for lifecycle operations and negotiated result capabilities. Verify old jobs and retained results remain accessible when the active plugin changes or disappears.
- [ ] Prove exclusion and editing cannot cancel or retire submitted external work. Test restart, uncertain submissions, user cancellation and child tracking.
- [ ] Verify project results survive failed incorporation, archive restoration and environment removal. Exercise large artifacts and undo.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): run external scientific jobs independently and browse durable results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.
