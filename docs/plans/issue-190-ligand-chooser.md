# Issue 190 — Qualify metal-coordinating ligand choices and reference drawings

## Status and identity

- Status: Authorized within agreed scope; not individually reviewed.
- Repository and issue: [ManuelSe/Neistra #190](https://github.com/ManuelSe/Neistra/issues/190).
- Authorization: the owner's joint plan-and-deliver invocation for #173 and #190, including a small complementary regression set. The owner confirmed there are no production readers or project archives and asked to avoid pre-0.41.1 compatibility work.
- Base: master at `cc119432ba9233f31cbc8e18c91ff7fc93ec0ce5`, the merged #172 runtime. Branch: `fix/issue-190-ligand-chooser`. Plan: `docs/plans/issue-190-ligand-chooser.md`.
- Endpoint: qualified merge, exact-master verification, release, issue reply and branch cleanup. Verify #172's terminal release and refresh the base before final version qualification. Keep #172's ongoing qualification resources undisturbed.

## Accepted outcome and scope

| Requirement | Classification | Treatment |
| --- | --- | --- |
| Restore exact PN0 designation from prepared 3TDA | Essential | Verify the original PN0–Fe connection and its two current canonical endpoints. Preserve the existing bond for display. Use the same connection evidence for new and existing entries and in designation, depiction, reconciliation and archive validation. |
| Protect other crossings | Essential | Qualify local explicit mmCIF coordination and use a pinned deposited identity/coordinate receipt for the seven prepared 3TDA CONECT links. Match existing original and current atoms and edge, checking conflicting evidence, alternate sites and symmetry. Keep covalent or unverified crossings protected. |
| Verified 2D card | Essential | Prefer qualified current/source chemistry. For supported complete matches, draw a pinned CCD reference with explicit provenance, after checking heavy atoms, internal edges, observed H, supplied chemistry and stereo. Keep designation usable even when drawing qualification fails. Do not substitute reference descriptors for observed chemistry or update normalized structures. General CCD typing stays with #52. |
| Default likely-ligand view | Essential | Filter before pagination and retain plausible and uncertain nonpolymers. Hide confidently identified polymer, monoatomic ions and water. Preserve the full API inventory as the default for existing clients. |
| Show all and supported deliberate choices | Essential | Use a separate manual eligibility rule. Allow a verified complete water or monoatomic ion with a supported boundary; retain clear disabled reasons for unsupported instances including polymer and covalently attached or ambiguous cases. Keep the committed choice in view across filters; keep stale page responses from authorizing a new choice. |
| Complementary deposits | Supporting | Add unmodified 3HS4 (Zn–AZM and duplicate instances), 1FJS (ordinary same-entry ligand with reported protein contacts) and 6OIM (covalently attached MOV and Mg-coordinating GDP), with source URLs, hashes and explicit independent anchors. Reuse prepared 3TDA and existing prepared/synthetic controls. |

The same untyped macromolecular links can cause the interaction engine to union
a noncovalent pair and then exclude an entire ambiguous root. #190 supplies
scientifically qualified evidence first. #173 will consume it to correct contact
analysis and reuse durable designation for Binding site. The original uploaded
graph, coordinates, atom IDs and uploaded bytes remain authoritative. No generic
bond inference, chemistry assignment, protonation or covalent-ligand detachment
is introduced here.

## Checkpoints

- **C0 — Plan.** Persist this plan and project progress in the isolated branch.
  Verify the documentation diff, commit as `docs(plan): add approved plan for issue 190`
  and verify the exact remote branch head.
- **C1 — Connection evidence and reference drawing.** Use one typed source-backed
  connection assessment for existing edges, with original-source identity checks and
  bounded offline data. Qualify PN0's full mapped candidate and reference depiction,
  including the supplied C2 stereochemistry, without changing observed properties.
  Add the deposited fixtures and record independent endpoints. Exercise modified,
  duplicate, missing, covalent, symmetry and unverified cases. Validate with
  `uv run pytest tests/scientific/test_ligand_instances.py tests/scientific/test_ligand_coordination.py tests/unit/adapters`
  (include the new focused modules) and Ruff/mypy. Commit as
  `fix(ligands): qualify retained coordination and reference drawings`.
- **C2 — Chooser, current data and durable selection.** Exercise 3TDA from an
  existing import with an intact original. Check the enabled attributed PN0 card
  and visible heme, the default omissions, Show all, a supported hidden manual
  choice, disabled warnings, pagination, keyboard focus, reload, Undo and
  current-reader archive round-trip. Preserve busy/preview/source-recovery checks,
  avoid unbounded depiction work and verify unchanged structure and original hashes.
  Run affected `tests/integration/test_ligand*.py` and archive tests,
  focused frontend ligand tests, lint/types and the desktop/mobile ligand-designation
  browser cases. Commit as `fix(ligands): simplify the ligand chooser`.
- **C3 — Release.** Review the complete diff and run the final-version gate below.
  Commit final version and release notes as `chore(release): prepare v0.42.0`
  if that version remains available. Use a normal revert PR for rollback.

## Scientific, state and compatibility boundaries

Use local PDBx/mmCIF coordination records only when bound to an observed current
edge and unambiguous local partner identities. Legacy PDB CONECT alone supplies
no link type. Prepared 3TDA preserves deposited endpoint coordinates at PDB
precision. Restrict its pinned exception to matching original source records
and cross-check the current edge, so a current covalent edit cannot inherit the
exception. Original source, pinned-data revisions and matching policy belong in
derived identity. Keep reference drawings separate from current property,
occurrence and interaction claims. Limit any new offline dictionary data to the
qualified depiction cases and parse it deterministically. No database migration,
archive schema or storage version change is planned. The preceding reader can
reject new designation cases under its own stricter policy. Current archives are
verified without a downgrade exporter or a new legacy-only check matrix.

## Verification and review contract

Run the current portable gate in `docs/DEVELOPMENT.md` plus the current
source-bound release recipe: frozen Python and pnpm installs, development
migration upgrade/downgrade/re-upgrade, Ruff/mypy, complete Python and
frontend suites, frontend lint/types/build, supervisor, legacy/version/resource
audits, existing real workload and browser qualification with its exact
desktop/mobile exclusions, and current and applicable existing preceding reader
checks. Use exclusively owned resources and preserve deadlines and D-148
performance policy. Verify chooser page/depiction admission and native desktop
and mobile behavior. No tests run while they could compete with #172. Obtain all
seven final same-candidate specialist assessments, complete self-review and
repeat the applicable gate on the exact merged commit before publishing.

## Version, PR and closeout

Provisional minor 0.42.0 after verified 0.41.1, reflecting additive filtered
chooser behavior and newly supported designation cases. Update `pyproject.toml`,
`uv.lock`, `apps/web/package.json`, `apps/api/src/neistra_api/main.py` and
`apps/api/src/neistra_api/archive_service.py`. Use a merge commit against master,
with issue disposition and exact verification in
`fix(ligands): qualify metal-coordinating ligand choices`. Close #190 through the
PR. Verify the annotated tag target, stable GitHub release, required qualification
assets and final issue reply before deleting the owned delivery branch. Keep the
broader interaction dictionary work linked to #52.

## Progress and evidence

| Stage | Observation | Next action |
| --- | --- | --- |
| Intake on `cc119432` | PR #189 merged. Prepared PDB has no LINK records. The deposited 3TDA CIF confirms seven matching local CONECT pairs including PN0 N2–HEM FE at 2.194 Å. PN0 CCD matches the 28 observed heavy sites and H counts. The current candidate resolver fails before depiction and the current depiction requires qualified orders and charges. | Establish the shared typed evidence and reference match. |
| Coordination with #172 | The 0.41.1 exact-master gate was actively running during intake. No tests or browser launches were started. | Develop in the owned worktree and verify qualification resource availability before running checks. |
| Local candidate | Typed source-edge matching, independent PN0 reference identity, likely/all pagination and manual-only designation paths are in the owned worktree. Added deposited fixtures, scientific conflict cases, current archive exchange and native chooser regression. | Run focused qualification once #172 releases the shared test resources. |
| Existing import audit | Read-only inspection of the #172 prepared 3TDA archive confirmed original SHA-256 `c4cc8938…`, retained source bond IDs 1–6 and 88, exact equality of PN0 atom and active-conformer coordinates, 28 heavy sites, 21 H, and 30 supplied intraligand heavy edges. This checks the input evidence without executing the candidate or touching #172's test resources. | Use this exact original and the repository fixture in focused qualification. |
| Focused C1/C2 checkpoint on reconciled master `08434ff6` | 314 backend cases, 988 frontend cases, ten Chromium and mobile workflow cases, an additional native 3TDA screenshot repeat in both profiles, Ruff, mypy, frontend lint/types, production build and whitespace passed. The first run exposed case differences between CIF element symbols and canonical elements, a malformed reference-cache key case and a modal accessibility test assertion. Fixed the source comparison and cache guard, and verified the accessible header after closing the modal. | Commit the connected chooser/API policy and source-evidence checkpoint, then prepare the final version. |
| Final-version review corrections | Retained-edge evidence now detects other source rows with conflicting types, unresolved symmetry, or inconsistent label and author addresses. Drawing-only chemistry tests cover a complete explicit ligand with an external coordination edge. Compact unavailable-drawing feedback makes PN0's ready diagram and provenance visible on the initial mobile screen. Focused correction checks passed 81 backend and 133 frontend cases. The final source-row variant repeat passed 25 scientific cases. An independent native chooser run passed in both profiles, including viewport intersection, keyboard Show all, persistence, and unchanged source. | Run the complete v0.42.0 release gate and obtain all seven exact-candidate assessments. |
| Release gate attempts | The first attempt exposed missing historical evidence archives in the sparse checkout. The full checkout passed 295 affected controls and verified the browser inventory. The second attempt passed all 5,703 backend tests and stopped on a frontend timeout. Two deferred retry tests now wait for the observable query and UI outcomes using the original five-second deadline. Both focused controls passed. | Reconfirm specialist assessments after the test correction and rerun the source-bound release gate. |

C1 and C2 share a single passing implementation commit because the chooser
and backend must change inventory policy together. Their scientific and native
acceptance checks were run independently.

## Release receipt

[PR #193](https://github.com/ManuelSe/Neistra/pull/193) merged reviewed head
`2f784618` at `41f287ebfac8fd520cc98db531afe72daa0973a9`. The candidate
and the exact merged commit each passed the complete 43-step gate. All
seven specialists assessed the same candidate. The complete merged evidence
includes 5,703 Python tests, 3,878 frontend tests and 737 browser passes
with the 75 registered exclusions and both v0.41.1 archive suffixes.

The complete candidate run used an isolated supervisor after the desktop
session invalidated an earlier process receipt. Two exact-merge attempts
retained a host-network interruption and an inherited surface Undo
synchronization failure. Focused repeats passed on the unchanged commit.
The final complete run verified the exact merged commit, registered browser
identities and full teardown.

The annotated [v0.42.0 release](https://github.com/ManuelSe/Neistra/releases/tag/v0.42.0)
targets that commit. Anonymous readback verified the manifest, archive,
checksum, and all 165 archive members.
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.42.0/neistra-v0.42.0-qualification-packages.json) ·
[Issue closeout](https://github.com/ManuelSe/Neistra/issues/190#issuecomment-7656164304)
