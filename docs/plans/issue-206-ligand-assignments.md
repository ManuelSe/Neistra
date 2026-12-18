# Issue 206 — Persistent assignments and active ligand

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #206](https://github.com/ManuelSe/Neistra/issues/206) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## B1 — Essential outcome and acceptance

Prerequisite — #203 and shared #204 identity design.

Own ordered disjoint assignments and active ID on the entry. Migrate single, stale and cleared states losslessly. Provide typed assign, activate, change and remove commands in Components and Ligand. Separate assigned roles and candidate classification. Assign activates immediately, switching an assigned molecule takes one action, single assignments need no chooser. Preserve active when removing another, otherwise select next resolved then previous and announce. Unresolved intent offers review or removal. Never auto-promote a candidate.

Validate deliberate unconventional, misclassified and multi-residue corrections against complete membership and covalent boundaries. Reject true polymer conversion. Test both files, independent entries, FMN and FAD from opposite controls, exact filtered targets, removal, stale state, history, exclusion and reopen. Exercise duplicate, archive remap and migration including pending atom provenance with #204. Multiple assignments are required.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_migrations.py tests/integration/test_ligand_archives.py tests/integration/test_ligand_designation.py tests/scientific/test_ligand_instances.py
corepack pnpm --dir apps/web test -- ligand-designation-controls ligand-app-owner
corepack pnpm exec playwright test tests/e2e/ligand-designation.spec.ts tests/e2e/ligand-designation-access.spec.ts
```

Expected commit — `feat(ligands): synchronize entry assignments and active choice`.

## Progress

Implemented together on the second feature branch after `7268a370`.
The shared migration, archive representation and both edit paths must
change atomically to preserve pending ownership. Focused identity, history,
migration and browser checks are recorded in [progress](../PROGRESS.md).
[Delivered in v0.47.0](issue-202-workspace-ligands.md#unit-b-release-evidence).
[Issue reply](https://github.com/ManuelSe/Neistra/issues/206#issuecomment-7846033423) and closure verified.
