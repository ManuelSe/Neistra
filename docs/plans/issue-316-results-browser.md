# Issue 316 — Browse and compare scientific results independently of the job monitor

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [316](https://github.com/ManuelSe/Neistra/issues/316), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #315.

## Essential outcome

Add a dedicated project results browser for cross-run browsing, filtering and comparison, linked to jobs, inputs, files, viewer selections and selective incorporation.

## Required verification

- [ ] Filter by tool, date and inputs. Compare compatible measurements across runs and explain incompatible units or methods.
- [ ] Select rows to locate exact entries, inspect provenance or incorporate selected records. Check empty, partial, large and restored result collections.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): browse and compare scientific results independently of the job monitor`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.
