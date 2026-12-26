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

Intake only. Implementation, validation, review, publication and closeout pending.

### Local table qualification

Tested declared ranking direction, precision, missing scores, failed rows,
empty results, duplicate IDs and selection of absolute rows across pages.
A 20,000-row synthetic smoke check selected the last row first as expected.
Keep #325 open. Core 7d83e39f declares receptor policies but these installed
results have no verified coupled receptor-state manifest. Do not import a
pose as an independent primary structure or infer receptor state by index.
Await idorsia/caddforge-docking#1 and upstream record associations.
