# Issue 312 — Keep external runs and their history independent of workspace inclusion

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [312](https://github.com/ManuelSe/Neistra/issues/312), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #311.

## Essential outcome

Integrate project monitor, logs, warnings, provenance, progress and child status. After submission, hiding, excluding or editing inputs must never retire or cancel external jobs. Keep immutable inputs and accessible results. Require explicit handling of active jobs before project deletion. Reattach to Slurm after restart. Avoid resubmitting uncertain jobs.

## Required verification

- [ ] Test queued and running jobs through hide, exclude, reinclude, edit and browser close. Confirm unchanged input hashes, result access and unaffected built-in retirement behavior.
- [ ] Show ordered logs, stage, heartbeat and child status. Test explicit cancellation, project deletion prompts and recovery after a disconnected monitor.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): keep external runs and their history independent of workspace inclusion`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

The Runs page shows the observed status, last refresh, bounded log excerpts, settings and downloads. Workspace changes after admission leave the journal untouched. The pinned producer does not expose heartbeat or child status. Project removal and explicit disconnected recovery need further qualification.

Integrated review, release and closeout are pending.

### Scheduled runs checkpoint

The [integrated checks](issue-321-slurm-lifecycle.md#integration-status)
cover pack use, operator authorization, monitor updates, restart and
cancellation on a simulated scheduler. Public package qualification and
release review remain open.
