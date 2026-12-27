# Issue 270 — Sequence viewer and structural correspondence

Authorized within agreed scope; not individually reviewed

The owner requested full delivery of [ManuelSe/Neistra #270](https://github.com/ManuelSe/Neistra/issues/270)
including all subissues and chose restoration from verified local history.
At intake all four were open without comments, further descendants or blocking edges.
#95 and #268 are delivered prerequisites. No other issues enter scope.
Use `docs/plans/issue-270-sequence-viewer.md` on isolated `feat/issue-270-sequence-viewer`
from master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`. One integrated PR and release
keep the shared viewer, mapping and selection contract consistent.

## Program ledger

C0 validates relative links and staged whitespace, commits plans only and checks remote identity.

| Stage | Essential outcome | Requires | Evidence |
| --- | --- | --- | --- |
| C1 [#283](https://github.com/ManuelSe/Neistra/issues/283) | [Browse displayed protein chains](issue-283-sequence-browsing.md) | C0 | [Closed #283](https://github.com/ManuelSe/Neistra/issues/283#issuecomment-8110755943) |
| C2 [#284](https://github.com/ManuelSe/Neistra/issues/284) | [Inspect confirmed structural correspondence](issue-284-aligned-sequences.md) | C1 | [Closed #284](https://github.com/ManuelSe/Neistra/issues/284#issuecomment-8110757095) |
| C3 [#285](https://github.com/ManuelSe/Neistra/issues/285) | [Select corresponding residues](issue-285-corresponding-selection.md) | C2 | [Closed #285](https://github.com/ManuelSe/Neistra/issues/285#issuecomment-8110758259) |

## Integration and scope

Start with an included multichain reference and two fitted mobiles with
duplicate numbering and distinct insertions. Inspect a substitution excluded
from fitting, return to original sequences, pick in 3D and add counterparts.
Preserve canonical selection, warnings, original uploads and camera. Bind
display to current entry and artifact identities under D-146 and D-268-ALIGN.
Never expose raw history. A no-op has session evidence only. Preserve
database 0021 and archive 7. Revert dependent checkpoints together.
Exclude new sequence algorithms, inferred missing lengths and new 3D overlays
(deferred by parent). No separate follow-up needed.

## Verification and release

At checkpoints run web lint, typecheck and
`corepack pnpm --dir apps/web test -- sequence alignment` and linked
browser checks on isolated ports and stores. For API work run Ruff, mypy and
`.venv/bin/uv run pytest tests/integration/test_alignment*.py tests/integration/test_archive_roundtrip.py`.
Record actual results here and in PROGRESS. C4 rechecks tags after v0.55.0
(633894a4) and prepares additive minor v0.56.0 for new viewer and read API.
Update pyproject.toml, uv.lock, apps/web/package.json, API main.py and
archive_service.py with `chore(release): prepare v0.56.0`.

Run complete DEVELOPMENT Validation, VERIFICATION, PERFORMANCE and standalone
gates on clean candidate and exact master merge including frozen installs,
migration roundtrip, native science, static checks, pytest, supervisor, web
tests and build, full browser inventory with existing exclusions, portable
cold campaigns, production versions and actual previous readers both ways
and suffixes. Preserve timing policy. Review full diff and require all seven
specialist agent assessments on the final candidate before implementation push.

Open `feat(sequence): inspect fitted residue correspondence in the workspace`
against master without closing keywords. Honor checks, reviews and conversations.
Merge by merge commit, verify exact qualified target before annotated tag.
Publish scope, limits, compatibility, verification, application and qualification
assets. Verify public checksums, HTTPS installation, upgrade and rollback.
Record PR, candidate, merge, tag and receipts on closeout. Reply and close
children before parent, integrate documentation and remove only owned resources.

## C4 — Prepare v0.56.0

C1 d205cb7f, C2 a18ef1e9 and the C3 selection checkpoint share one release.
The integrated 38 browser cases passed. After interim review, the affected
desktop and mobile scenarios passed again including 10,000 residues, both
themes and opening the key. See D-270-SEQUENCE. The release inventory
preflight verifies 882 registrations including 75 unchanged exclusions
against published v0.55.0. The new read endpoint and controls require no
schema or dependency changes. Complete candidate and exact merge checks,
specialist review, PR, publication, closeout and cleanup remain pending.

The initial release run found a missing legacy module alias. Both import
orders now use the canonical alignment history implementation. The focused
namespace compatibility suite passes. Repeat the full clean gate.

On 54e31fe3 all 6,441 Python and 4,092 web tests passed. The desktop
release journey missed the molecule with its fixed canvas fractions.
Project observed ligand atom centers through the current camera for the
native Shift-click. Keep the viewer-source assertion and passive surface.
The full journey passed on a copy of the failed store and in the focused
run alongside synchronized selection. Repeat qualification from clean state.

On cbdfb05e all 433 desktop cases passed. In mobile hierarchy selection,
the taller canvas clipped the outer atom of the planar fixture. Size the
initial test camera for the fixture span before recording invariants.
Retain the four-pixel native identity limit, real clicks, exact selections
and unchanged-camera assertions. Four hierarchy cases passed on a copy of
the failed store, covering both themes and profiles.

On b48598d0 hierarchy selection passed. Mobile responsive remount exposed
a scroll race when the browser temporarily clamped the shared viewport.
Record the keyboard destination synchronously and distinguish user motion
from layout-driven clamping via a viewport observer. Eight repeated native
remount checks on the copied store passed alongside 49 focused web cases,
lint and typing. Repeat the full gate and review on the corrected commit.

## Release verification

[Closed #270](https://github.com/ManuelSe/Neistra/issues/270#issuecomment-8110759429) and all three children on 2026-12-27.
[PR #350](https://github.com/ManuelSe/Neistra/pull/350) merged the reviewed candidate
`4c8fd9da03a244f1a085290beba5396d69f99f67` into master at
`85996f22571dfafaf1b2671be7471dbd19f54b59` with identical trees.
The verified annotated tag [v0.56.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.56.0) targets that merge.

The local review covered the full diff from the recorded base. All seven
specialist agents returned PASS on the same candidate across scientific
theory, scientific implementation, architecture, performance, UI, UX and
modeling reference. Automated GitHub review raised no findings. No review
threads remained open. Narrow layouts can truncate the chain count.
Rows and actions remain accessible, so further label changes are optional.

Both clean runs passed all 43 checks after the import, picking fixture
and scroll corrections above. Public downloads and installation passed.
See the [verification record](../VERIFICATION.md#sequence-viewer-release).
No required work remains. Reopen uses only verified local applied history.
No-change fits are session-only and archives omit undo history.
