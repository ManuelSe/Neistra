# Issue 293 — Browse installed tools and generate settings with explicit input roles

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [293](https://github.com/ManuelSe/Neistra/issues/293), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Discover installed tools through one allowlisted CADDForge adapter](issue-306-discovery.md), [Add searchable Tools and Runs views with recoverable job drafts](issue-307-job-drafts.md), [Generate validated settings panels from schemas and workbench metadata](issue-308-settings.md), [Assign references, candidates and other input roles explicitly](issue-309-input-roles.md), [Bind reviewed molecular snapshots and managed nonstructural inputs](issue-310-snapshots.md).

## Essential outcome

Use Jobs as the entry point. Build native forms from the installed tool contract with reviewable inputs and producer-owned scientific validation.

## Required verification

- [ ] Derive available workflows and supported operations from #306. Verify partial support and actionable blockers without tool-specific forms or mandatory GUI installation. Include #345 in acceptance.
- [ ] Test rich and basic descriptors, conditional fields, conflicting choices and recovery of drafts.
- [ ] Verify reference and candidates remain distinct after selection changes. Verify table-only submissions and immutable structure bindings.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-293-tool-setup`
  after reconciling its base with released prerequisites.
- Host subprocess client, Jobs forms and immutable bindings. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(tool-setup): browse installed tools and generate settings with explicit input roles`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k host_adapter` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.
