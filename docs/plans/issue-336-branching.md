# Issue 336 — Edit branching pipelines visually and share reusable templates

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [336](https://github.com/ManuelSe/Neistra/issues/336), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Build a visual pipeline editor with reusable scientific job stages](issue-297-pipelines.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #335.

## Essential outcome

Add shareable templates, validated import/export and a simple visual node editor with typed ports and branching. Treat general scatter/reduce and built-in stages as dependent on durable engine support. Coordinate with Neistra #127 without expanding that issue's scope.

## Required verification

- [ ] Open the normal movable settings panel from each node. Show typed connections, validation, stage status and intermediate results with keyboard alternatives.
- [ ] Round-trip a template without credentials or machine-specific paths. Gate built-ins and scatter/reduce independently from ordinary tools and reject unsupported imports.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-297-pipelines`
  after reconciling its base with released prerequisites.
- Pipeline graph, staged execution and template editor. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(pipelines): edit branching pipelines visually and share reusable templates`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k pipeline` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [pipeline evidence](issue-297-pipelines.md). Release checks and closeout remain open.

The [execution checkpoint](issue-335-pipeline-runs.md#integration-status)
adds a frozen stage list in Runs with keyboard selection, incoming links,
child state and stage-qualified output downloads.
