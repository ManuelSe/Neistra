# Issue 207 — Current properties and drawings

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #207](https://github.com/ManuelSe/Neistra/issues/207) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## C2 — Essential outcome and acceptance

Prerequisite — #204, #205, #206.

Refresh the panel and candidate drawings on committed edits, activation, undo and redo. Cancel and previews preserve current values with no new calculation. Guard responses and caches against entry, instance, membership, source, policy and visit changes. Clear obsolete values immediately. Show short per-row reasons and disclose advanced evidence. Preserve independent valid rows.

Predeclare values, tolerance and availability for all 14 rows on each of three cofactors in each input. Recover supported descriptors beyond counts. Verify recognizable current drawings atom by atom with explicit partial or reference attribution and no invented stereo or orders. Check browser ethanol substitution, charge and order edits, reordered FMN–FAD–FMN responses, preview request counts, cancel, exclusion and reopen without reselection. No interaction diagram (#153).

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/scientific/test_ligand_properties.py tests/integration/test_ligand_property_lifecycle.py
corepack pnpm --dir apps/web test -- ligand-properties ligand-information-publications
corepack pnpm exec playwright test tests/e2e/ligand-properties.spec.ts tests/e2e/ligand-information-lifecycle.spec.ts tests/e2e/ligand-editing.spec.ts
```

Expected commit — `feat(ligands): refresh committed properties and depictions`.

## Progress

C2 uses the existing committed-input lifecycle with the C1 evidence,
short reasons for unavailable rows and visible current or fragment
attribution. Both supplied inputs passed the delayed FMN–FAD–FMN test
on desktop and mobile. All 14 displayed values and the mapped drawings
matched each current target, including the fragment on reload.
The new ethanol browser case checks charge and bond edits, history,
preview demand, cancel and reopen.

Delivered in [v0.48.0](issue-202-workspace-ligands.md#unit-c-release-evidence)
via [PR #218](https://github.com/ManuelSe/Neistra/pull/218) at `7806a60d`.
[Verified closure](https://github.com/ManuelSe/Neistra/issues/207#issuecomment-7862197235).
