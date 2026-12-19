# Issue [222](https://github.com/ManuelSe/Neistra/issues/222) — Retain validated ligand chemistry and user corrections through structural edits

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

Changing a substituent should preserve useful chemistry for the remainder of the molecule when the exact reference no longer matches.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Map unchanged atoms and bonds by stable identity. Retain supported bond orders, charges, aromatic systems and stereo. Reassess the edited neighborhood, expanding through resonance, conjugation, ring and stereochemical dependencies as needed.
- Preserve ligand identity and active membership per #204 and #206. Cover additions, replacement, deletion, splits, mergers and multiple assignments. Never silently restore a removed bond or transfer chemistry to an unrelated atom.
- Persist explicit corrections across later edits, undo/redo, duplication, save, reopen and archive remapping. Specify older project compatibility and migration requirements. Preserve original uploads.
- Retire dependent results when evidence, overrides or membership change. Preview and cancellation must leave committed chemistry intact.
- For PN0 H181→C, show which unchanged facts survive the loss of the whole-reference match. Include edits that really do invalidate an aromatic system or stereochemical assignment. Verify reversal and replay.

## C2 — Molecular metadata, assignments, edit workers, project service, database and archives

Exercise same-value pin, explicit unknown, reset, deletion and recreation, ring and stereo invalidation, duplication, history and forged archives. Compare preview with publication and race a stale request.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
.venv/bin/uv run pytest tests/scientific/test_assignment_reconciliation.py tests/integration/{test_ligand_assignments,test_assignment_archives,test_edit_execution,test_archive_roundtrip}.py
corepack pnpm exec playwright test ligand-edit-continuity
```

Expected commit `feat(editing): preserve chemical decisions across structural edits`. Revert dependent checkpoints first.

## Evidence

C0 at 711e1943 records scope only. Implementation and qualification pending.
