# Issue 308 — Generate validated settings panels from schemas and workbench metadata

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [308](https://github.com/ManuelSe/Neistra/issues/308), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Browse installed tools and generate settings with explicit input roles](issue-293-tool-setup.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #306.

## Essential outcome

Render schemas, actual defaults, groups, conditional fields, structured settings providers, advanced options and field errors. Apply shared compute profiles, restrict host-controlled fields and validate in the selected runtime.

## Required verification

- [ ] Drive controls entirely from negotiated field and provider metadata. Exercise a changed schema with an unchanged client in #345. Preserve omitted versus explicitly null values. Reject unsupported required controls and keep scientific rules in the environment.
- [ ] Support nested models, lists, enums, mappings, exclusive alternatives, help, units and actual defaults including false and zero. Use BaseConfig ownership instead of name frequency.
- [ ] Block unsafe nested path overrides and missing required editors. Test server-side field errors and review hooks in the pinned environment.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-293-tool-setup`
  after reconciling its base with released prerequisites.
- Host subprocess client, Jobs forms and immutable bindings. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(tool-setup): generate validated settings panels from schemas and workbench metadata`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k host_adapter` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

The generated editor covers nested controls, typed maps, enum changes, explicit nulls and the difference between omission and a default. The two-version installation exercised validation, reset and review. Unsupported mandatory editors block review. General settings containing path separators are rejected, which may exclude valid scientific text.

Integrated review, release and closeout are pending.
