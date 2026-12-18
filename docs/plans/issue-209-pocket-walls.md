# Issue 209 — Inspect ligand-facing receptor walls

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #209](https://github.com/ManuelSe/Neistra/issues/209) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## B3 — Essential outcome and acceptance

Prerequisite — #203, #206, #204.

Prefer an eligible explicit ligand selection, otherwise the active ligand. Show seed, alternatives, receptor and adjustable radius in Å. Require a choice for ambiguous receptor. Capture exact seeds until explicit recapture. Exclude ligand atoms from receptor computation even in one entry. Distinguish other surfaces and explain unavailable or empty sites. Preserve ordinary receptor and fragment surfaces.

Trace capture, geometry and cropping through final rendering. Compare independent wall distances, facing and coverage at multiple radii on a recessed control, prepared 3TDA and both shared inputs. Triangle counts alone cannot pass. Inspect actual browser views from multiple angles, concurrent surfaces, same and separate entries, recapture, coordinate changes, exclusion, reinclusion and reload. No closed voids, site discovery or volume estimates.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_pocket_surfaces.py tests/integration/test_selection_surfaces.py
corepack pnpm --dir apps/web test -- pocket-inputs pocket-surface-geometry
corepack pnpm exec playwright test tests/e2e/pocket-surfaces.spec.ts tests/e2e/surface-passive-picking.spec.ts
```

Expected commit — `feat(surfaces): expose internal pocket walls around captured ligands`.

## Progress

Implemented the lining profile alongside the saved proximity profile.
Checked the prepared fixture and both private inputs at three radii.
The browser installed 8,135 lining triangles for PN0 and 6,494 for
each FMN at 5 Å, matching the independently sampled geometry runs.
All three were inspected from two angles before and after temporary
isolation. See [limitations](../SCIENTIFIC_LIMITATIONS.md) and
[controls](../SURFACES.md). [Delivered in v0.47.0](issue-202-workspace-ligands.md#unit-b-release-evidence).
[Issue reply](https://github.com/ManuelSe/Neistra/issues/209#issuecomment-7846038414) and closure verified.
