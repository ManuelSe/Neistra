# Issue 173 — Restore protein–ligand interaction inspection

## Status and identity

- Status: Authorized within agreed scope; not individually reviewed.
- Repository and issue: [ManuelSe/Neistra #173](https://github.com/ManuelSe/Neistra/issues/173).
- Authorization: the owner's joint delivery request for #173 and #190, including complementary regression complexes. Separate sequential delivery begins with #190.
- Plan base: master at `cc119432ba9233f31cbc8e18c91ff7fc93ec0ce5`. Implementation base will include the verified #190 release. Branch: `fix/issue-173-interaction-targets`. Plan: `docs/plans/issue-173-interaction-targets.md`.
- Endpoint: tested and reviewed checkpoints, tested merge, exact-master release, issue reply and cleanup. Preserve #172's live qualification and start no competing tests.

## Accepted outcome and scope

| Requirement | Classification | Treatment |
| --- | --- | --- |
| Correct same-entry and cross-entry molecular scope | Essential | Keep qualified coordination out of covalent connectivity and neighbor exclusion. Retain source-instance/polymer ownership and confirmed covalent connectivity. Do not classify ligand-internal contacts as inter. Localize alternate-site and unresolved-link exclusions to their supported scope and keep reasons visible. |
| Display and inspect all six categories | Essential | Verify real analysis results and their native marker installation by exact participant keys, with same-entry and split-entry examples. Exercise hydrogen bonds, hydrophobic contacts, salt bridges, π stacking, cation–π and clashes using deposited complexes and independently qualified typed or analytic controls. |
| All visible | Essential | Keep all visible participants eligible for enabled categories/scopes, with no requirement to designate a ligand. Preserve preview/current-artifact guards and component visibility. |
| Selection | Essential | Entering Selection uses a valid current selection. Keep deliberate Update from selection for later changes, preserving D-163's stable captured target during contact inspection. Match complete participant groups across the target boundary, without modifying molecular scope. |
| Replace the transient Ligand dropdown | Essential | Binding site reuses the resolved designation on the inspected entry. If there is no explicit entry and exactly one current visible designation, use that one. If several qualify, ask the user to choose the entry through existing navigation. Explicit stale, hidden or missing targets have an actionable status rather than silently switching. |
| Binding site radius, default 5 Å | Essential | Use the complete target's heavy-atom coordinates. Include a complete environment participant group if any member is within the inclusive radius of any target heavy atom. Keep interaction recognition geometry, result keys and complete sites intact. Radius changes apply to current results in the workspace without a molecular write or new chemistry request. |
| Counts, stale data and feedback | Essential | Distinguish no contacts, unavailable or partial analysis, and detected contacts with hidden/non-drawable markers. Show only exact current installed markers in the Shown count. Clear replaced mode/artifact/visibility targets and late native receipts. |
| Raw ligand chemistry | Supporting, bounded | Use exact observed instance mapping and complete source-declared heavy topology for aromatic and hydrophobic geometry only. Check contradictions against current atom and bond evidence. Do not infer hydrogen, charge or protonation from a reference component drawing or a neutral template. Require qualified explicit chemistry for hydrogen bonds, salt bridges and cation–π, and exclude coordinated sites from unsupported free donor/acceptor assignments. Leave general CCD assignment and wider coverage in [#52](https://github.com/ManuelSe/Neistra/issues/52). |

The shared cause with #190 is the loss of the type of retained macromolecular
edges. Prepared 3TDA exhibits seven deposited metal coordination pairs encoded as
untyped CONECT. The analyzer currently unions such pairs and can reject the
joined molecular root. Raw ligand bond-order/charge typing and the selection
dropdown are independent issues. A generic native renderer failure remains
unconfirmed. Verify the full analyze → classify → target → install path before
changing rendering code.

## Checkpoints

- **C0 — Plan.** Commit the separate contract as
  `docs(plan): add approved plan for issue 173` and verify the remote head.
  Draft independent work locally while #172 owns testing resources. A separate
  checkout can diagnose integration against a passing local #190 checkpoint
  after #172 releases the test resources. Qualify and commit the delivery
  checkpoints on the released #190 base.
- **C1 — Contact analysis and native proof.** Use exact current input artifacts
  and #190 connection evidence under existing analysis admission and deadline.
  Verify correct covalent identities, known geometry, local exclusions, clashes
  and conservative coverage. Exercise prepared 3TDA, typed source contacts in
  3HS4/1FJS/6OIM where applicable, existing 1STP and 2REG controls and the
  analytic six-category cases. In 1FJS the deposited Z34 A500 C21–C26 ring
  and Phe A174 aromatic ring give a T-shaped positive at 5.01274 Å and
  80.407°; Z34 C24–Phe174 CE2 gives a hydrophobic positive at 3.64597 Å.
  The published Trp215 stack lies outside the current fixed angular cutoffs.
  An explicitly prepared Z34 cation can serve as a salt-bridge oracle
  (N11–Asp189 OD2 at 2.71050 Å). Prepared 3TDA has a PN0 C17–Ala300 CB
  hydrophobic positive at 3.41100 Å with two qualified C/H-only neighborhoods. Run `uv run pytest tests/unit/test_interactions.py
  tests/scientific/test_interactions.py tests/integration/test_interactions.py`,
  new chemistry/link tests, Ruff/mypy and existing interaction native
  qualification on both Chromium profiles. Commit as
  `fix(interactions): restore qualified protein-ligand contacts`.
- **C2 — Keep Selection and add Binding site.** Demonstrate All visible and
  Selection with no designation, then use exact PN0 without a second chooser.
  Exercise boundary radius, stale or hidden targets, duplicate designations,
  contact inspection, keyboard/mobile layouts, current marker counts and no
  extra requests on target/radius or visibility changes covered by the cache.
  Run focused frontend interaction tests, matching native specs for desktop and
  mobile, lint, types and build. Commit as
  `fix(interactions): reuse ligand designation for binding-site display`.
- **C3 — Release.** Final version update, current release gate, self-review,
  seven-role same-candidate review, merge and exact-master qualification. Use
  a normal revert PR for rollback.

## Verification, data and compatibility

Use original-source digests, canonical identities, typed endpoints and
independent geometry oracles. For deposited mmCIF, the embedded component
graph must map completely through original label atom IDs to one current
instance, including heavy atoms with no canonical edges when the source
supplies those edges. Accept explicit current orders only when compatible.
For the prepared PN0 use the attributed reference match with its complete
observed graph. Record topology-derived coverage for those two categories
and explain categories needing additional state. Keep the supplied geometry
cutoffs and inter/intra scope independent of target selection. Keep inputs read-only. The shared #190
fixture set records pins, ligand provenance and source-link types. Retain the
D-163 stable deliberate selection and D-164 installed-receipt guards.
Preserve existing 100,000-atom, 1,000,000-candidate, 20,000-result, 30-second
analysis limits and the 500,000-segment atomic drawing admission. Bound repeated
local connectivity expansion at ten million edge visits per analysis, independent
of the spatial candidate budget. Verified original reads reuse the existing
individual and aggregate import byte caps.
Template topology is bounded before ring calculation. Binding-site lookup
allows 8,192 heavy target atoms and 500,000 comparisons; over-limit filters
show a recoverable status without installing partial markers. Measure real
analysis and cached target toggles under the existing D-148 portable/strict-host
policy. Use the current full release recipe, including frozen installs, existing
migrations, static/dependency checks, complete backend/frontend/supervisor/build,
complete desktop/mobile inventory and existing applicable reader checks.
Repeat on the exact merged commit. Do not run competing tests during #172.
Plan no schema, dependency, archive format or database migration.

## Version and publication

Provisional minor 0.43.0 after #190 at 0.42.0. Binding site adds an end-user
capability and replaces the session-only ligand dropdown. Recheck predecessor
and version collision before updating `pyproject.toml`, `uv.lock`,
`apps/web/package.json`, `apps/api/src/neistra_api/main.py` and
`apps/api/src/neistra_api/archive_service.py`. Use the normal merge commit
workflow and `fix(interactions): restore protein-ligand interaction inspection`
as the provisional PR title. Close #173 through the PR after gates, review and
remote conditions pass. Verify merge SHA, passing exact-master qualification,
annotated release tag, GitHub assets, release notes and issue reply before owned
branch cleanup. Keep #52 open for the general dictionary scope.

## Progress and evidence

| Stage | Observation | Next action |
| --- | --- | --- |
| Intake on `cc119432` | #152 and #158 are closed. An untyped crossing can exclude a joined macromolecular root. The existing Ligand dropdown uses assigned navigation components, independent of #158. Existing native receipt and six-category controls provide downstream baselines. | Continue #190 first and use its qualified evidence. |
| Local draft | Source evidence, two-level molecular scope, topology-only raw contacts, designation-driven binding sites and regressions are in the isolated worktree. No runtime tests started during #172. | Integrate #190 and qualify the exact candidate once the shared test resources are free. |
| Integration diagnostic on local #190 checkpoint `b658f80d` | After #172 finished, 106 backend and 129 web interaction tests passed in a separate checkout. Chromium and mobile both installed the prepared 3TDA Binding site contacts and reused analysis when the radius changed. The retained target journey reached the correct markers and then exposed an overbroad request assertion that counted ligand-information subscriptions as molecular writes. Corrected the request observer and scoped static typing and lint findings. | Repeat focused native tests. Use the released #190 base for checkpoint qualification. |
| Corrected integration diagnostic | Both desktop and mobile passed the prepared 3TDA Binding site and exact Selection/target-capture journeys with separate stores and ports. Interaction targets and radius reused current analysis, with no structure fetch or molecular write from the interactions. Ruff and targeted backend/frontend types and lint passed. The diagnostic combines the local #190 checkpoint and subsequent source-evidence corrections. | Repeat focused checkpoint qualification against the released #190 base. |
| Draft science and lifecycle review | Added controls for disconnected charged ligand fragments, authored protein ring edits, contradictory template aromatic orders and carbon valence, and definite covalence versus coordination in 6OIM. Tightened peptide source continuity and separated structure errors from other viewer errors. The viewer schedules scene and preview changes before submitting interaction display requests. The larger diagnostic passed 114 cases and exposed a fixture assumption in the new ring test. Removing the retained edge explicitly corrected the fixture, and all 15 source/scientific controls and backend mypy then passed. | Run the complete focused scientific and six-category native checks after the #190 gate releases the test resources. |
| Native diagnostic on #190 merge `41f287eb` | Both Chromium profiles passed the exact Binding site and Selection journeys in the independent diagnostic checkout. The prepared 3TDA test confirmed that an unrelated measurement-rendering failure leaves native interaction markers installed. | Integrate the verified #190 release into the delivery branch and qualify both checkpoints. |
| Native category and release-gate diagnostics on `41f287eb` | Six additional browser cases passed across both profiles. The existing six-type pixel test verified native marks in each category and independent molecular scopes. The raw-ligand case verified partial-coverage guidance. An inherited surface test now verifies acknowledgment between each of three Undo clicks, preserving its deadlines and final restoration assertions. The unchanged test had intermittently sent only two requests during v0.42.0 qualification. | Verify the same workflows on the released base, then run the full gate. |
| C1 on released v0.42.0 | Integrated the verified release and documentation through `57e53214`. Focused interaction unit, scientific, integration and legacy namespace checks passed 123 cases. Repository Ruff and mypy passed. | Complete native and frontend qualification of the integrated targeting workflow. |
| Scientific review corrections | Preserved the import decision for PDB peptide edges across models and mmCIF label sequence gaps. Retained paths through omitted alternate sites for local exclusions and withheld chemical roles at affected endpoints. Overfilled aromatic carbons and conflicting observed H now withhold affected source rings. The correction run passed 129 focused backend tests and all Ruff/mypy checks. | Repeat affected real browser paths on the final candidate. |
| C2 on released v0.42.0 | The integrated frontend passed 129 cases, lint, types and the production build. An independent usability specialist ran 22 native cases in the two Chromium profiles. Prepared 3TDA showed its exact PN0 target, the 5 Å default, installed hydrophobic marks and partial-coverage guidance. Selection and radius changes reused analysis and preserved source data. The inherited Undo synchronization passed in both profiles. | Prepare the final version and repeat the affected native paths after scientific review corrections. |
| Final candidate `c62e3f77` | Review found that repeated traversal of a high-degree uncertain link could evade spatial admission. The correction adds a separate graph work limit, preserves spatial accounting and publishes no partial analysis. The correction passed 55 focused tests, including the sparse-input regression, and four additional native 3TDA/1STP checks. Earlier native confirmation passed eight cases. All seven specialist assessments passed for this candidate. | Complete both release gates. |
| Released v0.43.0 | [PR #195](https://github.com/ManuelSe/Neistra/pull/195) merged at `e55f92ac20fd42c7dd3081ed753f33cc50214de7` with the same tree as the reviewed candidate. Separate 43-step gates passed on both commits. The exact merge passed 5,731 backend tests, 3,878 frontend tests and 739 native desktop/mobile cases with 75 registered skips. Both archive suffixes passed exchange with v0.42.0. The [annotated release](https://github.com/ManuelSe/Neistra/releases/tag/v0.43.0) points to the exact merge. Anonymous verification checked all three published assets and 165 archive members. | General component chemistry remains in #52. |
