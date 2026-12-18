# Issue 204 — Continuity through separate edit commands

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #204](https://github.com/ManuelSe/Neistra/issues/204) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## B2 — Essential outcome and acceptance

Prerequisite — #206 storage and shared identity design.

Reconcile every assignment and its active choice atomically with edits. Carry trusted creation intent from both edit paths through history. A detached addition stays outside until an unambiguous anchored bond commits. Never infer growth from numbering alone. Keep logical identity through temporary invalid chemistry. Explain ambiguous splits, joins of existing molecules, external attachment or removal and offer undo, review or reassignment without using obsolete atoms.

Through core and UI import explicit-H ethanol, designate it, delete carbon-bound H, add free F and bond it. Assert exact membership and property inputs after every step, undo across attachment, redo, reload and archive. Cover element, charge, order, hydrogen and non-growth edits, unaffected assignments, complete deletion, split, preexisting fragments and true external bond. Preserve source bytes.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_ligand_edits.py tests/integration/test_ligand_archives.py tests/scientific/test_ligand_instances.py
corepack pnpm --dir apps/web test -- ligand-editor ligand-designation-controls
corepack pnpm exec playwright test tests/e2e/ligand-editing.spec.ts tests/e2e/ligand-designation.spec.ts
```

Expected commit — `fix(ligands): reconcile deliberate growth through edits`.

## Progress

Implemented together on the second feature branch after `7268a370`.
The shared migration, archive representation and both edit paths must
change atomically to preserve pending ownership. Focused identity, history,
migration and browser checks are recorded in [progress](../PROGRESS.md).
[Delivered in v0.47.0](issue-202-workspace-ligands.md#unit-b-release-evidence).
[Issue reply](https://github.com/ManuelSe/Neistra/issues/204#issuecomment-7846035598) and closure verified.
