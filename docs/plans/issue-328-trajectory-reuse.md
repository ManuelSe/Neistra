# Issue 328 — Qualify trajectory reuse, frame processing and time-series results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [328](https://github.com/ManuelSe/Neistra/issues/328), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

MD analysis, frame extraction, centering, clustering and GaMD analysis. Reuse relevant work from Neistra #258. Track caddforge-md #1 and #2 for timing fidelity.

## Required verification

- [ ] Use producer-declared source actions, frame selections, units and time axes across analysis and processing tools. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Exercise trajectory-analysis, center-and-align, extract-frames, cluster-representative and gamd-analysis with prior-result bindings.
- [ ] Check topology mismatches, nonzero start times, replica selection and linked representative structures after archive restore.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify trajectory reuse, frame processing and time-series results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local qualification

Installed MD tree at 949241d179e80e5327593af230d16eb06963508a,
tested via identical sources from 30184ac5f6248cad1d1212de43f337320567e68a.
Wheel SHA-256 045d2e5c8cdb2b188b9fbe32fd80d2a5e0b5ac1aa18cbb1a2ea26a390ea96a2c.
See `tests/support/host_structure_qualification.py`.

Synthetic PDB pairs retained atoms 0 and 2 in order. XTC preserved
12.5, 12.75 and 13.5 ps and steps 100, 120 and 140. DCD preserved 2.5,
3 and 3.5 ps and steps 1250, 1500 and 1750. Attachment cases covered
confirmation, cancellation, archive restore and undo. Simulation, PRMTOP,
replica selection and live analysis chains remain unverified.
Center-and-align outputs passed through the pair resolver. Draft checks
reject mixed uploads and retained outputs or different runs. Frame extraction,
clustering and biased trajectory analysis remain open.
Release checks and publication remain open.

## Integration status

MD #11 at 2280c6ae4efd281571a47bc29fa01c7f85ef2f01 merged as
a1b79852d7fa04a89800f1c7315b768cf55552aa. Local wheel SHA-256
`9448cb30210be6b1ddde875a44e39fa9d1c1d56994dc71d8ef20c2f2d41fc398`.
Installed environment digest
`00c4286e821235185c241a93f92f430cf5e427a99b64bd826095713ade4830f0`.

`tests/support/host_frame_qualification.py` selected source frames 1 and 2,
atoms 0 and 2 and the final 0.8 ps for both synthetic inputs. Verified the
selection against every original coordinate, native time and step before
attachment to the shared player. Representative rank 1 had population two.
Verified its ZIP member and digest, matching frame 1. The same PDB bytes
occurred at different source times. Preserve provenance per run.
Representative archives remain downloadable. Interactive member selection,
replica review and live biased analysis still require qualification.

## Representative preview

Runs now checks the indexed PDB bundle and mapping on demand. Each rank
has one member and original frame, a positive population and its own clock.
Population ties are allowed. Rank 1 must match the primary PDB exactly.
Do not infer a link from matching coordinates. Inspect any rank independently
of the existing primary-copy action. Raw downloads remain available on error.

The installed DCD and XTC probe verified rank 1. Tests with two equal
populations, identical coordinates, distinct clocks and reversed time order
passed through two receipt restores. The 66-case focused run included
malformed identifiers, archive contents, clocks, atom counts and digests.
Chromium displayed the second rank after restore and preserved it when
primary import was cancelled. The original trajectory is not a portable
receipt dependency. Labels report producer metadata. No source navigation,
verification against missing source bytes or import of secondary ranks.

### Lifecycle checks

Reanalysis of an issued toy GaMD manifest accepted the completed replica
and returned diagnostics only. It rejected failed, missing, duplicate,
negative and empty selections and implicit use of the partial ensemble.
The recorded OpenBPMD trajectory retained original frames 0 and 2 at
0.4 and 1.2 ps within float32 precision after extraction. The analysis
table reported 0.0004 and 0.0012 ns within binary64 roundoff.
