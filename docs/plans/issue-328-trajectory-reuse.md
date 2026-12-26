# Issue 328 — Qualify trajectory reuse, frame processing and time-series results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [328](https://github.com/ManuelSe/Neistra/issues/328), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

MD analysis, frame extraction, centering, clustering and GaMD analysis. Reuse relevant work from Neistra #258. Track caddforge-md #1 and #2 for timing fidelity.

## Required verification

- [ ] Use producer-declared source actions, frame selections, units and time axes across analysis and processing tools. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Exercise trajectory-analysis, center-and-align, extract-frames, cluster-representative and gamd-analysis with prior-result bindings.
- [ ] Check topology mismatches, nonzero start times, replica selection and linked representative structures after archive restore.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify trajectory reuse, frame processing and time-series results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
