# Issue 345 — Prove a running Neistra accepts an unknown tool and its upgrade without a release

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [345](https://github.com/ManuelSe/Neistra/issues/345), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Make this the integration acceptance test for #290, #306 and #296. Use the protocol scenarios in idorsia/caddforge-core#10 with a trusted disposable environment. Keep the same Neistra build, configuration, API process and open browser session throughout. Only the environment adapter may restart.

## Required verification

- [ ] Start without the fixture tool. Add a previously unseen plugin through an authorized environment update. Refresh the catalog without editing a tool list, rebuilding, reloading the page or restarting Neistra.
- [ ] Find the tool, assign ordered workspace inputs, inspect generated defaults, correct a validation error, run locally, follow logs and progress, inspect linked results and undo incorporation.
- [ ] Save a draft and leave a job active. Update the environment with a changed default, enum, optional role, new output and removed setting. Verify new forms and results, stale review rejection, explicit draft reconciliation and original environment pinning for the live job. Reopen historical results after the switch.
- [ ] Verify a missing required editor, unsupported protocol, broken plugin and ambiguous result identity have bounded, actionable outcomes. Other compatible tools remain usable. Test rollback.
- [ ] Automate in integration CI with lightweight installed fixtures. Record the unchanged client build, process identity, environment digests and protocol versions. No fixture names in production code.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): prove a running Neistra accepts an unknown tool and its upgrade without a release`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
