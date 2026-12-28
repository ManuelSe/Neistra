# Issue 338 — Qualify UniDock screening and flexible receptor results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [338](https://github.com/ManuelSe/Neistra/issues/338), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Build a shared pose browser with exact receptor state links](issue-325-poses.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Use an available GPU target and review a reference ligand or explicit search region before dispatch.

## Required verification

- [ ] Use this engine as a regression fixture for #325. Verify the same client path works from declared capabilities alone. Fix missing engine semantics in the producer and report the tested environment under #296.
- [ ] Verify engine and GPU readiness and preserve input order across batches.
- [ ] Check flexible receptor association, empty candidates and bounded best-pose incorporation on a large screen.

Use recorded producer evidence if unavailable and identify the live target as unverified.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify UniDock screening and flexible receptor results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local qualification

Pinned docking 603388a1. See [shared evidence](issue-325-poses.md).

The UniDock probe reported unavailable tooling. Paired receptor
archive and selective import tests use fixtures. Live GPU screening is untested.
Release checks and publication remain open.
