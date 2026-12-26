# Issue 323 — Qualify table-only inputs and plot previews with CSV workflows

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [323](https://github.com/ManuelSe/Neistra/issues/323), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #310.

## Essential outcome

CSV Scatter and distribution diagnostics with zero molecular entries, table snapshots and plot previews.

## Required verification

- [ ] Generate column selection and plot previews from table descriptors with no structure requirement. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Choose a managed CSV or exported entry properties and validate columns before submission. Support projects without molecular entries.
- [ ] Inspect plots and diagnostics after reload. Test missing columns, malformed data and safe downloads.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify table-only inputs and plot previews with CSV workflows`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
