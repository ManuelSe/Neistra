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

C2 follows 112b9cd8. The [format matrix](../FORMAT_MATRIX.md#fixed-topology-trajectory-adapter-245)
records paired support, framing limits, missing evidence and deferred
extensions. OpenMM 8.4 generated compressed XTC and DCD with a nonzero
start, known 1 nm distance and triclinic cell. The independent analytic
positions and Amber topology checks passed across both pairs. All 59
trajectory and namespace tests passed, including native decoder loss,
non-finite positions and malformed framing. Ruff and mypy passed for
the adapter, aliases, tests and fixtures. The locked Python environment
reconciled without changing any existing package version. Actual project
operations, standalone installation and large-file checks remain pending.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #245 closeout](https://github.com/ManuelSe/Neistra/issues/245#issuecomment-8010797380) was verified.
