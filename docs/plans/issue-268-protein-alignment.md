# Issue 268 — Protein structure alignment and workspace Quick Align

Authorized within agreed scope; not individually reviewed.
The owner's explicit delivery request covers [ManuelSe/Neistra #268](https://github.com/ManuelSe/Neistra/issues/268)
and every required native child through verified release, replies and cleanup.
At intake all seven were open with no comments, nested children or blocking
edges. Engineering dependencies below are acyclic. Use one integration PR
because safe targeting, correspondence, publication and recovery depend on
one another. Keep each checkpoint independently tested and committed.

Use docs/plans/issue-268-protein-alignment.md on feat/issue-268-protein-alignment
in isolated worktree issue-268-protein-alignment from master
5ad28655b69e327572a0c51dd04ff40336398015. C0 validates local links and
`git diff --cached --check`, commits plans, progress and decision only,
then verifies the remote commit. All rows share this base and branch.
The [release record](#release-verification) covers the integrated delivery.

| Checkpoint | Child contract | Requires | Stage |
| --- | --- | --- | --- |
| C1 [#273](https://github.com/ManuelSe/Neistra/issues/273) | [Match observed protein residues](issue-273-sequence-correspondence.md) | None | Focused checks passed |
| C2 [#274](https://github.com/ManuelSe/Neistra/issues/274) | [Match folds and fit rigid complexes](issue-274-structural-correspondence.md) | #273 | Focused checks passed |
| C3 [#272](https://github.com/ManuelSe/Neistra/issues/272) | [Publish one reversible alignment batch](issue-272-alignment-batches.md) | #273, #274 | Local publication and API passed |
| C4 [#271](https://github.com/ManuelSe/Neistra/issues/271) | [Choose the workspace reference](issue-271-alignment-reference.md) | None | Controls and browser integration passed |
| C5 [#275](https://github.com/ManuelSe/Neistra/issues/275) | [Align all included proteins in one action](issue-275-quick-align.md) | #271, #272, #273, #274 | Desktop and mobile passed |
| C6 [#276](https://github.com/ManuelSe/Neistra/issues/276) | [Preview regional and manual fits](issue-276-regional-alignment.md) | #275 | Desktop and mobile passed |

## Integrated acceptance

Include complexes A and B and a third ambiguous protein C. Select a separate
ligand and exclude another protein. Align shows A and two mobiles. Quick
Align leaves everything unchanged on ambiguity and identifies C. Resolve
chains or explicitly narrow the batch. Verify B and C move as units on a
successful run while A, excluded entries and the separate ligand stay fixed.
Repeat with a pin. Preserve camera, selection, original bytes and warnings.
Clip, hide or filter without changing targets. Reopen, export and compare
coordinates, including PDB rounding. Check keyboard, touch, both themes,
320 CSS pixels, 200% zoom, busy and failure recovery. Keep Details and Undo
discreet. Verify preview with the 3D view available.

The child outcomes are essential. Support #127 and #270 through reusable
ordered mappings and settle the entry point discussed in #164. Leave these
issues open. Keep #269 separate and show Ligand Superposition only when
available. Acquisition, trajectory fitting, merging, moving separate ligands,
sequence redesign and deviation overlays are excluded by the parent.
No reduction in required outcomes or breaking compatibility is delegated.

## Compatibility and verification

Follow D-026, D-075, D-148, D-160 and D-268-ALIGN. Retain strict service and
old actions. Use server-owned artifacts and one command. Archive coordinates
and originals under existing rules. Local command history stays local.
Expect no migration. Recheck the schema and predecessor at release time.
Restore a matched store and artifact backup with its reader for rollback.

Run each linked check plus affected Ruff, mypy and web checks. At integration
and on the clean release candidate and exact merged commit follow DEVELOPMENT,
VERIFICATION and PERFORMANCE. Use isolated stores, ports, environments and
outputs. Run frozen uv and pnpm installs, Alembic roundtrip, `uv run ruff check .`,
`uv run mypy` with configured source roots, `uv run pytest` with locked
AmberTools and no native skips, `corepack pnpm` scripts test:dev, lint,
typecheck, test, build and e2e. Include desktop and mobile browser inventory,
existing exclusions only, portable cold campaigns, bounded resources, native
science, fixture digest requalification, production and version checks,
actual preceding readers both directions and suffixes, installer upgrade
and rollback. Keep strict timing separate. Review the full diff and obtain
all seven independent specialist agent verdicts on the same passing candidate
before application push. Repeat affected checks and reviews after corrections.

## Release and closeout

At intake annotated v0.52.0 points to 0431eb17. Yield shared qualification
and publication priority to #289. Refresh master, PRs, tags, predecessor and
release state before preparation and again before publication. Provisional
v0.54.0 if #289 ships v0.53.0 first. Use the next additive minor for new
workflows and API. Update pyproject.toml, uv.lock, apps/web/package.json,
API main.py and archive_service.py with `chore(release): prepare v<version>`.
Document scope, compatibility, limitations and verification.

Open `feat(alignment): align included protein complexes in the workspace`
against master without closing keywords. Respect required checks, reviews
and threads. Use a merge commit. Withhold tagging until exact merge gates
pass. Verify annotated tag, release notes, application and evidence assets,
checksums, public downloads and installed update. Reply and close children
before parent, verify all and integrate receipts separately. Retain evidence
and remove only verified delivered owned resources.

## Evidence

C0 intake found five passing historical superposition tests on the base.
Eight desktop and mobile browser cases passed locally, including recovery
after a lost Apply response, keyboard focus, and switching between a compact
preview and settings at 320 CSS pixels. The final results follow.

## Release verification

[PR #346](https://github.com/ManuelSe/Neistra/pull/346) merged candidate
`12bba2a873e0d841f026564b9246fd829e99314d` from base
`a3381af982e673be632fbadb48ac1fcc18130d7c` as
`a01a83fbeb0c5d7603ea96dbea1f50b8c502473e` with identical trees.
The annotated [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) tag targets that merge.
All six required issues and [#268](https://github.com/ManuelSe/Neistra/issues/268#issuecomment-8075841295)
closed after public verification.

Local full-diff review and GitHub code review completed. All seven specialist
agents passed the final candidate. Scientific theory and implementation
checked ambiguous registers, active coordinates, proper rotation, structural
controls and regional support. Architecture reviewed preview ownership,
transactional publication and receipt recovery. Performance reviewed component
indexing and bounded batch admission. UI and UX reviewed the reference pin,
warnings, native picks, keyboard handoff and compact mobile preview. Modeling
reference checked the split action and advanced workflow.

Corrections included checking alternate sequence placements, refusing
inconsistent active conformers, reserving the preview, tracking uncertain
writes, restoring import compatibility and keeping the central atom-picking
area accessible between touch controls. In the pinned workflow, both mobiles
retained 28 matches with full coverage and 0.00 Å RMSD. Undo restored original
artifact identities. Pocket fitting moved a complete ligand-free mobile on
a copy. An interrupted Apply response recovered without replay.

Each 43-step run passed 6,393 Python and 4,075 web tests, both cold profiles,
427 desktop and 368 mobile browser cases with 75 inherited exclusions.
Verification included frozen installs, lint, type checks, build, migration
roundtrip, native science, bilateral readers and both archive suffixes.
No database or archive migration is required. Keep a matching store and
artifact backup for rollback.

The installed Linux checks passed HTTPS startup, upgrade and rollback.
Public downloads matched all four digests and 236 qualification members.
Fresh installation passed four browser journeys. Public update from v0.53.0
preserved five downloadable originals offline. Strict reference-host timing
and native Windows and macOS checks remain unverified. Sequence traceback
samples competing placements and can miss alternatives. See the
[scientific limitations](../SCIENTIFIC_LIMITATIONS.md#workspace-protein-alignment).

| Download | SHA-256 |
| --- | --- |
| [neistra-v0.54.0-application.zip](https://github.com/ManuelSe/Neistra/releases/download/v0.54.0/neistra-v0.54.0-application.zip) | `df9f304e0fac9709b6f0588b8dd321eb6711929b6c179e760dd54e1810078c61` |
| [neistra-v0.54.0-qualification-packages.json](https://github.com/ManuelSe/Neistra/releases/download/v0.54.0/neistra-v0.54.0-qualification-packages.json) | `48c251d8b93c2e7c13012b42315e28c9418bfb49c95b1244834058a4cbd9fadd` |
| [neistra-v0.54.0-qualification.zip](https://github.com/ManuelSe/Neistra/releases/download/v0.54.0/neistra-v0.54.0-qualification.zip) | `f7e30a5e0d8afd04abfd902c0bd061c78889cc3b46f81dcc2d48185d196bf9b8` |
| [neistra-v0.54.0-qualification.zip.sha256](https://github.com/ManuelSe/Neistra/releases/download/v0.54.0/neistra-v0.54.0-qualification.zip.sha256) | `6da41a94cb4e81947fce51289476e80dbc3ac1fa7002c8b1ed5b998b656850b9` |
