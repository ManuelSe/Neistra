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

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local evidence

Linux x86-64, Python 3.12.16, Core ef911612 and Data Science a8653629.
Run tests.support.host_table_qualification against the installed interpreter
and environment digest. Check distribution and scatter outputs, filtered
source rows, invalid data, restart and downloaded reports. In Chromium,
table-host.spec.ts uploaded eight values to an empty project, ran
distribution diagnostics, reopened and plotted the retained quantiles.
Headers are suggestions. Only entry summaries can currently be exported.
No interactive HTML is executed. Published qualification remains open.
