# Issue 305 — Show readiness and actionable dependency failures for each target

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [305](https://github.com/ManuelSe/Neistra/issues/305), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Probe individual tools on their actual execution targets. Disable unavailable combinations with actionable reasons. Distinguish setup host requirements from compute-only requirements. Probe failures must not hide unrelated tools.

## Required verification

- [ ] Consume target reports from idorsia/caddforge-core#6 through #306. Invalidate on environment or target changes. Keep package and engine probe logic in CADDForge.
- [ ] Check planning and execution targets separately. Disable only the affected tool and target with a remedy or administrator guidance.
- [ ] Test missing Java, wrong engine version, probe timeout and unknown node capability without running computation on a login node.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): show readiness and actionable dependency failures for each target`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
