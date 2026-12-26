# Issue 314 — Add primary structure results as an undoable group per run

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [314](https://github.com/ManuelSe/Neistra/issues/314), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #313.

## Essential outcome

Add undoable, idempotent grouped incorporation. Allow automatic small primary results, manual selection, stale-project review and deliberate reimport after undo.

## Required verification

- [ ] Use stable artifact and record identities. Import small eligible results into a collapsed named group linked to inputs. Require review for changed projects, ambiguous mappings or large output sets.
- [ ] Exercise duplicate delivery, failed parsing, undo and restart. Refresh must not recreate an undone group. Keep the successful run available for deliberate reimport.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): add primary structure results as an undoable group per run`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

The browser imported three aligned structures into a group, undid once and retained downloads. Only explicit primary SDF evidence enables import. Revision checks and stable run, output, content and record identities protect replay. Manual selection only. Automatic incorporation and group collapse remain open.

Integrated review, release and closeout are pending.
