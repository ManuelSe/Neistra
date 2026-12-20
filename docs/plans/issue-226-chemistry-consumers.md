# Issue [226](https://github.com/ManuelSe/Neistra/issues/226) — Use shared chemistry in interaction analysis, preparation, minimization and export

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

Use the same underlying interpretation throughout Neistra. Apply validation according to what a particular operation actually needs.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Inventory existing chemistry consumers. Keep viewing, selection, assignment and drafting available on imperfect structures. Remove redundant whole-molecule refusals where a local result is supported.
- Analyze contacts using the real bound structure, actual H positions and coordination. Keep true covalent exclusions. Never let a virtual cap become a donor, acceptor or clash participant. Retain independent supported contacts and expose local uncertainty. Recheck #208 and the PN0 interaction cases after editing.
- For preparation and minimization, automatically resolve supported missing facts, validate required parameters and provide actionable diagnostics if a calculation remains invalid. Preserve undo and explicit intent. Do not silently pass an isolated ligand into a bound calculation.
- For export, preserve original downloads and archive round trips. Use interpreted chemistry where the requested format supports it and disclose losses or remaining blockers. Keep workspace and project scopes from #203.
- Document the same validation policy for future docking and dynamics without adding those engines here. Keep #86 and #101 as separate force-field work. Test successful recovery and justified refusals for every existing consumer.

## C6 — Interaction perception, preparation, strict and quick minimization, parameter cache, jobs and exporters

Trace inputs and errors per operation. Test resolved missing facts, parameter refusal and correction, no cap leakage, N2 coordination, Ser304 contacts, exclusions and export losses.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
.venv/bin/uv run pytest tests/scientific/{test_interactions,test_prepared_interactions,test_minimization,test_quick_minimization}.py tests/integration/{test_minimization_apply,test_import_export,test_ligand_workspace_scope}.py
corepack pnpm exec playwright test interactions quick-minimization selection-minimization export-archive
```

Expected commit `feat(chemistry): validate bound calculations and export per operation`. Revert dependent checkpoints first.

## Evidence

C6 covers D-296. Interactions retain the PN0 coordination and Ser304
controls. Strict and quick minimization check bound inputs and historical
policy. Seven structure writers exercise interpreted chemistry and losses.
The focused Python rerun passed 333 checks. The browser selection passed
36 cases with five existing exclusions and one marker framing failure.
The same nine pixels reproduced at v0.48.0. With a closer fixture camera
the original threshold passed in both profiles (102 and 166 pixels).
A local warm median of three PN0 automatic edits was 215 ms. This timing
is diagnostic only. The final qualification results appear below.

Lossy structure writers cannot guarantee native chemistry or history
round trips. Force field extensions #86 and #101 remain separate.

## Release

[Closed with verification](https://github.com/ManuelSe/Neistra/issues/226#issuecomment-7880065237)
in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) through
[PR #228](https://github.com/ManuelSe/Neistra/pull/228).
Both 43-step runs passed. See the [integrated results](issue-220-working-chemistry.md#release-verification)
for compatibility and limitations.
