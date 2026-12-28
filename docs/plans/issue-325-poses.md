# Issue 325 — Build a shared pose browser with exact receptor state links

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [325](https://github.com/ManuelSe/Neistra/issues/325), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #315. Required children — [Qualify GNINA docking and score-only output](issue-337-gnina.md), [Qualify UniDock screening and flexible receptor results](issue-338-unidock.md), [Qualify iDockYa native ligand assignment and pose review](issue-339-idockya.md).

## Essential outcome

Docking pose browser with manifest and flexible receptor identity. Qualify GNINA, UniDock and iDockYa individually, including empty results and bounded imports.

## Required verification

- [ ] Use a pose collection capability for search regions, ranked selection, record indices and coupled receptor states. Keep engine-specific interpretation in the producer. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Assign receptor, ligands and optional references independently. Support a reviewed search box from workspace coordinates with explicit units where applicable.
- [ ] Use exact manifest record indices and engine ranking semantics. Test best per ligand, selected poses, zero poses and a large screen without flooding the entry list.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): build a shared pose browser with exact receptor state links`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

### Local table qualification

Tested declared ranking direction, precision, missing scores, failed rows,
empty results, duplicate IDs and selection of absolute rows across pages.
A 20,000-row synthetic smoke check selected the last row first as expected.
Keep #325 open. Core 7d83e39f declares receptor policies but these installed
results have no verified coupled receptor-state manifest. Do not import a
pose as an independent primary structure or infer receptor state by index.
Await idorsia/caddforge-docking#1 and upstream record associations.

### Paired result checkpoint

Superseding the availability note above, Docking 603388a13601834b294e8ba085035c4442555d11
exposes an explicit pose CSV, SDF ports and receptor-state ZIP. The installed
Host command fixture in tests/support/host_pose_qualification.py ran on
Linux x86-64 with Python 3.12 and environment digest
4ff4b87689aca23e938588347fcd5919904783aca53d810e10005f2345b0f0bd.

- #337 verified two GNINA fixture poses, separate score directions and
  score-only success through submission, retention and resolution.
- #338 verified unavailable UniDock commands, GPU and preparation tools.
  No GPU execution. Synthetic flexible pairs used distinct receptor bytes.
- #339 verified a separate native role and Java readiness using a command
  fixture. The producer returns one score and one pose per successful
  ligand. The [native probe](issue-339-idockya.md) subsequently passed. All three tools rejected
  duplicate uploaded SDF titles. Workspace pose exports assign opaque
  title IDs on private copies and retain exact entry provenance.

Verified bounded preview, static deduplication, selective paired import,
one undo and archive restore using synthetic projects. Corrupt digests,
unsafe ZIP members, ambiguous identities, duplicate positions, different
frames and missing ranks disable pairing. PDBQT receptor pairs remain
download-only. Coordinate-box entry uses producer settings. Typed workspace
selection to box conversion and live engine qualification remain open.

The workspace calculator now shows midpoint and full lengths in Å for one
static entry with explicit per-face padding and receptor frame confirmation.
The producer declares box semantics in prose. Transfer stays manual.
Focused tests cover stale projections, asymmetric bounds, planar coordinates
with zero padding, invalid values and changes after confirmation.
