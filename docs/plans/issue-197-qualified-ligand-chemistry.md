# Issue 197 — Use qualified ligand chemistry across interactions, properties, and profiles

## Status and authorized scope

Authorized within agreed scope; not individually reviewed. The owner requested
planning and full delivery of [#197](https://github.com/ManuelSe/Neistra/issues/197),
[#52](https://github.com/ManuelSe/Neistra/issues/52),
[#141](https://github.com/ManuelSe/Neistra/issues/141), and
[#191](https://github.com/ManuelSe/Neistra/issues/191), delegated delivery grouping
and order, and required 5–20 distinct public protein–ligand complexes. This first
delivery unit implements #197 and #52 together because they require one reusable
chemical evidence path. The next delivery unit combines #141 and #191 around the
same effective viewer channel projection. The user's running app and its store
remain on the separately qualified `v0.43.0` checkout.

Base `master` at `c7ee87557cd77be11f61768833e89f46f061ebf5`; feature branch
`feat/issue-197-qualified-ligand-chemistry`. Comparison release `v0.43.0`, exact
runtime `e55f92ac20fd42c7dd3081ed753f33cc50214de7`. This plan and the companion
[#52 method plan](issue-52-ccd-ligand-chemistry.md) are the joint contract.

## Requirements and decisions

| Outcome | Classification | Treatment |
| --- | --- | --- |
| General exact ligand interpretation | Essential | One versioned core evidence path for any admissible component. Prefer qualified explicit current/source chemistry. Compare installed reference evidence against the exact current atoms, H attachments, known bonds, stereochemistry, provenance and edits. Same rules for all supported structures and formats. |
| Correct prepared 3TDA H bonds | Essential | Keep the exact Ser304 OG and Asp301 backbone O contacts, the existing cutoffs, supplied coordinates and metal-link treatment. Verified heme coordination keeps N2 out of free acceptor typing. Show why unresolved contacts are omitted. |
| Formula, mass, charge and property availability | Essential | Report known atom counts and clearly labeled observed composition. Support attributed descriptor calculations from a qualified, coherent reference model when exact matching supports it. Leave actual bound charge unknown when there is no bound-state evidence. Preserve explicit chemistry and separately qualified current properties. |
| Property profiles and filters | Essential | Calculate required properties automatically for one declared model. A reference model can show its own labeled profile, exact values and criteria. Name missing required inputs near the chart. Existing current-model filters never silently use reference values. |
| Cache, source and archive integrity | Essential | Version qualification and dictionary evidence. Invalidate on membership, relevant edits and geometry-dependent qualification. Preserve immutable original bytes, atom IDs, coordinates, durable designation, graph, and history. No durable chemistry assignment, new job framework or project migration required. |
| Inferred pH/tautomer selection, missing H/atom placement, energy scoring, special-purpose metal/covalent preparation | Deferred | Retain existing explicit preparation behavior and scientific limitations. Unsupported input reports a local reason. Related future workflow scope stays with #12 and #20. |

## Public regression set

Use nine distinct public complexes across both delivery units. Each has a
different purpose. Retain exact occurrence identities even when residue names
repeat; distinguish deposited files from existing prepared derivatives and
constructed negative controls. Keep archive bytes and attribution within the
[wwPDB usage policy](https://www.wwpdb.org/about/usage-policies).

| Deposit | Qualified purpose |
| --- | --- |
| [3TDA](https://www.rcsb.org/structure/3TDA) | Existing prepared chain A PDB derivative. Complete observed PN0 H attachments; Ser304 OG and Asp301 backbone O geometry positives. Heme-bound N2 and nearby poor-angle candidates give negatives. |
| [3HS4](https://www.rcsb.org/structure/3HS4) | Repeated exact acetazolamide instances and Zn coordination; separate reference and bound sulfonamide charge/protonation. |
| [1FJS](https://www.rcsb.org/structure/1FJS) | Noncovalent Z34 topology and pinned hydrophobic/aromatic distances. In the viewer, author A:Leu131A and A:Met131B distinguish insertion-coded residue identities. |
| [6OIM](https://www.rcsb.org/structure/6OIM) | Preserve covalent KRAS Cys12–MOV independent of GDP–Mg coordination. |
| [1STP](https://www.rcsb.org/structure/1STP) | Compact ordinary viewer/selection control. Raw biotin complex without donor H; compare existing explicitly prepared biotin and receptor H controls. |
| [2REG](https://www.rcsb.org/structure/2REG) | Existing choline quaternary ion chemistry and independent cation–aromatic control. Two protein chains with repeated author residue numbers support viewer identity checks. |
| [3FWA](https://www.rcsb.org/structure/3FWA) | Actual ligand alternatives in plant berberine bridge enzyme: REN A2 conformers at 0.62 and 0.38. No merged hybrid chemistry. |
| [2INQ](https://www.rcsb.org/structure/2INQ) | Neutron MT1/DHFR contrast. Preserve observed isotope and partial-occupancy evidence; avoid unsupported certainty for the bound state. |
| [1FAP](https://www.rcsb.org/structure/1FAP) | Compact FKBP12–rapamycin–FRB ternary complex. Independent polymer channels across two distinct chains and a complex noncovalent ligand as a representation control. |

Official initial download SHA-256 pins are
`03dd48652923966827a7843eb25a7aa1989329be91f48ef937394d8b1f524265` for 1FAP,
`a08e48a2fbd885b1dc64fd1d223b1315a1c2b86c0e512d4b7649febf3f262b9b` for 2INQ,
and `cc395e0f3c8a60f4a6fef57981deef597e0add133d86952f0d0ee186644545dc` for 3FWA.
Existing geometry and provenance are in
[`interaction-complexes.md`](../../tests/fixtures/complex/interaction-complexes.md)
and the companion qualification files. Supplement independent deposited cases
with controlled changes to names, orders, stereochemistry, charge, H attachment,
and external links. Control cases are separate from the deposit count.

## Checkpoints

### C0 — Persist the joint plan

Commit these two plans and concise milestone progress as
`docs(plan): add approved plan for issue 197`; verify exact remote C0 before
any application push. Scope review covers both issues.

### C1 — Qualify evidence and restore interactions

- Build a bounded, reproducible offline catalog from the pinned CCD source and
  a general matcher. Reuse preserved source identity and connection evidence.
  Expose typed evidence per instance and distinguish observed topology, modeled
  reference chemistry, and site-local bound-role qualification.
- Run focused chemistry, adapter, interaction and namespace/API tests under
  the frozen project environment. Verify 3TDA has the two exact H bonds with
  unchanged coordinates/cutoffs, N2 remains excluded, unprepared donors stay
  unassessed, and alternate, isotope, covalent and positive unrelated cases hold.
- Confirm bounded catalogue reads and repeated per-entry work under existing
  atom, spatial, graph, time and result budgets. Append material evidence
  ownership and cache decisions. Commit `feat(chemistry): qualify CCD ligand evidence`.

### C2 — Use qualified properties and complete the profile workflow

- Open Ligand information for prepared PN0, retain its exact designation and
  drawing, see attributable composition/descriptor values and model charge, then
  choose Ro5 and see a named, internally consistent assessment with exact values.
  Existing typed small molecules preserve their current assessment and filters.
- Use the property worker/cache and profile evaluator. Exercise source/model
  matching, property reuse and invalidation, current versus reference filtering,
  incomplete-input messages, reference-ready and missing-input browser workflows
  in desktop/mobile, including accessible labels and both themes.
- Run focused API/worker, frontend, native interaction/ligand-profile tests,
  lint, types and build. Commit `feat(ligands): expose qualified chemistry in properties and profiles`.

### C3 — Release qualification

Provisional minor `v0.44.0` for new attributed chemistry and workflow behavior.
Update `pyproject.toml`, `uv.lock`, `apps/web/package.json`, API main and archive
application version, and release notes. Run current complete gate, existing
native inventory with declared additions, actual `v0.43.0` archive exchange both
ways and both suffixes, full-diff self-review and seven independent same-candidate
specialist reviews. Use separate test stores/ports and approved performance
policy. Freeze and qualify the exact merged commit again before tagging.

Use a normal merge commit with `Closes #197` and `Closes #52`. Publish the
verified annotated version and stable release with exact qualification assets,
read back the public bytes, verify both issue replies, integrate closeout docs,
and remove owned feature and receipt branches safely. A normal revert PR is the
rollback path. No working state in the running user installation is migrated.

## Baseline and progress

| Stage | Verified evidence | Next action |
| --- | --- | --- |
| Intake on `c7ee8755` | Both issues open with no extra comments. The live 0.43.0 project reported 3/14 PN0 values and zero PN0 H bonds. Read-only analysis with compatible PN0 chemistry recovered the two exact contacts. Independent source coordinates and registry measurements were checked. The release's existing ordinary browser baseline has 739 passes and 75 registered skips. | Build a general source-backed matcher and reproduce focused evidence on the branch. |
| C1 | The pinned source compiled to 46,435 released component records in a 21,511,723-byte payload. The offline index SHA-256 is `af9cee289d16a0e3b44c81e908c8004422cf25bf3180db8c8e2dbc771438a967`. The general matcher and exact interaction analysis recovered both prepared 3TDA hydrogen bonds. The expanded backend run passed 143 cases covering distinct source instances, geometry, namespace compatibility and existing scope. | Integrate attributable descriptors and profile presentation, and qualify the exact user workflow on both Chromium profiles. |
| C2 | Focused backend passed 147 tests, including verified PN0 worker publication and exact geometry-dependent proof invalidation. Focused frontend passed 299 tests. Frontend lint/types/build, Python Ruff/mypy, and the new native prepared 3TDA journey on both Chromium profiles passed. The journey selects PN0, reads observed composition, displays four coherent CCD reference Ro5 axes, and verifies both exact installed H-bond markers without a molecular write. | Prepare the release version, screen inherited native paths and run the full candidate gate. |
| Candidate review corrections | Model-specific ligand occupancy, element and charge are checked against both PDB and mmCIF sources. Conflicting explicit mmCIF component chemistry can veto the CCD reference. Reference connectivity supplies covalent-neighbor exclusions without authoring bonds. Ordinary report shape was accepted by the exact preceding runtime. The corrected paths passed 331 backend checks, eight native browser cases, lint, and type checks. | Requalify the corrected candidate and obtain exact-candidate specialist assessments. |
| Active-model follow-up | PDB and mmCIF controls show the same contact with sufficient occupancy and exclude it in the model with a recorded zero. A blank PDB field supplies no evidence of absence. The exact previous runtime accepted a report from the corrected sealed-cache writer. The follow-up passed 153 focused backend cases. | Bind final assessments and the full gate to the corrected candidate. |
| Release gate follow-up | Added legacy aliases for the new leaf modules and recorded the exact descriptor-source transition for the frozen fixture audit. The alias suite passed eight tests. The frozen fixture and provenance run passed 171 tests. All 176 reports and 2,464 descriptor values matched the exact v0.43.0 release receipts on 44 fixtures. | Run the complete candidate gate with the refreshed receipt and walk the exact user workflow. |
| Inherited browser assertions | Updated the existing 1STP and repeated-instance cases to distinguish observed composition, qualified CCD reference values and unknown bound charge. Updated both edited-ligand race cases to verify observed compositions and continued profile unavailability. The unchanged native scenario identities passed all 30 focused desktop and mobile cases with the locked AmberTools environment. | Repeat the complete gate and reconfirm the exact candidate after this test-only change. |
| Catalog fault recovery | Keep an installed-catalog failure retryable for the same captured source. The worker publishes healthy captures in the same batch and retains already qualified coverage. A 1STP and ethanol integration case exercises a cold failure, a failed coverage extension, and successful retries in one store. Property lifecycle and CCD cases passed 114 tests. Interaction, descriptor and reader cases passed 202 tests. | Reconfirm the corrected candidate and run complete qualification. |
| Release qualification | Exact candidate `c8c996b5` received seven passing specialist assessments and passed the 43-step gate. [PR #198](https://github.com/ManuelSe/Neistra/pull/198) merged as `de9162fe27df02b9c4d37f6d6c8afbb71e36854d` with an identical tree. The exact merged run passed all 43 steps, 5,803 backend and 3,886 frontend tests, and 741 native browser cases with 75 registered skips. Both suffixes exchanged with v0.43.0. | Released as [v0.44.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.44.0). |
