# Issue 202 — Included workspace and ligand inspection

Authorized within agreed scope; not individually reviewed

The owner requested planning and full delivery of [ManuelSe/Neistra #202](https://github.com/ManuelSe/Neistra/issues/202)
and all nine required children on 2026-12-15. The owner explicitly retained
All and Selected project exports and project-wide descriptor filtering.
Visible export and workspace actions require inclusion. Engineering details,
ordering and grouping are delegated. Changes to these boundaries, loss of
compatibility or reducing multiple assignments require a new decision.

## Scope and delivery ledger

The parent list and native hierarchy agree. All ten issues were open with
no comments or native dependency edges at intake. The following acyclic
order reflects product dependencies. Each row links its checkpoint contract.

| Step | Issue | Plan | Prerequisites | Stage |
| --- | --- | --- | --- | --- |
| A1 | [#203](https://github.com/ManuelSe/Neistra/issues/203) | [Inclusion across workspace operations](issue-203-workspace-scope.md) | C0 | Delivered in [v0.46.0](#unit-a-release-evidence) |
| A2 | [#210](https://github.com/ManuelSe/Neistra/issues/210) | [Lines and complete residue inspection](issue-210-import-and-residue-display.md) | #203 | Delivered in [v0.46.0](#unit-a-release-evidence) |
| A3 | [#211](https://github.com/ManuelSe/Neistra/issues/211) | [Collapsible viewer tools](issue-211-viewer-controls.md) | Independent design, integrate after #210 | Delivered in [v0.46.0](#unit-a-release-evidence) |
| B1 | [#206](https://github.com/ManuelSe/Neistra/issues/206) | [Persistent assignments and active ligand](issue-206-ligand-assignments.md) | #203 and shared #204 identity design | Delivered in [v0.47.0](#unit-b-release-evidence) |
| B2 | [#204](https://github.com/ManuelSe/Neistra/issues/204) | [Continuity through separate edit commands](issue-204-ligand-edit-identity.md) | #206 storage and shared identity design | Delivered in [v0.47.0](#unit-b-release-evidence) |
| B3 | [#209](https://github.com/ManuelSe/Neistra/issues/209) | [Inspect ligand-facing receptor walls](issue-209-pocket-walls.md) | #203, #206, #204 | Delivered in [v0.47.0](#unit-b-release-evidence) |
| C1 | [#205](https://github.com/ManuelSe/Neistra/issues/205) | [Evidence-preserving chemical interpretation](issue-205-prepared-chemistry.md) | #204, #206 membership contract | Delivered in [v0.48.0](#unit-c-release-evidence) |
| C2 | [#207](https://github.com/ManuelSe/Neistra/issues/207) | [Current properties and drawings](issue-207-live-ligand-information.md) | #204, #205, #206 | Delivered in [v0.48.0](#unit-c-release-evidence) |
| C3 | [#208](https://github.com/ManuelSe/Neistra/issues/208) | [Supported protein–cofactor contacts](issue-208-cofactor-interactions.md) | #203, #205, #206, #210 | Delivered in [v0.48.0](#unit-c-release-evidence) |

Each unit owns an isolated matching worktree and branch. Every child shares
its unit's base, candidate, PR, release and gate evidence. Keep issues open
through verified publication. At C0 no implementation candidate, review,
merge, release, reply or cleanup exists for any unit. No external blocker
identified. Start A1 after verifying the plan push.

| Unit | Branch and proposed PR | Base | Provisional release |
| --- | --- | --- | --- |
| A | `feat/issue-202-workspace-ligands` · Enforce workspace inclusion and simplify viewer controls | master `1f177d064f3b9680c0a766425787ac6883de445f` | v0.46.0 |
| B | `feat/issue-206-ligand-assignments` · Preserve ligand assignments and inspect pocket walls | verified master after A closeout | v0.47.0 |
| C | `feat/issue-205-prepared-chemistry` · Qualify prepared ligand properties and interactions | verified master after B closeout | v0.48.0 |

A establishes target safety before changing import defaults and tests the
final controls together. B puts the only planned migration and all editing
intent in one transaction model before consuming the active choice in
surfaces. C can investigate chemistry early. Runtime integration uses B's
stable identities. Properties and contacts consume one qualified model.
Verify all nine together before closing the parent. No empty umbrella PR.

All child outcomes are essential. Supporting work includes compatibility,
bounded execution, diagnostic fixtures and accessible warnings. Exclude
general component renaming (#20), an interaction diagram (#153), general
marker redesign (#171), standalone cartoon investigation, volume analysis,
automatic site discovery, general repair and broader authoring. Maintain
ordinary cartoon regression coverage. No new follow-up identified.

## Shared state and compatibility

Apply D-278. The application owns canonical atoms, current artifacts,
selection, assignments and settings. Keep viewer geometry disposable.
Retire affected work before publishing workspace transitions. Check visit,
generation, current revision and every dependency on acquisition and use.
Keep four-way selection loading bounded. No stale work after A–B–A.

B introduces a versioned ordered collection with active UUID, exact atom IDs,
trusted pending creation intent, origin and unresolved reasons. Derive the
single API view from active state. Preserve cleared and legacy choices.
Reconcile all assignments on each command and its inverse. Remap all IDs on
copy and archive import. Follow migration 0018 with a transactional older
writer fence. Validate upgrade, downgrade, re-upgrade and safe downgrade
refusal for live, checkpoint and both history directions. Export schema 3
or 4 when lossless and use schema 5 for unrepresentable state. Require safe
old-reader refusal and current-reader preservation. Roll back by reviewed
revert with compatible data or restore preserved pre-upgrade copies.

## Independent acceptance

Keep the two local prepared 5FA6 inputs private. SHA-256 identifies them.
Redistribution rights are unverified. Use neutral aliases and never publish
their bytes, local paths or identifying filenames.

- A, 9,815 atoms — `53d0cf6452e5dd7c0aa846e8a702e2955b003a96fc95814875e94c27799f91d8`
- B, 9,830 atoms — `9ba3ee70b38ccdf6c39a3c9deb375d3b3b8a8fe54368cca9c7ac9fc3b0df7bc6`

Planning inventory in both files gives 50 atoms and 52 edges for FMN A701,
84 and 89 for FAD A702, 42 and 44 for NAP A703. Check explicit terminal
anions O2P/O3P, O2A/O2P and O2A/O2N/O5D/O2X/O3X respectively. Validate
all retained edges and H parents. NAP lacks 17 reference heavy atoms.
Require evidence for the terminal O5D cut and report fragment attribution.
Check genuine stereocenters and avoid transferring labels to equivalent
phosphate terminals. No reconstruction of absent atoms.

Independent planning values below apply only to qualified interpreted graphs
after ordinary H removal. Verify exact counts and fractions and compare
continuous values within 0.001 using pinned descriptor definitions. Document
any refusal per row. Use both inputs independently.

| Model | MW | Heavy | Hetero | C | Charge | HBD | HBA | TPSA | logP | MR | Strict rotors | Rings | Aromatic | Fraction sp3 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FMN | 454.332 | 31 | 14 | 17 | −2 | 4 | 11 | 213.75 | −2.87056 | 102.0936 | 7 | 3 | 1 | 7/17 |
| FAD | 783.541 | 53 | 26 | 27 | −2 | 7 | 21 | 368.59 | −3.68796 | 172.3961 | 13 | 6 | 3 | 12/27 |
| NAP fragment | 502.142 | 31 | 21 | 10 | −5 | 2 | 17 | 293.28 | −4.789 | 84.3817 | 8 | 3 | 2 | 0.5 |

Check Ser89 OG–HG to FMN O3P with H–O 1.512675 Å, OG–O 2.517852 Å,
donor angle 177.07848° and acceptor base angle 127.67886° within 0.001 Å
and 0.01°. Cross-check Tyr143 to FMN O2P, Ala493 to FAD O2P and Tyr607
to fragment O2X. For recessed surfaces test first ray hits, facing and
depth against known broad walls within a grid cell and reject exterior
patches behind them.

In a browser include both entries, assign and switch FMN and FAD from
both surfaces, exclude one during pending work, change active ligand,
inspect pocket and contacts, edit eligible ethanol, undo, redo, save,
reopen and reinclude. Repeat with reversed entries. Assert exact targets,
values, settings, warnings, original hashes and zero excluded workspace
reads or results throughout. Count filter demand separately.

## Verification and delivery contract

C0 changes contracts, progress and decisions only. Validate scoped paths,
links and staged whitespace, commit `docs(plan): add approved plan for issue 202`,
push and verify the remote SHA. Each child specifies focused commands. Split
large checkpoints into tested commits where needed. Use isolated stores,
ports, locked dependencies, Chromium, locked native tools and one native
thread. At each unit milestone run the complete [development validation](../DEVELOPMENT.md)
including frozen installs, migration, Ruff, mypy, pytest, web lint, types,
Vitest, supervisor tests, build and full Playwright inventory. Retain
[D-148 performance policy](../PERFORMANCE.md), all real workflows, bounds,
deadlines and registered exclusions. Record portable versus strict timing
separately. Check 1STP, both inputs and 1AON for initial rendering,
interaction latency, request counts, retained geometry and cleanup. Cycle
collapse six times without duplicate reads or recalculation.

Start from the [v0.45.0 qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.45.0/neistra-v0.45.0-qualification-packages.json).
Retain complete current release checks including frozen fixtures, versions,
production assets, licensing and native inventories. Run actual preceding
tag readers both directions with both archive suffixes, separate stores,
lossless remap and refusal controls. Require the full gate on the clean
final-version candidate before PR and again on the exact merged master
before tagging. Requalify changed inputs before merge.

Each unit is a provisional minor for new functionality retaining existing
projects and supported APIs. Recheck base, compatibility, tags and releases.
Update pyproject.toml, uv.lock, apps/web/package.json and the API main.py
and archive_service.py versions in a release preparation commit.
Review the complete diff locally. Require all seven specialist agents to
assess the same candidate before implementation push and repeat on changes.
Include rendered UI and primary task checks. Open a normal merge-commit PR
to master with scope dispositions, compatibility, evidence and references
without closing keywords. Request integrated review where available. Resolve
findings, required checks, approvals and conversations before merge.

Verify remote merge ancestry and exact gates. Publish an annotated tag and
release with workflow changes, limitations, upgrade instructions, evidence,
qualification ZIP, checksum and manifest. Verify anonymous downloads and
members. Reply to and close only verified children. After C verify combined
acceptance and all released outcomes before parent reply and closure.
Integrate receipts through reviewed docs changes. Retain evidence and remove
only verified owned branches and worktrees after their final consumer.

## Progress

Read-only baseline on `1f177d06` verified both hashes and Alembic head 0018.
The A1 integration command plus test_viewer_state.py passed 179 tests in
128.67 seconds before changes. This measures existing behavior only.

A1 implements #203 on the program branch. See the child progress log for
focused checks and corrections. No release claim until A2 and A3 pass
the integrated gates. The comparison base and ownership are unchanged.

A2 implements #210 locally. The [viewer evidence](issue-210-import-and-residue-display.md)
records functional checks and software rendering latency on all four inputs.

A3 integrates #211 with the other two changes. The three checkpoint
logs record corrective reviews and the private overlap and collapse checks.

Unit A release preparation follows `247f309b`. The minor version adds
viewer controls and changes fresh import and workspace behavior. Current
projects and supported archive schemas are retained. Filter clients and
API and worker processes should upgrade together. The remote base remained
`1f177d06` and v0.46.0 was available at preparation. No publication yet.

## Unit A corrective checkpoint after #212

The reviewed candidate passed all 43 steps and merged at `d63b07f1`.
Publication remains blocked. In the merged run the surface object workflow
hit its 120-second limit after 299 mobile passes. The trace showed project
listing delaying unrelated requests by seconds. Three isolated list calls
on a disposable copy of 777 projects each issued 3,886 queries and took
3.23–3.30 seconds. Entry counts already differ from checkpoint in 679
projects, accounting for 5,274 of 5,341 entries.

On `fix/issue-202-project-list` from that merge, bound the project
listing cost without changing entry scope, checkpoint semantics, list
shape or order. Count excluded entries too. Confirm equality by exact
canonical comparison when counts match. Verify edits, Undo and Redo,
empty projects, removed entries, non-entry content, batch boundaries,
list and detail parity, SQL counts and serialized output on that copy.
Exercise the original surface workflow and retain the same qualification
inventory and deadlines. Require review and both complete gates on this
correction before publication. Keep v0.46.0 reserved and unreleased.

### Corrective verification

D-283 reduced the list to seven statements on the same 777-project copy.
Three fresh sessions took 50, 27 and 26 ms at the service boundary with
identical serialized output and ordering to the merged baseline. These
are local observations. The original mobile surface case passed in 27.6 s
on a copy of the populated store with its 120 s deadline unchanged.
Six project list and lifecycle tests passed, including the 501-project
batch boundary and the single-query import case. Focused Ruff and mypy
checks passed. Full qualification and specialist review remain pending.

## Unit A presentation correction after #213

The project list candidate passed 43 steps and seven assessments. On the
exact merge `a4df10fb`, the detached presentation case after minimization
Cancel compared an intermediate Lines image with the later video frame
and reached 75.1% against the required 95%. A separate idle problem was
visible in the same trace. Native probes confirmed repeated track mute
and recovery when the scene stopped changing.

On `fix/issue-202-presentation`, retain the D-151 single-source design.
Qualify a bounded adapter operation to republish preserved pixels to the
existing stream without redrawing molecular geometry. Restrict it to a
healthy, visible, connected owner and retire it with the capture. Keep
mute, context loss and other stale-source feedback. No second renderer,
pixel readback in production, new user controls or changes to chemistry,
job state or molecular data. Chromium is the qualification target.

Compare settled native output with visible video, keep the existing
pixel thresholds and deadlines and verify continuous idle display after
Cancel. Check actual track events, unchanged committed data and revision,
no extra native scene redraws, visibility and source loss, reconnect,
replacement, closure and large-scene resource budgets. Keep the full
inventory. Repeat candidate and merge qualification and seven-role
review before v0.46.0 publication.

## Unit A release evidence

[Neistra v0.46.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.46.0)
shipped on 17 December 2026. The three reviewed candidates each passed
all 43 checks and all seven specialist agent assessments before push.

| Scope | Base | Candidate | Pull request | Exact merge and result |
| --- | --- | --- | --- | --- |
| Workspace and display | `1f177d06` | `cc63b561` | [#212](https://github.com/ManuelSe/Neistra/pull/212) | `d63b07f1` stopped at the mobile surface timeout |
| Project listing | `d63b07f1` | `e5cd85cc` | [#213](https://github.com/ManuelSe/Neistra/pull/213) | `a4df10fb` stopped at the detached viewer comparison |
| Stationary presentation | `a4df10fb` | `ca518b50` | [#214](https://github.com/ManuelSe/Neistra/pull/214) | `4412d9fd` passed all 43 checks and was tagged |

The annotated tag points to `4412d9fde1445171477ba3d7bb144b65358c61ea`.
The final candidate and merge passed 5,856 backend tests, 3,935 web tests,
408 desktop and 349 mobile cases with 75 registered exclusions. The final
merge passed the mobile surface case in 23.1 s and the desktop cancellation
case in 21.2 s. D-283 and D-284 record the corrections. Both release readers
exchanged ordinary and local appearance archives with both suffixes and
rejected the synthetic future version. No migration was required.

Anonymous downloads of the three assets matched the packaged files. All
205 members matched the [manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.46.0/neistra-v0.46.0-qualification-packages.json).
The ZIP SHA-256 is `eca8e44c5c289086b9e74c894849e6456a9dbc2956cf9bfed171d9f623fca906`.

[#203 closed](https://github.com/ManuelSe/Neistra/issues/203#issuecomment-7818219166) · [#210 closed](https://github.com/ManuelSe/Neistra/issues/210#issuecomment-7818221212) · [#211 closed](https://github.com/ManuelSe/Neistra/issues/211#issuecomment-7818223103)

The parent remains open. Retire the owned Unit A checkouts and branches
after the documentation merge. Start the #206 and #204 identity contract
from the verified base before integrating #209.

## Unit B release evidence

[Neistra v0.47.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.47.0)
shipped on 18 December 2026. [PR #216](https://github.com/ManuelSe/Neistra/pull/216)
merged `d2c10d55` into `7268a370` at `8fca3b51` with identical candidate
and release trees. Scientific theory, scientific implementation, architecture,
performance, UI, UX and reference workflow specialist agents all passed the
candidate. Local review and specialist assessments were separate from GitHub
approval. There were no required checks, approvals or unresolved threads at merge.

Both candidate and merge passed 43 checks. The merge passed 5,937 backend
tests, 3,960 web tests and 413 desktop plus 354 mobile browser cases. All
75 existing exclusions remain. Paired assignment switching passed in both
orders. The geometry checks included 450 independent retained triangle
samples. Portable timing qualification passed. All 40 cold edits exceeded
two seconds. Strict timing remains unqualified.

Migration 0019 and schema 5 preserve assignments, pending growth and lining
surfaces. Both readers exchanged compatible archives under both suffixes.
The compatibility tool checks the additive assignment list against the
active designation before comparing lossless responses. It rejects any
loss of assignment information. The three public assets matched the local
files byte for byte. The ZIP contained 217 verified members.

Exit inspection restores the camera. Show all or crossing the compact
breakpoint can end temporary isolation with the zoom retained. Narrow
labels have tooltips. Row labels distinguish repeated inspection actions.
Larger lining scans remain a profiling opportunity.

[#206 closure](https://github.com/ManuelSe/Neistra/issues/206#issuecomment-7846033423)

[#204 closure](https://github.com/ManuelSe/Neistra/issues/204#issuecomment-7846035598)

[#209 closure](https://github.com/ManuelSe/Neistra/issues/209#issuecomment-7846038414)

## Unit C release evidence

[PR #218](https://github.com/ManuelSe/Neistra/pull/218) merged the
`feat/issue-205-prepared-chemistry` candidate `20e00ca8` based on
`a98ab04b` at `7806a60d`. The annotated
[v0.48.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.48.0)
tag points to that merge. Published 19 December 2026. The three public
downloads matched the local assets. The qualification ZIP contained
223 verified members.

Local review and all seven specialist agent assessments passed on the
same candidate. Scientific theory and implementation checked roles,
geometry, conflict controls and descriptor evidence. Architecture reviewed
cache identity and request retirement. UI and UX exercised the rendered
workflow. Reference review checked assignment and display behavior.
Performance confirmed portable qualification. Strict timing remains
unqualified. Median committed edits took 2.86 seconds on desktop and
2.04 seconds on mobile on the candidate. No required GitHub checks,
approvals or unresolved conversations remained at merge.

The candidate and exact merge passed 43 checks each. The merged run
passed 5,974 backend tests with 477 warnings, 3,971 web tests and
414 desktop plus 355 mobile cases. All 75 registered exclusions remain.
Earlier runs corrected an artifact argument in a test wrapper, an
incomplete test response and a zoom layout race. The measurement reader
check accounts for live, archive and reexport comparisons including
negative controls. An isolated worker shutdown timeout passed five
repetitions and the final gates with its original deadline. Both readers
exchanged projects under both archive suffixes at migration 0019.

Both inputs matched all 84 descriptor values and six drawings. The NAP
fragment reports 17 missing heavy atoms. Ser89 to FMN measured 1.513 Å
H–O and 177.08° at H. All four contacts per structure had verified
marker identities. Switching off markers preserved the clash exemptions.
Overlapping inputs can exceed 20,000 interaction records. Exclude an
overlapping entry and retry. A shared test of API and UI provenance
labels and comparative latency profiling remain optional improvements.

[#205 closure](https://github.com/ManuelSe/Neistra/issues/205#issuecomment-7862196421) · [#207 closure](https://github.com/ManuelSe/Neistra/issues/207#issuecomment-7862197235) · [#208 closure](https://github.com/ManuelSe/Neistra/issues/208#issuecomment-7862198051)

## Parent closeout

All nine children shipped. On desktop and mobile, both entry orders
passed assignment, exclusion during pending work, activation, pocket
and contact inspection, ethanol editing, undo, redo, save, reload and
reinclusion. The checks verified original hashes and recorded zero
excluded workspace reads or results. No project-wide filter demand was
needed. The project export and filter exceptions remain in force.

[Verified parent closure](https://github.com/ManuelSe/Neistra/issues/202#issuecomment-7862218182).
Unit A and B cleanup is complete. Retain the release evidence and
original uploads. Remove the remaining delivery worktrees and branches
after this receipt merges.
