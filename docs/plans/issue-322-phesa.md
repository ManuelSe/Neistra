# Issue 322 — Qualify ordered reference and candidate alignment with PheSA

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [322](https://github.com/ManuelSe/Neistra/issues/322), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #309, #314, #303.

## Essential outcome

Deliver PheSA as the first complete local workflow. Reference plus ordered candidates, readiness, aligned structures, partial failures, review and undo. Coordinate with Neistra #271, #277 and #279.

## Required verification

- [ ] Render alternative reference formats, ordered candidates and partial alignment results from role and frame metadata. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Install Descriptors, diagnose missing Java and run one edited SDF reference against three explicitly assigned candidates. Preserve order, hashes and originals.
- [ ] Link each score to the right candidate and show frame provenance for encoded references. Test cancellation, failed rows, restart and a single undo of the imported group.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): qualify ordered reference and candidate alignment with PheSA`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

The live Linux browser assigned four separate duplicate-title structures, reviewed generated settings, requested merged SDF, ran locally, downloaded results, incorporated three structures and undid once. Optional directory transfer was unavailable. Edited reference, per-record provenance, partial failure and cancellation evidence remain open.

Integrated review, release and closeout are pending.
