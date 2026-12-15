# Issue 203 — Inclusion across workspace operations

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #203](https://github.com/ManuelSe/Neistra/issues/203) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## A1 — Essential outcome and acceptance

Prerequisite — C0.

Separate row management from explicit molecular selection. Keep rename, organization, deletion, inclusion, duplicate, original downloads and archives. The owner also keeps All and Selected exports and project-wide descriptor filtering. Isolate filter demand from inspector and viewer admission. Visible export requires inclusion. No other excluded molecular source is authorized.

Audit API reads, commands and background publication alongside App state, projection loading, picking, components, sequence, selection tools, ligands, property demand, measurements, geometry, styling, editing, jobs, minimization, interactions, surfaces and indirect dependencies. Check every source, including fixed context and captured seeds. Prune transient selections, previews and stale picks immediately. Suspend saved dependent displays with a reason and recovery. Never redirect pending work. Keep assignments, settings, history and saved definitions recoverable.

Compare overlapping A/B plus distant C with A/C alone after exclusion of active B. Include pending work and exclude/reinclude races, excluded inspection beside a valid target, direct commands, empty workspace, reopen, hidden hydrogen chemistry and both approved project exceptions. Verify no excluded projection fetch or cached hit.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_selection_visibility.py tests/integration/test_selection_edits.py tests/integration/test_interactions.py tests/integration/test_pocket_surfaces.py tests/integration/test_archive_roundtrip.py
corepack pnpm --dir apps/web test -- selection-expansion interaction-target pocket-inputs ligand-designation-controls
corepack pnpm exec playwright test tests/e2e/synchronized-selection.spec.ts tests/e2e/selection-tools-operations.spec.ts tests/e2e/entry-filters.spec.ts
```

Expected commit — `fix(workspace): restrict molecular operations to included entries`.

## Progress

C0 planned against `1f177d06`. Implementation and verification pending.
