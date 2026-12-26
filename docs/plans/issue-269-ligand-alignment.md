# Issue 269 — Ligand superposition

Authorized within agreed scope; not individually reviewed

The owner requested planning through verified delivery of
[ManuelSe/Neistra #269](https://github.com/ManuelSe/Neistra/issues/269)
after #268 and confirmed standalone mobiles with standalone or embedded
fixed references. #268 shipped in v0.54.0. At intake the parent and all six
required native children were open with no comments, nested children or
blocking edges. The engineering dependencies below are acyclic. Use one
integrated PR and release because each method shares a single preview,
publication and recovery contract. No other issues are included.

Use `docs/plans/issue-269-ligand-alignment.md` on isolated branch
`feat/issue-269-ligand-alignment` from master `c7cf020491090cb1e882cc2b537f95865c82d167`.
C0 checks relative links and staged whitespace, commits planning only and
verifies the remote head. Continue through the following checkpoints.

| Checkpoint | Contract | Requires | Disposition |
| --- | --- | --- | --- |
| C1 [#278](https://github.com/ManuelSe/Neistra/issues/278) | [Match identical ligands and common scaffolds](issue-278-ligand-mapping.md) | None | Essential |
| C2 [#279](https://github.com/ManuelSe/Neistra/issues/279) | [Fit shape, combined overlap and pharmacophores](issue-279-ligand-shape.md) | C1 | Essential |
| C3 [#281](https://github.com/ManuelSe/Neistra/issues/281) | [Select and explain a method per mobile](issue-281-ligand-automatic.md) | C1–2 | Essential |
| C4 [#282](https://github.com/ManuelSe/Neistra/issues/282) | [Explore alternative mobile conformations](issue-282-ligand-flexible.md) | C1–3 | Essential |
| C5 [#277](https://github.com/ManuelSe/Neistra/issues/277) | [Preview and publish ligand superposition](issue-277-ligand-panel.md) | C1–4 | Essential |
| C6 [#280](https://github.com/ManuelSe/Neistra/issues/280) | [Pick corresponding ligand atoms](issue-280-ligand-pairs.md) | C5 | Essential |

## Integrated acceptance

Include a reference, a reordered pose, an analogue, an unrelated scaffold
and an invalid mobile. Exclude another entry and pin a protein. Open Align
options → Ligand Superposition. Primary Align remains protein-only. Verify
defaults, editable choices and warnings before Apply. Show successful previews
alongside named failures. Require explicit correction or narrowing and a fresh
preview before committing all selected mobiles together. Repeat with a chosen
ligand inside a complex. Verify byte-identical reference artifacts, originals,
selection, chemistry, atom and conformer identity, Undo/Redo, copies, reopen,
archive and coordinate export at format precision. Check keyboard, touch,
themes, zoom and 320 CSS pixels. Exclude moving embedded ligands, docking,
protein matching changes, merging, trajectories and extra feature overlays.
No required outcome is deferred.

Follow D-075, D-148, D-160, D-259, D-278, D-285, D-292 through D-296,
D-313, D-268-ALIGN and D-269-ALIGN. Use the bounded worker, server-owned
artifacts, one viewer reservation and tracked Apply. Bind settings, mapping
and coordinates to deterministic preview identity. Reject stale inputs.
Expose progress outside this identity. Test cancellation, cleanup and immediate
reuse. Compare cold and repeated mixed workloads, symmetric searches and
flexible chains under existing deadlines and RSS limits. Maintain portable
correctness separately from strict reference timing. Use proper rotations
on all conformers for rigid fits and check stereo independently before and
after. Document assumptions, eligibility, ambiguity and score interpretation.

## Verification and release

Each linked check includes relevant Ruff, mypy and web lint/type checks.
For integration run `uv run pytest tests/integration/test_ligand_alignment_api.py tests/integration/test_alignment*.py tests/integration/test_archive_roundtrip.py`
and `corepack pnpm exec playwright test tests/e2e/{ligand,protein}-alignment.spec.ts --workers=1`
on isolated ports and stores. Record evidence here, update PROGRESS and
append significant decisions. Revert dependent checkpoints together if needed.
Expect no change to database 0021 or archive 7. Roll back with a matching
reader and complete store backup.

C7 prepares additive minor v0.55.0 for new workflows and API following
annotated v0.54.0 at a01a83fb. Check collisions and update pyproject.toml,
uv.lock, apps/web/package.json and API main.py and archive_service.py with
`chore(release): prepare v0.55.0`. Run the complete DEVELOPMENT Validation,
VERIFICATION and PERFORMANCE gates on clean candidate and exact master merge.
Include frozen installs, migration roundtrip, native science without skips,
Ruff, mypy, pytest, test:dev, web lint, types, tests, build, desktop and mobile
inventory under current exclusions, portable cold campaigns, fixture history,
production versions and real previous-reader checks both ways and suffixes.
Inspect the full diff and resolve findings. Require all seven specialist agent
assessments on the same candidate before application push.

Open `feat(alignment): superimpose included ligands in the workspace`
against master without closing keywords. Request review, honor protections,
checks and conversations, merge by merge commit and withhold tagging until
verified. Publish annotated tag, scope, compatibility, limitations, evidence,
assets and checksums. Verify public downloads, fresh HTTPS installation,
upgrade and rollback. Reply and close each child before parent. Verify
receipts, integrate release documentation and clean only owned resources.

## Evidence

C0 baseline at c7cf0204 passed 31 existing Python alignment tests,
4,075 web tests and eight desktop and mobile protein alignment cases.
These results precede implementation.

## C1 — #278

Mapping, ligand editor and stereo intent suites passed 45 tests. Ruff and mypy passed. Reordered, symmetric and embedded references, invalid stereo, search cancellation and noncollinear pair checks are covered.

## C2 — #279

Sixteen mapping and overlap tests passed alongside Ruff and mypy. Combined overlap rejects unavailable self-overlap. Feature-only fitting requires spatial support. Embedded shape comparison passed both browser profiles in initial integration.

## C3 — #281

Nineteen scientific tests, Ruff and mypy passed. The initial API trial showed three provisional successes and one failure. Applying the mixture or reusing its digest for a subset failed without any writes.

## C4 — #282

The 68 scientific, editing and stereo checks passed. Requalified all 44 unmodified benchmark originals and 52 provenance checks after exposing the shared chemistry projection. Ruff, mypy and all eight namespace tests passed after adding the flexible module alias. Five integrated API tests passed, including both outputs, repeated cancellation, exact recovery and export.

## C4a — #278

Interim scientific review reproduced three opposite-rotamer failures, truncated alkene matches, a changed-priority false match and repeated-site search starvation. Enumerate distinct sites before counting triplets. All seven regressions now pass among 58 ligand and protein checks. Ruff and mypy passed.

## C5a — #277

The 73 alignment API, batch, attempt and archive checks passed after the scientific corrections. Verified embedded membership, immutable references, dual outputs, exact undo and redo across restart, archive restoration, SDF geometry, progress and cancellation. See PERFORMANCE for local capacity observations.

## C5–6 — #277

The shared panel and #280 pair lifecycle landed together so settings and viewer ownership can be exercised end to end. Web lint, typecheck and 53 focused tests passed. All 18 desktop and mobile cases in both alignment suites passed after the scientific and footer corrections, including independent pins, simultaneous mobiles, stale previews, touch picking and lost responses.

## C7 — Prepare the additive minor

All five authorities move from 0.54.0 to 0.55.0. No dependency, database,
normalized model or archive format change. Preflight verified the released
0.54.0 predecessor and ten additional browser registrations, bringing the
inventory to 880 with the same 75 exclusions. Full candidate and merged
qualification and same-candidate reviews remain release gates.

## C7a — #278

Additional analogue controls reproduced premature stereo filtering beside tetrahedral sites and after a priority change. The initial candidate was withdrawn. All 61 alignment checks passed after correction, including both mapping directions and conflicting stereo. Ruff and mypy passed.
