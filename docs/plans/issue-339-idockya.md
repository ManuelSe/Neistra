# Issue 339 — Qualify iDockYa native ligand assignment and pose review

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [339](https://github.com/ManuelSe/Neistra/issues/339), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Build a shared pose browser with exact receptor state links](issue-325-poses.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Expose independent receptor, native ligand and candidate roles with explicit identity. Probe the required Java runtime.

## Required verification

- [ ] Use this engine as a regression fixture for #325. Verify the same client path works from declared capabilities alone. Fix missing engine semantics in the producer and report the tested environment under #296.
- [ ] Reject missing native ligand or incompatible inputs. Test selection changes after assignment.
- [ ] Check manifest links and receptor state for a multi-pose result with duplicate ligand names.

Use recorded producer evidence if unavailable and identify the live target as unverified.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify iDockYa native ligand assignment and pose review`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local qualification

Pinned docking 603388a1. See [shared evidence](issue-325-poses.md).

The iDockYa probe recognized Java when provided. Upstream confirmed
one score per successful ligand with one pose. A later native run passed with OpenJDK 21.0.10
and pyocl-idor 0.8.3. Run `tests.support.host_pose_qualification` with
`--native-idockya` in the pinned profile. On the prepared 1STP benchmark
the probe preserved all 2,272 receptor atoms, used a separate native
ligand, and supplied two copies of the same biotin under different IDs.
It rejected missing native input and duplicate candidate titles. The two
distinct rank-one poses matched source IDs and record positions, had
finite scores equal to each corresponding best score, and referenced
the original SDF digest. Each preview contained 2,288 atoms with no
warnings. No physical unit or accuracy is inferred from a score.

This supersedes the Java readiness fixture for native execution. An earlier
cropped receptor with missing hydrogens failed despite a ready runtime.
The worker reported overall failure without identifying the individual
exceptions. Chromium also checked independent assignment with four identically
named workspace entries. Changing every pending source after assignment
left the three reviewed entry and artifact identities unchanged. Review
was disabled until the native ligand had been assigned.
Release checks and publication remain open.
