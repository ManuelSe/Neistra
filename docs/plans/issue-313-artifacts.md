# Issue 313 — Retain large job artifacts with verified streaming and archive recovery

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [313](https://github.com/ManuelSe/Neistra/issues/313), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Stream verified result files into owned storage. Cover retention, quotas, removal, archive export and restore. Keep job success distinct from import success.

## Required verification

- [ ] Stream from owned run roots with bounded memory, verified size and hash. Reject path escapes, enforce quota and retain actionable diagnostics on partial transfer.
- [ ] Retry interrupted adoption without duplicate files. Verify archive round trip and cleanup without removing referenced originals.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): retain large job artifacts with verified streaming and archive recovery`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

Verified content-addressed downloads use bounded chunks and a per-run retention allowance. Interrupted transfers can reuse verified content. Security tests include corrupt data, path escapes and a 16 MiB streamed response. Portable archive recovery and lifecycle cleanup remain open.

Integrated review, release and closeout are pending.

### Offline maintenance

Stop the API and select the same store settings used by the application.
Run `python -m neistra_api.host_retention --project UUID --run HEX` with the
real project and terminal run identifiers. Inspect the dry run. To remove
only confirmed unshared files, repeat with `--confirm SHA256` using the
reported confirmation digest. Changed evidence invalidates approval.
Retained receipts mark removed files unavailable. Imported structures and
files referenced elsewhere remain protected. The command requires POSIX.
