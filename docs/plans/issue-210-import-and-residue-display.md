# Issue 210 — Lines and complete residue inspection

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #210](https://github.com/ManuelSe/Neistra/issues/210) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## A2 — Essential outcome and acceptance

Prerequisite — #203.

Change fresh import defaults in viewer state for every structure type. Render Lines with all available bonds and visible isolated atoms, including waters, ions, hydrogens and cofactors. Preserve alternative styles, saved views and scenes. Expand by adjustable inclusive 5 Å with Complete residues selected, retain seeds and include the rest of each matching residue beyond the cutoff. Explain included scope.

Extend passive hover and selected outlines using current eligible canonical atoms and internal bonds in residue mode. Show side chains on cartoon, honor visibility and isolation, exclude unrelated bonds and stale geometry, clear without styling changes. Test both complete inputs, standalone protein, small molecule, solvent and singleton ions, exact cutoff, nearby excluded entry, Lines and cartoon, style changes, reload and large viewer responsiveness. General marker redesign remains with #171.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_viewer_state.py tests/integration/test_selection_visibility.py
corepack pnpm --dir apps/web test -- selection-expansion residue-outlines viewer-adapter
corepack pnpm exec playwright test tests/e2e/cartoon-residue-outlines.spec.ts tests/e2e/viewer-hover.spec.ts tests/e2e/selection-tools-operations.spec.ts
```

Expected commit — `feat(viewer): show all imported atoms and preview residue bonds`.

## Progress

C0 planned against `1f177d06`. Implementation and verification pending.
