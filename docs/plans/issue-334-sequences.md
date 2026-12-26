# Issue 334 — Compose and save validated sequences of scientific tools

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [334](https://github.com/ManuelSe/Neistra/issues/334), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Build a visual pipeline editor with reusable scientific job stages](issue-297-pipelines.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Reuse job forms and artifact selectors for a saved sequence of stages. Validate compatible outputs, required roles, dependencies, versions and compute defaults. Review final and intermediate incorporation policies. Start with ordinary unscattered tool stages.

## Required verification

- [ ] Bind an earlier output to a compatible role or use a project snapshot. Resolve profile defaults and stage overrides without mutating saved profiles.
- [ ] Reject cycles, incompatible formats and stale tool versions. Reopen an editable sequence with explicit intermediate and final output policies.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-297-pipelines`
  after reconciling its base with released prerequisites.
- Pipeline graph, staged execution and template editor. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(pipelines): compose and save validated sequences of scientific tools`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k pipeline` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [pipeline evidence](issue-297-pipelines.md). Release checks and closeout remain open.
