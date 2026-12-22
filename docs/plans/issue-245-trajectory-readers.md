# Issue 245 — Read and validate OpenMM and other fixed-topology trajectories

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #245](https://github.com/ManuelSe/Neistra/issues/245) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #244.

## Essential acceptance

- Verify all four combinations with known coordinates, atom identities, bonds where available, box vectors, frame counts and independent reference samples. Include OpenMM output.
- Normalize to Å, distinguish recorded from inferred timing, and warn on uncertain DCD conventions. Test a known 1 nm distance as 10 Å. Reject truncated data, changing atom counts and incompatible pairs with actionable errors.
- Explain that equal counts cannot prove atom order. Never silently drop solvent, hydrogens, alternate locations or extra particles. Identify unsupported mappings.
- Prioritize GRO/XTC and PSF/DCD extensions, then evaluate TPR, TRR, Amber NetCDF, mmCIF and multi-model PDB where inexpensive. Publish a tested support matrix and specific deferrals.

## C2 — feat(trajectory): validate paired simulation files

Compare raw topology slots before any parser filtering. Test nonzero start and stride, >9 particles in compressed XTC, asymmetric coordinates, XTC half-grid plus rounding and DCD float32 precision. Publish the format matrix and packaging evidence. Extra formats are evaluation work, with individual deferrals for excessive cost.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/scientific/test_trajectory_readers.py
```

## Evidence

Planned at abab4035. No implementation or qualification claimed.
