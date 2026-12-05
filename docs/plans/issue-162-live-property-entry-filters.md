# Issue 162 — Synchronized name search and reversible current-property filters

## Status and identity

- Status: **Authorized within agreed scope; not individually reviewed**.
- Repository: `ManuelSe/Neistra`; [child #162](https://github.com/ManuelSe/Neistra/issues/162), required by [parent #11](https://github.com/ManuelSe/Neistra/issues/11).
- Parent contract: [finite program, shared contracts and release gates](issue-11-ligand-information.md); it owns exclusions, dependency graph, shared state/API/scientific identity and program ledger. Do not duplicate or weaken those contracts here.
- Authorization: owner's 2026-11-16 explicit plan-and-deliver invocation for parent11 and all eight required children; includes normal checkpoints/push/PR/review/protectedmerge/verifiedrelease/reply/ownedcleanup without another finished-plan approval. No claim of individually reviewed wording.
- Native prerequisites: #159, #160, both subsequently delivered. Intake assumed no delivered behavior. Current application merged in PR #185; v0.40.0 publication, complete anonymous body readback and final live metadata/notes checks are verified. This technical record precedes the final issue workflow.
- Initial intake base: `62623a169f4e27da259c40ba1e74b1935b7c7775`. Initial documentation refinement used master `b038e4e6cdb30cf4a296ca4dcd218a7ab5ced881`, whose released runtime was then 0.35.0. Delivered prerequisites were reconciled before implementation and final integration.
- Application delivery branch: owned `feat/issue-162-fairness-progress`, reviewed R `96f3334e`, merged runtime `9c1dfb1f`. Terminal documentation uses owned `feat/issue-162-release-closeout` through the normal protected process; it does not move the runtime tag. Parent Goal remains active throughout. Serial delivery remains #158 → #159 → #160 → #161 → #162 → #163; #161 is an integration predecessor, not an additional native issue dependency.

## Problem, accepted outcome, and requirement disposition

Synchronized name search and reversible current-property filters. Deliver this coherent slice while preserving parent exclusions, originals, current scientific facts and all existing retained user workflows. This plan is the child's contract; its issue brief is product input under the parent's explicit owner decisions.

| Requirement | Classification | Accepted treatment | Follow-up |
| --- | --- | --- | --- |
| One name model | Essential | Quick search and filtername synchronized; current display-name caseinsensitive substring,commaOR,trim/ignoreempty/deduplicate. Combine name AND enabledpropertyconstraints AND existing independent type/sort behavior. | Parent exclusions apply; no new delivery scope |
| Range and preset controls | Essential | Independentenable,inclusivemin/max unlessdefinitionstrict,slider+labellednumeric,units/help,reset/remove. Sharedregistry categoryorder/domains allow expansion outside initial metadata; never visible-dataset-only domains. Preset browsing requestsdependencies; explicit Apply/Reset ranges preserves manual choices and cache. | Parent exclusions apply; no new delivery scope |
| Current membership and restoration | Essential | Exact committed-input values only; stale, pending, failed and unresolved values never become zero. Use the detailed disjoint Matching/Excluded/Pending/Unavailable precedence below. Retire affected facts synchronously on source edits, Undo/Redo or designation changes; rename reprojects without chemistry. Show committed preview basis. Scoped clear restores rows without mutating visibility, selection or molecules. | Parent exclusions apply; no new delivery scope |
| Ownership and bounds | Essential | Project-session filters above responsive browser remount, reset on project switch/reload; local drafts. One cached client matrix and projection over bounded existing API batches for hundreds/thousands of entries; no per-entry/descriptor hook or repeated jobs while sliding. | Parent exclusions apply; no new delivery scope |

## Milestones and independently verifiable checkpoints

### C0 — Authorized planning

This scoped plan is persisted with the parent and siblings before code. Verify neutral naming, links, finite dependency order, unchanged runtime/versions/globalPLAN and a clean scoped diff. ParentC0 commit/push exact readback provides the planning handoff; continue delivery. Technical refinements for later contracts must be recorded before their implementation and preserve accepted outcomes.

### C1 — Domain and typed contract

Affected areas:

- shared browser-session name/filter store and pure projection over aggregate current results.
- ProjectBrowser range/preset UI plus bulk descriptor dependency scheduling.

Build a coherent tested contract, not disconnected stubs. Read current source and accepted decisions at start. Consult theory before method choice, architecture before durable/cross-layer changes, implementation for science and reference/UX/UI before workflow/control changes. Record exact module/test names and focused commands with evidence as code lands. Run `.venv/bin/uv run ruff check .`, `.venv/bin/uv run mypy apps/api packages/neistra_core packages/neistra_demo_plugin`, affected unit/integration/scientific tests, web lint/types and affected Vitest suites; where no Python change, record reason rather than fabricate a scientific pass. Significant domain logic gets independent negative/boundary oracles. Update plan/concisePROGRESS and append material DECISIONS. Commit real passing state with Conventional Commit and child reference.

### C2 — Complete accessible vertical workflow

Integrate current application state/API/viewer/UI and significant native tests. Acceptance:

- AllnameOR/propertyAND boundaries,empty/duplicates/case,enabled/strictlimits,manualpresetpreservation,rename/results/clearrestoration.
- Native rapideditstaleretirement/newinclusion,Undo/Redo,synchronizedcontrols,previewbasis;1000entryrequests/jobs/DOM/memory bounds and measuredslider responsiveness.

Run all applicable lint/type/unit/build commands plus focused native files for the new workflow and relevant existing regression files. Tests must exercise real rendering/trusted inputs where applicable, both themes, keyboard/touch/narrow layouts and actual100%/200% zoom, cancellation/focus/recovery and held stale completions. Preserve existing test assertions/exclusion identities and production bounds. Record exact new files and invocation vectors in the evidence log; hypothetical future results are not passing evidence.

### C3 — Measured bounds and complete final candidate

Measure representative workload and work/resource/request/DOM bounds before any optimization, comparing equivalent sources/fixtures for claimed improvements. Use parent D148 timing policy and required qualification recipe, including frozen installs, entire scientific/frontend/native suites, migrations, actual preceding tagged readers both directions/suffixes, new-state retention/corruption, production/version/license/legacy checks. Prepare consistent final versions first. Every candidate gate starts clean, records source identities/raw lossless logs, stops on failure/drift and preserves diagnostics. Fix failures and revalidate without weakening acceptance.

### C4 — All-seven review, normal merge and verified release

Review complete diff/newfiles against actual master. Obtain every specialist's independent same-candidate PASS/justifiedNOT_APPLICABLE, address consequential findings, renew affected evidence and all-role reconfirmation after changes. Push only then, exact remote readback, normal PR/review/merge with required remote reviews/checks/protection/conversations satisfied. No `Closes` keyword for child/parent; explicitly close child only after its exact merged master receives a fresh complete gate and annotated release/assets/publication/reply readback. Keep parent open for entire program. Final163 qualifies complete integrated parent acceptance before parent reply/closure and Goalcompletion.

## Cross-cutting implications and decisions

Parent owns shared scientific/identity/freshness/preview/job/filter boundaries.156/157 use transient application state and current existing durable measurements;158 introduces typed designation with explicit durable migration/history/archive/old-reader no-loss-or-safe-refusal qualification;159 owns descriptor/settings/cache/artifact/scheduler persistence; later UI consumers do not become scientific authority. Every technical schema decision must include exact version/head/remapping/downgrade/oldwriter tests before dependent code. Original uploaded artifacts are immutable. Missing chemistry/geometry is unavailable with reason, never an inferred neutral value or zero. Preview unavailable is an accepted truthful initial policy; filters use committed structures, not checkpoint-save state.

No new dependency or broader acquisition/CCD/preparation/interaction diagram/metadata/superposition redesign is authorized. Parent164/165/153 exclusions remain open; saved data is preserved even where163 removes creation UI. Keep restricted reference identities and source links outside repository artifacts.

## Verification and release plan

Provisional pre-1.0 minor **0.40.0** from the preceding serial release, rechecked for actual compatibility/collisions at preparation. Current-display-name comma-OR matching deliberately replaces the old filename-inclusive whole-query behavior; this is a user-visible semantic change, not a purely additive claim. Update all five authoritative version sources together at release preparation; no C0 version changes. Exact migration/schema head depends on this child and previous delivered units, recorded before code and tested, never assumed from initial0015.

Use complete current release gate and actual preceding source-bound producer/readers rather than historical case counts. Include this child's new state and existing rich/connectivity/editing families. Portable timing is not strict-host certification. Seven specialist assessments supplement tests/self-review and do not replace GitHub-required human approvals. Publish qualificationZIP plus checksum/package sidecars per existing verified convention and anonymously verify all hashes/CRC. Immutable tag targets exact qualified merged master; terminal receipts use assets/issue reply or normal documentation PR without moving tag.

## PR, closeout and cleanup

Proposed PR title: `feat(ligand): synchronized name search and reversible current-property filters`. Base master, normal history-preserving merge. Include implemented/simplified/deferred/rejected requirements, migrations/reader compatibility, actual evidence, known scientific/performance limits, `Refs #162` and `Refs #11`. Never accidentally close parent at merge. Recheck current remote protections/checks/reviews before action. After verified release, one final child reply records PR/merge/version/release/compatibility/verification/scope/followups; verify reply and explicit child closure. Update parent ledger. Remove only delivered owned branch after its publication/reply/cleanup checks and when not used elsewhere; preserve other sessions.

## Progress, evidence and completion log

| Stage/candidate | Changes/decisions | Evidence | Limitations / next action |
| --- | --- | --- | --- |
| Intake; base62623a16 | Child body/native membership/prerequisites and parent authority reconciled | Authenticated2026-11-16 reads; parent scope snapshot | Planned only; no implementation test/review/PR/release. Begin in dependency order. |

### Pre-code refinement — shared projection, counts and qualified presets

Read-only architecture, workflow and reference assessments of `a4190bdf` refine
this contract before code. They do not establish an implemented filter or qualify
future performance. Reconcile with the actually delivered #159/#160 contracts.

Move name/property filters and existing independent type/sort into one project
session owner above responsive browser mounts. Preserve across collapse/resize;
reset on project switch/reload. Keep existing sort comparisons and stable ID ties.
Preserve the typed search text/caret while normalizing terms for matching. Numeric
fields provide a complete keyboard/touch alternative to sliders. Invalid temporary
numeric input must not become zero, swap bounds or silently replace the last valid
applied constraint; expose validation until the draft is valid.
The accepted current-display-name search deliberately replaces the old filename
matching behavior. Neither filtering nor a hidden result prunes canonical
selection, changes visibility/designation/groups or retargets the inspected entry.

Use #159's committed aggregate matrix, joining each row to current entry and exact
instance/source/membership plus its scientific stamp. Current project names remain
authoritative during rename. Query identity excludes slider bounds, name, sort and
unrelated project revisions. Coalesce descriptor demand from settings, sidebar
profile, browsed preset and active constraints; never create per-entry/per-property
observers or jobs. The proposed 200-entry page/five initial reads for 1,000 entries
must be measured before adoption. Debounce slider drafts/projection only; mask
incompatible source rows synchronously. Preview does not invalidate committed
matrix data and its committed basis remains explicit.

Partition counts over all project entries in this order:

1. A known name/type failure or a current numeric-constraint failure is Excluded,
   even when another required value is pending or unavailable.
2. Otherwise a required terminal unavailable/error/unresolved value or unsupported
   source domain is Unavailable.
3. Otherwise a required pending/stale/running value is Pending.
4. Otherwise the entry is Matching.

The four counts are disjoint and sum to the denominator. With no active property
or domain constraint, an entry without an eligible ligand is not excluded on that
basis. Never use stale numbers or convert missing values to zero. Explain the
active type scope when it still excludes entries after clearing other filters.

Browsing a preset may request bounded dependencies and preview its definition,
but does not change applied constraints. Explicit Apply installs registry numeric
bounds, exact operators and typed source-domain conditions together. In particular,
the named Teague adaptation retains its no-formally-charged-atoms domain; copying
only MW/logP ranges would misrepresent it. Unsupported representation is Unavailable,
not a numeric failure. Qualified individual descriptors remain usable in custom
numeric constraints.

Manual range edits/disabling mark the result Custom ranges while retaining any
applied domain as a visible constraint. Provide explicit scoped removal of that
eligibility requirement, preserving numeric ranges while removing the profile
claim. Reset to preset restores its bounds/operators/domain. Clear property filters
removes ranges and domain; Clear search and property filters also clears name.
Both retain independent type/sort and molecular visibility/selection/cache. Avoid
an ambiguous Clear all action with additional effects.

Acceptance adds count precedence/denominator, unsupported domains, strict boundaries
without display rounding, manual edits and domain removal, mixed/reordered pages,
rename and stale completion races, filtered inspected/selected entries and group
actions. Verify shared controls through responsive remounts, resets on project
switch, preview Cancel/Apply, and the measured 1,000-entry request/job/DOM bounds.
Sliding or typing must cause no molecular reads or chemistry jobs. Coordinated
criteria are reference-informed; this non-mutating projection and automatic
current-input retirement are explicit original application behavior.

## C0 technical refinement — 2026-11-18

This section resolves the compact requirement table into an implementation contract.
It records seven early specialist planning consultations: scientific theory,
scientific implementation, software architecture, performance, UI, UX and documented
reference workflows. These are planning inputs, not final implementation verdicts,
runtime accessibility evidence, human approval or release qualification. Public
comparison evidence supported coordinated name/property criteria, explicit operators
and reusable criteria narrowly; currentness, batching and retained-inspection details
remain original product decisions. Identifying research sources stay in conversation.

The accepted scientific methods, parent dependency graph and exclusions are unchanged.
There is no #162 application implementation in this checkpoint. Local #159–#161
preparation is not a delivered dependency. Reconcile actual released #159/#160 and
the chosen serial #161 predecessor before final integration, review, PR and release.
The prepared #159 ALL8 performance run remains unexecuted; no wave size, admission
constant, speedup or 1000-entry scalability result is accepted by this plan alone.

### Ownership, authority and lifetime

Implement one project-visit `ProjectPropertyMatrix` owner above responsive browser
mounts. Project DTOs own molecular identity; guarded backend property reports and
source proofs own calculation facts. The matrix owns revocable current cells,
acquisition progress and scheduling. Browser rows, ordering, counts and any hint
about an inspected entry outside the result set consume one projection. The matrix
must not derive molecular truth from the viewer or the sidebar's paused preview.
Show the concise basis message “Filters use committed structures”.

Capture opaque project-visit identity, entry identity, current and original artifact
identities, instance/membership identity, method/library/policy identity and a per-row
source epoch for every acquisition. A real project switch or reload creates a new
visit and resets view criteria. A → B → A navigation must reject work captured by the
first A. Responsive remounts preserve the current visit, criteria and sort. Predicate
and draft generations are separate from source epochs: changing a bound cannot erase
scientific facts or make an old source current.

Keep at most one current source/method record per current entry, at most fourteen
compact outcome cells and bounded acquisition metadata. Remove deleted rows, prior
source records and past visits. Do not retain original bytes, full response graphs,
unbounded error trees or historical reports. Qualified cells may survive backend
cache eviction while their exact committed ownership remains valid; an artifact
replacement still needs fresh source verification before semantic reuse.

### Existing constraints and one rotating bulk consumer

The prerequisite API has no whole-project matrix endpoint or cursor. Property READs
do not enqueue chemistry. A consumer PUT replaces its complete source/descriptor
membership; it does not append a page. Membership or coverage changes advance its
generation and clear failures. An identical body at the same sequence renews its
lease while preserving generation and the failure latch.

| Established bound | Contract to preserve |
| --- | --- |
| Request entries/descriptors | At most 200 entries and 14 descriptor IDs per request |
| Atoms | At most 16,384 per source and 65,536 summed membership atoms |
| Verified bytes | 64 MiB per source-verification operation |
| Artifact size | Production permits 64 MiB per individual artifact; current plus original can exceed one operation even for one entry |
| Lease and consumers | 60-second leases, 64 globally live consumers, 256 retained consumer records |
| Demand and work | 4,096 summed demanded entries globally; eight worker sources per materialization batch |
| Content cache | At most 2,048 items / 16 MiB, with at most 128 KiB per report envelope; live bindings pin matching content |

Use one reusable bulk consumer, distinct from the sidebar's independently prioritized
active-entry consumer. Bulk requests carry `active_entry_id: null`. Read first,
reuse qualified warm or partial coverage, and demand missing dependencies in stable
rotating waves. Dependencies are the union of enabled numeric criteria, any retained
domain carrier and the browsed profile. Acquire eligible resolved entries throughout
the project independently of name/type criteria, visibility and viewport position.

Keep a wave's membership/body stable while it is active. Poll READs and renew the
same sequence/body; do not PUT away every terminal row on each poll. Replace the bulk
demand once at wave completion or on an actual source/dependency change. Replacement
affects pending captures co-owned by that consumer; it is not independent per-entry
cancellation. Preserve existing fair scheduling and active-sidebar priority.

Release on idle, Stop updates, project departure and teardown. After an uncertain
release, reuse only after acknowledgement or expiry; do not allocate a chain of new
consumer IDs or accumulate leases. Never keep a persistent lease for every project
page. Measure an admissible wave below every limit, accounting for maximum envelopes,
retiring-wave overlap, pinned content, foreign consumers and sidebar headroom. Two
hundred maximum envelopes alone exceed the 16 MiB cache. The entry DTO has no reliable
artifact-byte sizes, so atom/entry counts cannot prove byte-budget admission. Foreign
pressure can still cause truthful unavailability; do not relax production limits.

### Publication, physical retirement and bounded recovery

Publish numeric cells only from a fully qualified property READ captured for the
current row basis. Consumer responses provide progress and valid typed facts, then
trigger a fresh READ; they cannot directly publish numbers or recover a failed row.
Apply the canonical D-198 physical-source retirement contract from the reconciled
prerequisites synchronously to all matching source aliases. Only a genuine matching
READ started after the newest failure may recover that row. Candidate reports,
demand responses, manual refresh intentions, timestamps and a report's own
`input_hash` cannot establish source currentness.

Use per-row epochs. If a response contains a valid physical failure for A and
independently current qualified data for B, emit A's canonical retirement before
publication, retire A, and continue to accept B safely. A transport failure or one
row's physical failure must not advance a shared all-project recovery epoch or erase
unrelated current rows. The sidebar singleton's existing refresh-fence policy need
not change merely to support aggregate retention.

A semantic mismatch can reject an entire batch with HTTP 409. Refresh the actual
project DTO once and replan changed membership; if necessary isolate still-conflicting
members with bounded subdivision. A whole-batch 409 proves no individual physical
failure. Do not retry an unchanged complete batch indefinitely or invent damage.

For source-verification byte capacity only, add an optional nonphysical row hint
`read_constraint: { code: "verification_batch_bytes" }` at the existing capacity
branch. Preserve existing status, reason and physical `source_failure` behavior.
This hint grants scheduling information only; it conveys neither numeric authority
nor physical failure/recovery. Invalid metadata, generic 503s, transport/worker faults
and chemistry failures do not receive it. Never classify free-text reasons by regex.

Split only deferred rows carrying that exact validated hint, retain any successful
prefix, and bound subdivisions until a singleton is either read or terminally
Unavailable with its reason. An individually legal current/original pair can remain
unfittable. Generic retry is not a substitute for this finite path. No new chemistry
method, durable matrix schema, job platform or resource-limit relaxation is authorized.

### Shared qualification and exact comparisons

Extract the existing Session/profile rules into shared pure qualification seams,
then make existing consumers delegate. Planned responsibilities are
`qualifyDescriptorReport(raw, registry)`, `qualifyPropertyRow(raw, capturedBasis)`,
`decodePhysicalSourceFailure(raw, capturedBasis)` and
`compareNumber(value, operator, limit)`; these names describe responsibilities and
are not evidence that modules already exist. Do not add a third validator, another
chemistry kernel or a Python numeric-filter engine. Ownership proof remains outside
the pure report validator; self-consistent report hashes cannot prove currentness.

Qualify the aggregate envelope too: exact project, bounded arrays, unique requested
identities and no unexpected, missing, duplicate or conflicting row identities.
Join by captured identity rather than response order. Reject an entire malformed
incoming row; do not salvage its cells, new coverage, domain facts, physical facts
or recovery authority. Independent previously READ-qualified cells remain available
through a generic refresh failure or rejected incoming row while exact ownership
remains valid and no canonical physical failure occurred. An accepted coherent
Unavailable/error outcome supersedes the affected old cells.

Do not merge across `input_hash` or incompatible report headers. Within the same
hash, model and charge facts must remain coherent; replace an incompatible cohort
safely rather than assembling a scientifically contradictory report. A ready row
means requested coverage is terminal, not that every descriptor is numeric. Pending
partial coverage can already satisfy active constraints when missing descriptors
are unrelated. An unavailable model may retain independently qualified observed
counts and atomic charge; a ready graph-dependent value under that model is invalid.
`qualified_representation` is not a blanket `model_status` gate for custom count or
charge filters. Preserve all existing model/charge contradiction checks.

Align shared frontend numeric qualification with the existing backend policy:
finite values only; nonnegative values except signed charge/logP; counts as
nonnegative safe integers; formal charge as a signed safe integer; fraction sp3 in
[0, 1]. The current frontend's looser negative-value check is a consistency gap,
not evidence of a reachable backend defect. Do not edit frozen predecessor sources.
Use exact strict/inclusive comparisons without display rounding, epsilon or hidden
unit conversion. Registry units remain authoritative: molecular weight g/mol, TPSA
Å² and charge in elementary-charge units. Metadata domains are slider scales only,
never implicit filter bounds or estimates from currently visible entries.

Mandatory per-value qualification cannot be removed. An additional applied profile's
source-domain condition can be removed explicitly, after which the criteria claim
is Custom ranges. For Teague's uncharged domain,
`contains_formally_charged_atoms === false` is required. Net charge zero, null and
falsy conversion do not prove it. Null in a current report is terminally unknown;
absence of a report may still be Pending. If all numeric ranges are disabled but
the domain remains, retain the applied profile's existing nonempty dependency set
as its report carrier: an empty-descriptor READ returns before source verification.
Removing that extra domain removes its dependency contribution and profile claim.

### One exhaustive projection and precise counts

Evaluate all current project entries once against the applied criteria. Counts are
disjoint and sum to the total current entry count. Apply this order:

| First applicable condition | Bucket |
| --- | --- |
| Known current-name/type mismatch, or an independently qualified numeric violation | Excluded |
| Otherwise, terminal required value/error or unsupported/unknown terminal extra domain | Unavailable |
| Otherwise, required current coverage is still missing or scheduled | Pending |
| Otherwise, all active conditions pass | Matching |

Domain incompatibility alone is not a numeric false result. With strict MW < 400,
MW 400 and an unsupported charged domain are Excluded because the qualified range
already fails. A charged atom fact of true, even with net charge zero, and passing
ranges yields Unavailable. Preserve the named profile's own overall domain-first
verdict; filter bucket derivation is a separate presentation contract. With no active
property or domain criteria, unresolved entries are Matching when name/type pass;
unrelated prefetch and sidebar status cannot alter that result.

Source changes, edits, Undo/Redo and designation changes synchronously retire affected
facts and schedule current acquisition. Rename reprojects the current display name
without recalculating chemistry. Clear property filters removes numeric and extra
domain criteria. Clear name and property filters additionally clears synchronized
name text. Both preserve independent type/sort, cache, molecules, visibility,
selection, designation, history, groups and inspection. No unqualified Clear all.

### Drafts, presets, controls and recovery

Keep one raw name string shared by quick search and the Filters section; preserve
caret and typed text. Derive case-insensitive comma-separated OR terms by trimming,
ignoring empties and deduplicating. Match current display names only. Combine name,
enabled property predicates and independent type with AND. Lift sort into the same
project-session owner while preserving existing comparisons, ties and group behavior.

Add new custom rows disabled with empty bounds and “Set a limit to enable”. Enabling
requires at least one finite bound. Clearing the last bound, a partial numeric token
such as `-`, or min > max is invalid draft and retains the last valid applied
predicate. Never coerce blank to zero, swap endpoints, silently disable a range or
create an implicit qualified-presence filter. Explicit Disable removes its effect.

Keep browsed profile identity/preview, applied criteria, retained Reset definition
and extra source-domain conditions distinct. Browsing requests dependencies for all
resolved entries, without Apply, overwriting custom bounds or deleting cache. Explicit
Apply or Reset installs defined operators, ranges and domain. Manual changes show
Custom ranges; any retained extra domain stays visible and removable. Valid bounds
outside initial metadata expand the plotting scale without changing the predicate.

Use existing icons and native controls. There is no existing slider primitive:
use separate labelled native Min/Max range controls plus fully usable numeric inputs,
not overlapping improvised thumbs or a new dependency. An absent bound's slider is
inoperative and must not fabricate a thumb value. Expose strict/inclusive operators,
registry units, concise help and distinct Enable, Reset and Remove actions.

Use a compact labelled Filters disclosure with active count. Bound the editor's
scrolling height while keeping search, disclosure, summary and results usable.
Existing nonshrinking browser controls and resize minima cannot be allowed to
starve results at short heights, 320 CSS pixels or actual 200% zoom. Preserve focused
input, caret, draft and reading position as facts arrive. Coalesce polite status
announcements; do not announce every drag tick. Recover focus deliberately after
removal/collapse. Qualify both themes, keyboard, coarse 44-pixel targets and actual
100%/200% zoom. Do not reuse the inspector reading anchor without checking browser
ownership and scrolling behavior.

Stop updates affects only matrix work. Keep current qualified values and criteria;
unfinished cancelled cells become Unavailable with “Update stopped”. Changing name,
bounds or sort does not resume stopped work. Explicit Retry or a genuinely new
molecular source may acquire again. Pure predicate interactions cause zero additional
READs, demand replacements, consumer allocations or chemistry jobs. Existing
background polling/renewal may continue; measure causal work rather than requiring
all network traffic to cease.

### Measurements, acceptance evidence and final gate

Project entries/groups currently render directly; only the component hierarchy is
virtualized. Measure the existing browser at actual 100 and 1000 entries before
choosing indexing, entry windowing or admission constants. Preserve group ownership,
group actions, drag/drop, range/keyboard selection and inspection. Do not claim that
the existing hierarchy proves entry DOM is bounded.

| Qualification family | Required evidence |
| --- | --- |
| Scientific projection | Exact strict/inclusive boundaries, malformed reports/envelopes, partial/model/charge contradictions, domain-only and zero-criteria behavior; exhaustive bucket sum |
| Authority and recovery | Edit/Undo/Redo/rename/designation, canonical failure aliases, healthy B beside failed A, held/reordered/duplicate responses, Stop/Retry, expiry and project ABA |
| Acquisition | Repeated/distinct/mixed resolved and unavailable 100/1000-entry sources, browsing without Apply, categories outside the current browser view, large originals/reports, foreign pins and active sidebar under bulk |
| Resource accounting | Requests, IDs, atoms, verified/response bytes, allocations, replacements, renewals/releases, live consumers, work order, cancellations, rejected stale work, cache/content/proof/pin bytes and capacity failures |
| Browser resources | Entry/group DOM, retained rows/reports/visits, projection/render time, long tasks, heap, process CPU/RSS, actual affinity and cgroup quota |
| Interaction | Input → painted draft/thumb, input → applied predicate and input → settled counts, each including debounce; both themes, short/narrow/coarse input and actual zoom |

Use the existing D-148 portable mode (`NEISTRA_PERFORMANCE=0`) and strict reference-host
qualification separately. Preserve the accepted strict targets: feedback/cache
≤ 100 ms, cold ≤ 2 s, and bulk active ≤ 5 s; do not invent a new slider deadline. The old
#159 probe's cold median 2057.95 ms / p95 2242.60 ms did not meet a 2 s comparison;
it is not evidence of a new pass. Five cold contexts and twenty warm observations
are proposed sampling, not executed results. First qualify delivered APIs, then
correct matrix acquisition, then compare pure projection on equivalent fixtures.
No whole-project reacquisition for one changed source and no historical-visit growth.

Before declaring the feature ready, run applicable focused and complete gates on
the actual integrated final candidate, inspect the full diff/new files and obtain
all seven specialist PASS or justified NOT_APPLICABLE verdicts for that same
candidate. Refresh affected evidence and every role's confirmation after changes.
Protected merge, exact merged-master qualification, annotated tag/release/assets,
remote readback and explicit child closeout remain mandatory. Parent #11 and its
single durable Goal remain active until all eight children and parent closeout pass.

| Stage/candidate | Evidence and limits | Next action |
| --- | --- | --- |
| Technical C0; b038e4e6 | Seven early planning consultations; documentation-only contract and D-200. Application remains released 0.35.0; no #162 code, native/performance run, final verdict or publication. | Review scoped documentation, reconcile delivered prerequisites and serial predecessor, then implement C1 under this contract. |


### Released prerequisite reconciliation — 2026-11-25

The owned162branch integrates actual terminal master5da5d465, whose released runtime
is c6f3e283 / annotated7e535c06 / v0.38.0. Thus159and160 are delivered prerequisites;
their native graph and accepted constraints remain unchanged. Preserve both the
incoming pre-code refinement and the detailed D-200 contract above. All application,
configuration, scientific fixtures and qualification bodies at this preparation
checkpoint must equal that actual master. No162filter implementation, API hint,
admission size, performance result or release is established by integration.

Parent-authorized independent preparation can proceed during161qualification in
its separate frozen checkout. Delivery remains161→162→163. Reconcile the actual
released161 implementation and source-qualified public039baseline before final162
integration, full qualification, review, PR and release. Never borrow its unreleased
local candidate as a delivered predecessor or modify its running source environment.
No dependency, version, schema or production-limit change is introduced here.


### C1 actual-contract implementation boundary — 2026-11-25

Fresh read-only scientific theory and architecture consultations inspected the
reconciled released 0.38.0 sources. Begin with shared qualification and exact
comparison used by the existing singleton Session and profile evaluator, followed
by pure filter criteria and exhaustive projection contracts. This is a coherent
C1 foundation; the matrix acquisition owner and filter UI remain later work.

Create `ligandProperties/qualification.ts` and `ligandProperties/comparison.ts`;
make the existing consumers delegate. Preserve their ownership, currentness and
recovery fences. Consolidate the union of existing report protections, including
model/graph and charge contradictions, exact captured-source row/envelope identity,
finite numeric domains and compatible coverage cohorts. Raw self-consistency is
not current-source authority. A malformed row grants no partial cells or physical
facts. Do not assemble incompatible model/charge headers merely because hashes
match. Keep the singleton's existing generic-failure fence; future matrix retention
of independently guarded old cells has a separate owner.

The backend rejects negative ready descriptors except signed charge and logP.
Reject negative MW/TPSA/refractivity in shared qualification. Safe-integer limits
are a frontend exact-representation safeguard, not a newly claimed backend bound.
Repair nominal fixtures with impossible charge headers or nondigest bindings;
retain adversarial invalid cases. Replace the negative-refractivity plotting
fixture with a positive value outside the display domain, preserving clipping
coverage and legitimate signed charge/logP behavior. No chemistry method changes.

Pure `entryFilters` types/criteria/projection consume already guarded compact
current outcomes and current entry metadata. They never publish a raw report or
derive currentness from its hash. Keep exact operators, name-OR/property-AND,
four-bucket precedence, draft/preset/domain transitions and scoped clear semantics.
Reuse shared registry definitions/dependencies and the exact browser sort comparator;
do not derive filter buckets from the profile's domain-first overall verdict.
No UI, API byte hint, wave size, network owner, resource certification or performance
claim belongs to this first extraction. Actual released161 integration and complete
final qualification remain required.


### Local C1 foundation checkpoint — 2026-11-25

The isolated actual038 integration now has shared qualification/comparison,
Session/profile delegation and pure criteria/projection code. There is no matrix
owner, acquisition or filter UI yet. Captured basis and raw self-consistency are
distinct from future owner currentness. Existing singleton recovery remains intact.

Shared extraction passes567focused cases/13files, including115new boundary
controls. Integrated qualification passes2050frontend cases/145files, typing,
lint and build; pure criteria/projection pass49cases. Independent scientific
review requires both present bounds in both scale extrema. The two new oracles
fail against the former implementation and pass after correction; reassessment
passes the scoped C1 contract. Historical failed attempts remain retained.

The [C1 checkpoint](../assets/entry-filters/c1-foundation-checkpoint.json) binds
source and verification identities. This is a local passing checkpoint only:
all-seven final feature review, native/performance evidence, released161/public039
reconciliation, full gates, PR/merge/release and closeout remain unfulfilled.


### C2 actual-contract entry — 2026-11-25

Read-only architecture and performance consultations inspect local39947e9a and
actual delivered038 API/cache/source-verification behavior. D-200 records the
concrete owner/lifecycle and finite recovery boundaries. Begin with the optional
capacity scheduling hint and pure matrix lifecycle controls. Proposed responsibilities
are matrix.ts, matrixAcquisition.ts and useProjectPropertyMatrix.ts; these names
are design boundaries, not implemented behavior at this record.

The capacity seam preserves original status/reason/source_failure and adds only
optional typed read_constraint: verification_batch_bytes when the existing aggregate
verification operation reports capacity=True. Validate/preserve it at shared row
qualification; reject malformed or contradictory rows without losing healthy
independent rows. No resource-limit, endpoint, chemistry, version or durable-schema change.

No fixed wave size is accepted. Account for effective all14descriptor coverage,
cache pinning, sidebar/foreign headroom and unknown artifact bytes. Independent
serial renewal must not wait behind foreground READ progress. Existing1000entry
evidence uses five consumers and cannot certify this rotating owner. Pure owner
acceptance includes actual visit ABA, held READ/PUT, row-local physical retirement,
post-failure READ recovery, Stop/Retry, uncertain release/expiry, exact hinted
subdivision, finite409isolation and zero acquisition changes from predicates.
Actual acquisition/UI, measured admission, native workflows and all final gates
remain unimplemented or unqualified. Independent preparation preserves161's frozen
qualification sources and environment; release order remains161→162→163.


### Local C2 authority checkpoint — 2026-11-25

The optional typed capacity hint is implemented exclusively at the existing
aggregate verification-capacity branch. Shared row qualification rejects malformed
or contradictory hints. A shared cohort compatibility predicate and compact
coverage adapter preserve scientific rules and exact terminal outcomes.

The pure ProjectPropertyMatrix distinguishes READ and consumer captures, guards
opaque visits/current sources/row epochs/failure tokens, retires physical facts
before healthy-row acceptance and keeps local acquisition state out of scientific
coverage. Stop pauses all existing rows; only a changed molecular source or explicit
Retry reopens the appropriate work. It is not yet a transport or UI integration.

Current verification passes46matrix/compact controls,130focused Python cases,
2119frontend cases/147files, lint, typing and build. Independent architecture and
scientific scoped reviews pass after a concrete availability-notification correction.
Three subscriber regressions fail before the correction and pass afterward;
retained capacity tests confirm a hint cannot recover physically retired numbers.
The [authority checkpoint](../assets/entry-filters/c2-matrix-authority-checkpoint.json)
binds all10changed source bodies and raw verification evidence. Earlier failed
checks remain retained without changing their status.

C2's complete accessible vertical workflow remains open: actual workspace/cache
ABA observation, rotating lease/serial renewal, finite hint and409recovery, measured
admission, filter controls/native workflows, actual released161 integration and
all final feature/release gates are still required. No fixed wave, speedup or
strict-host result is established by this local checkpoint.


### Descriptor-local uncertainty and bulk lease checkpoint — 2026-11-25

Further independent controls expose missing cases in the prior local owner: a
request-scoped MW failure incorrectly makes new TPSA terminal; physical retirement
can lose its source-wide reason through nonreport responses or artifact aliases.
The correction introduces nonnumeric unverified local cells, Pending for new
descriptors and an explicit physical latch preserved across the same artifact tuple.
Domain carriers remain alternative header opportunities, not chemical predicates.
Eleven original failures/36passes become85focused passing owner/projection/compact
controls. Scientific and architecture reassessments pass the exact correction.

The standalone RotatingBulkLease adapter now owns one serialized mutation slot,
coalesced desired waves, independent same-sequence renewal, higher DELETE fences
and explicit uncertainty. Its39initial controls include a meaningful unsafe-ACK
negative control. Independent architecture review finds deleted-project recovery
can spin DELETEs; three additional controls fail before exact typed project-absence
handling. All46adapter controls pass afterward, with independent reassessment.

Unknown allocation IDs remain quarantined for this adapter instance under the
existing API. READ-only reuse remains possible; explicit session/reload recovery
is required for new bulk allocation. Do not disguise a client timeout as confirmed
expiry. Exact project_not_found differs because authoritative project checks and
consumer FK cascading prove absence. D-200 records both paths and their limits.

Integrated verification passes2185frontend cases/148files, typing, lint and build
with seven current source bodies fixed. Earlier130focused Python cases remain
valid because their API/schema source is unchanged. The
[lease and uncertainty checkpoint](../assets/entry-filters/c2-lease-uncertainty-checkpoint.json)
binds raw checks, original failures, source bodies and actual scoped assessments.
This remains preparatory: the acquisition controller, real workspace/cache bridge,
measured admission and filter UI still need implementation and final qualification.


### C2 — Real bridge and scheduling preparation, not yet qualified

The69f1c312 checkpoint remains the last passing integrated source. Two new files
implement the real workspace/cache bridge and its QueryClient/Zustand harness.
No App/filter controls or transport are wired. Validation is deliberately pending
while the isolated161performance campaign runs; no new test pass is claimed.

Further architecture consultation records the bounded scheduling seams in D-200:
qualified pending/READ-terminal dispositions, per-row attempt identities, guarded
post-retirement tokens and terminal singleton byte-hint handling. These prevent
whole-project restart, physical-failure self-pumping and unguarded ticket reuse.
Scientific qualification remains shared and unchanged. The implementation worker
owns only matrix.ts and its existing test file for this preparation; bridge files
remain frozen. Fixed-source validation and independent assessment follow before
any readiness claim. No admission or polling constant has been qualified.


Scheduling refinement: required coverage, not producer-wide completion, determines
whether a qualified READ attempt needs further work. Preserve partial cells and
terminal per-descriptor outcomes. Consumer progress requires a fresh READ and
never qualifies numbers. Guarded post-retirement tokens from either own READ or
consumer facts prevent self-pumping without introducing a recovery bus. These
interfaces remain preparation until fixed-source checks and review are complete.


### C2 — Passing canonical bridge and scheduling checkpoint

The four-file candidate passes211focused cases,2,235web cases/149files, typing,
lint and build. Actual independent architecture and scientific reassessments pass
the corrected bounded scope. The initial fixture contradiction and six lint errors
remain retained, as do four meaningful review controls before correction.

All coherent nonphysical consumer statuses now signal a fresh READ rather than
scientific settlement. Singleton capacity uses its qualified producer reason.
Guarded row-attempt identities and partial required coverage preserve scientific
authority and prevent global reacquisition. The bridge observes actual canonical
cache/store transitions, and teardown preserves the shared inventory owner.

The checkpoint records preparation only: no App/transport/filter UI is wired, no
admission or polling policy is qualified, no actual161/public039 prerequisite is
claimed, and no final feature gate, PR or release exists. Versions remain0.38.0;
backend science, dependencies and schema0017 are unchanged by this checkpoint.


### C2 — Standalone acquisition-controller checkpoint, 2026-11-25

Against b778e266dd775958eff078640d5c7f46dfa98f01, two new files implement and
exercise ProjectPropertyAcquisition. It owns one retained lease across immutable
matrix/refresh bindings, serial READ-first progression and individual attempt
ledgers. Stable waves preserve completed members and qualified partial coverage.
Only matrix-qualified deferred subsets and exact typed source conflicts enter
finite subdivision; healthy rows and unrelated waves remain independent. Consumer
responses cannot publish numbers or recover a physical latch. No App/UI integration,
production admission or polling default is included.

Read-only architecture review finds an accepted demand can commit while its PUT
acknowledgement remains held. The new regression fails against the original source:
READ publication waits indefinitely. Initializing the READ deadline at actual PUT
dispatch fixes that defect; renewal retains an earlier due time. A qualified READ
can now reach READY before the held acknowledgement, whose late completion cannot
overwrite it or allocate a duplicate consumer.

The original focused run records 36 passes/two failures caused by positional response
fixtures assigning a later root's response to the active wave's poll. Actual body
traces are preserved; body-specific fixtures retain the same reuse/isolation
acceptance. Launcher exit127 attempts are recorded separately. The meaningful
held-PUT red, corrected controls and complete raw histories remain available.

Fixed-source validation passes 183 focused cases across four files, including
40 controller cases, then 2,275 frontend cases across 150 files, typing, production
build and project lint. All 409 frontend/configuration source hashes match before
and after integration. The
[controller checkpoint](../assets/entry-filters/c2-acquisition-controller-checkpoint.json)
binds both source bodies, exact commands/log hashes, review provenance, failures
and a small evidence ZIP with a per-member SHA/size manifest.

The actual scoped software-architecture assessment passes the corrected controller
and independently reads back the integrated receipt. Its primary-recorded provenance
is explicit; it is neither all-seven final review nor human/GitHub approval. No
backend/native/performance gate is claimed by this checkpoint. Existing resource
limits, shared scientific methods, versions0.38.0 and schema0017 are unchanged.

Remaining work is App binding, measured admission/polling and accessible filter
controls/native workflows, followed by actual released161/public039 integration,
complete qualification, all seven same-candidate verdicts and normal protected
publication/closeout. The parent Goal, order and exclusions remain unchanged.


### C2 — Project-session criteria source preparation and retained first checks

The local7ae3ac1checkpoint preserves the standalone controller and actual183focused/
2275frontend/static/build evidence. Subsequent source preparation adds a separate
view-criteria owner and real workspace hook. It resets on actual project-ID changes,
including batched A→B→A, while ordinary DTO/cache refresh and edits preserve drafts.
Rendered owner/visit/connection tickets guard delayed actions and update the latest
criteria. Cleanup retires callbacks; StrictMode reconnect keeps current drafts.
Cached snapshot/capture reads do not publish during rendering. No scientific,
lease, persistence or viewer ownership is added and App remains unwired.

The first actual55focused controls pass54 and retain one StrictMode fixture failure.
Installed testing-library source shows that root StrictMode must be enabled through
its supported render option. Only the bridge fixture changes to that genuine root
boundary; two-connection, stale-callback and subscription assertions remain, with
additional invalid-draft/last-valid-bound preservation checks. The corrected focused,
typing and lint attempts record NOT_RUN before launch because161entered its browser
campaign. All413selected source bodies are fixed within each recorded attempt.
The initial failure/source capsule remains immutable. Architecture inspection finds
no consequential production-source defect but reports verification BLOCKED pending
the corrected fixture and static results; this is not an external program blocker.

The two preset-bound copies are a defensive ownership choice. Supported registry
parsing already deep-copies/freezes metadata and compiled references require that
parsed identity. Real parser/Apply/Reset precision controls are retained; no parser
bypass, mutable-clone defect claim or structural-identity-only oracle is introduced.

### C2 — Actual capacity-harness boundary before policy selection

Independent performance and architecture source inspections identify the smallest
actual measurement path: a dedicated development-only native page mounts the real
QueryClient/inventory/matrix bridge and one retained production controller. Required
experimental admission/poll/release settings do not become production defaults.
Seed canonical context only from actual public registry/GET/mutation responses.
Keep ordinary presentation remount independent of all those owner lifetimes.

Cache publication needs a binding-owned synchronous workspace visit token, captured
before each asynchronous operation and rotated on actual project transitions/ABA
and disposal. Recheck it, client, exact ID and nonaborted signal before and inside
cache updates. Preserve a higher cached project revision and an equal-revision DTO
published after GET dispatch. Actual Undo increases project revision. Old-visit
acknowledgements remain recorded outcomes without cache publication or automatic
retry. These fences protect canonical DTO writes; matrix READ qualification remains
the scientific authority.

Ordinary disposal confirms real lease retirement before root/cache/inventory cleanup.
Quarantined or unproved retirement returns bounded explicit uncertain/incomplete
fault evidence rather than an invented60second proof or indefinite wait. Compact
probe inspection uses scalars/selected facts, never full1000report serialization in
measured callbacks. The probe does not qualify entry-list DOM or production UI.

Existing public batching and frozen synthetic graph generation support100/1000
repeated/distinct/mixed cohorts; distinctness needs actual source/instance/input-hash
proof. Foreign consumers, active priority, large pairs, stopping and retiring overlap
remain required. Public SDF metadata padding is only a proposed large-pair experiment:
actual parsing, warnings, resolved identity and downloaded current/original bytes
must prove legality. Atom counts or padding intent cannot establish byte capacity.

Existing live observer SQL is not reused for this new probe. Loaded ordinary worker
trace results can supply observations without extra queries or lazy loads. Complete
logical cache/pin accounting still needs bounded instrumentation and observational
equivalence proof; closed copied-store inventories cannot establish transient peaks.
Strict positive process/port closure and SHA-exact raw copies precede diagnostic SQL
on copies. No policy, performance/scalability pass or production readiness is claimed.
Source-only harness and genuine public-API protocol controls may be prepared during
161qualification; validation is scheduled after its resource freeze permits it.

### C2 — Controlled presentation and fresh-campaign source preparation

Three controlled presentation files now contain 31 authored cases, all NOT_RUN.
The controls share raw name criteria, exact numeric operators and decimal drafts;
they distinguish preset browsing, Apply, retained Reset and extra-domain removal.
They do not own acquisition or scientific values. Actual UX review corrects focus
recovery and feedback, then finds and clears the metadata-loss Enable transition.
Actual scientific source review reconfirms the final three-file candidate after
that correction. Unqualified definitions cannot permit unitless editing; existing
raw drafts remain copyable, active Disable/Remove/Clear remain available, and
metadata restoration preserves criteria. These source assessments are neither
execution evidence nor the all-seven final feature gate.

The development probe and optional cache observer also have independently inspected
source corrections, with validation still pending. The probe records bounded scalar
publication attempts rather than retaining caller-owned project DTOs. Cache observer
failure handling must preserve the original operation's return or exception through
the enclosing worker transaction and cleanup; real-store equivalence remains unrun.

Prepare a dedicated fresh-store acquisition family under
`tests/qualification/entry-filters/`, preserving inherited e2e unchanged. Its derived
configuration keeps the three ordinary servers with repository-root cwd. Each exact
workload and runner requires a never-used store, matching discovery/execution
identity, positive closure and raw retention managed by the outer coordinator.
An actual held-accepted-PUT cold case must prove qualified READ publication before
the acknowledgement is released; ordinary warm reuse cannot substitute for it.
No new campaign, production policy or timing qualification is claimed. Actual App
DOM baselines, foreign pressure, large legal pairs, retiring overlap, active priority
and the remaining accepted matrix still require their own evidence. Both browser
mounts, parent layout/results reserve, accessible native workflows and released161
integration remain open.

The first eight core cases and their serial coordinator are now source-authored,
with all checks NOT_RUN. Actual core architecture review corrects diagnostics and
confirms public-only cold preparation, original-byte/hash multiset binding instead
of positional DTO association, genuine partial coverage and actual held-acknowledgement
READ proof. Performance review finds and corrects a clock that omitted initial
matrix inspection: trusted-handler timing now starts before that work. Frame
inspection and traffic/long-task observation have unmeasured overhead, and settled
probe timing includes lease retirement; do not present it as App list/filter latency.

Coordinator architecture review requires two lifecycle corrections before execution:
read stat/session metadata before UID/command filtering so any known live session
blocks copying, and retain ownership proof for detached ordinary server sessions
before bounded identity-stable cleanup. Foreign or unproved owners are never signaled.
Positive process/port closure still precedes all SHA-exact DB/WAL/SHM copies and any
copied-store diagnostics. Source failure controls and independent reassessment must
cover both corrections; actual interrupted-startup qualification remains required.

### C2 — Actual App baseline and legal source-byte experiment design

Prepare separate actual App baseline source for distinct100/1000entries on each
runner, with public group partitions, one explicitly isolated visible molecule and
all browser rows retained. Measure only after integrating actual released161:
its workspace-owned browser filters differ from this branch's older local state.
Use explicit implementation adapters, trusted handler clocks, coalesced DOM checks
and complete expected group/row order. Snapshots and finite remount observations
are not peak-memory or growth proof. Internal property work needs ordinary worker
trace and post-closure copied-store accounting; public jobs listing omits it.

Independent scientific consultation accepts a public SD annotation experiment for
source-verification capacity, subject to actual import and download proof. Preserve
the frozen CTAB and all molecular facts; use an ordinary alphabetic/underscore
property with ASCII lines no longer than200characters and a blank terminator.
Avoid reserved or atom-property-list names. Original/source identity must change;
equal graph-based scientific input is established only by qualified results.
Prove actual artifact IDs, hashes, sizes and distinct byte union because publication
deduplicates content. Two fitting pairs must defer/split finitely when their union
exceeds64MiB. A pair whose two individually legal artifacts exceed64MiB together
must remain terminally unavailable without physical failure or automatic retry.
That singleton cannot be required to produce a READY report. Preserve healthy
companions and exact originals, surface warnings and retain all actual responses.
This tests source bytes, not distinct report/cache pressure or latency. Full-size
parsing/import and these outcomes remain NOT_RUN; no production limit or policy
changes are authorized by this experiment.

### C2 — Foreign pins and distinct-content record pressure

Independent source consultations distinguish summed demand from cache pins:
owners' requested entries add toward4096, while pins are a set of matching bound
scientific input hashes. Repeating the existing1000graphs across owners does not
multiply content or prove either cache ceiling. The cache separately limits2048
content records and16MiB encoded envelopes. Current14-scalar producer reports,
compact reasons and short provenance do not grow with source annotations or
oversized molecules. Sealed source associations and the optional locator index
are separate accounting categories. Do not manufacture large reports or claim
unobserved byte/envelope extremes from nominal maxima.

Scientific design accepts a separately pinned operational-fixture extension:
`bulk_smiles("distinct", i % 1000) + "C" * (i // 1000)` for indices0–2048.
Keep the original generator/manifest unchanged. The unique oxygen terminus and
fixed C/N positions distinguish each graph; the extra tails separate21/22/23-heavy-
atom groups. Require independent parsing/canonical uniqueness, exact composition,
hydrogen/charge/bond/isotope/radical/stereo facts, source/runtime hashes and original
bytes. Require2049distinct real-worker qualified scientific hashes across observed
history; never claim2049simultaneously retained records. These synthetic graphs
carry no stability or optimized-geometry claim. Any qualification failure remains
evidence, not permission to change chemistry or policy to reach the target count.

The proposed real record-pressure protocol qualifies targetX first, releases its
separate owner, then continuously requests the other2048distinct contents through
eleven foreign shards. X is the only unpinned candidate for natural eviction.
A fresh foreground matrix must witness missing X, genuinely demand it and reach
finite cache-publication failure while all retained records remain pinned. This
failure is neither `verification_batch_bytes` nor physical source damage. After
confirmed foreground retirement, release a foreign shard and explicitly Retry;
READ-first recovery must restore X's original qualified hash/outcomes while still-
requested contents survive. Combine actual public responses, observationally
qualified worker samples and post-closure copied-store accounting; samples alone
cannot prove committed eviction. Early Retry during an unretired failed consumer
is a separate lifecycle race, not a timeout-based retirement shortcut.

All new fixture parsing/import, record-pressure and foreign-pin measurements remain
NOT_RUN. Actual16MiB saturation and near128KiB envelopes remain unproved; preserve
those limits explicitly and do not claim them as observed qualification.

### C2 — Focused frontend source preflight

The current source passes315focused cases across10files, project typing, lint and
production build with1,192selected application/configuration/test/tool bodies fixed
before and after. This verifies the previously unrun55criteria/session/bridge,
37controlled UI and13probe cases alongside the existing matrix/acquisition controls.
Earlier startup, type and lint failures remain retained. Fixture corrections avoid
the inferred union-array `includes` signature, retain an explicit AbortError name
assertion and check both fixture bounds. The probe preserves original Error objects
and wraps other render failures with their original cause.

The source-bound receipt is
`.issue-11-evidence/issue162-source-integrated-preflight2/receipt.json`
(SHA256`d56d70f3cf42a81087d464986229f9ef9af234ab5f396461c711cde03ea41504`).
This supersedes earlier NOT_RUN statements only for these focused frontend and
project static/build checks. Real observer equivalence, new native families,
application wiring, actual released161integration, measured admission, all-seven
final same-candidate assessment and complete candidate/merged release gates remain
open. No feature readiness or publication follows from this preflight.

The bounded architecture review identifies a remaining falsy render-error gap in
the development probe. Its registered root callback now stores `Error | null`,
preserves an existing Error and wraps other thrown values with their exact cause.
Five injected falsy-value controls fail against the preceding implementation; all
six callback controls then pass while retaining real retirement and no-registry/
no-allocation assertions. Original Error identity remains exact. The initial three
ESM fixture failures and subsequent lint correction are retained separately.

The corrected source passes 321 focused cases, project typing, lint and build with
1,192 bodies fixed before and after. Independent architecture reassessment passes
the complete bounded correction and actual evidence. Receipt:
`.issue-11-evidence/issue162-render-error-correction2/receipt.json`
(SHA256 `b68d07374eb83cbc6109c3b780514ec21cefb3985e815eed05ef326a6c65c068`).
The exact preceding probe body is reconstructed afterward by reversing the bounded
correction and matching the original negative-run hash; it is explicitly derived,
not a run-emitted source body. No native, App, observer, scientific or final feature
qualification is inferred from these frontend controls.

### C2 — Python observer, campaign and fixture source verification

The three new Python source families pass 136 focused tests plus Ruff and strict
typing for the four support modules on unchanged before/after source identities.
The tests use disposable unit-fixture stores: observer-on/off SQL order, persisted
rows and payloads remain equal, including exceptions, rollback, loaded-only fields,
profile ownership and worker-boundary write failures. Campaign tests verify exact
case identity, fresh-store refusal, process ownership and raw-retention safeguards.
Fixture tests independently parse the extended graphs, check valence/composition/
hydrogens/canonical uniqueness and preserve the original thousand-entry inputs.

Initial Ruff and typing failures remain retained. Corrections format only the six
new files, order imports, use the equivalent UTC alias, make existing identity/list
guards explicit for narrowing, reject non-object exception proofs, bind each test
SQL listener to its own iteration, and type bounded collections as sized values.
The existing `bulk_smiles` and `fixture_manifest` raw function bodies remain exactly
equal to checkpoint `7ae3ac18`; the shared performance wrapper is unchanged.

Receipt `.issue-11-evidence/issue162-source-python-validation3/receipt.json`
has SHA256 `4501ef1105bd633b5109275d5eeda5fbb2ca2b7eecadb95042d11ec342ddd6fe`.
This supersedes earlier NOT_RUN statements for these focused Python/static checks
only. Smaller caps are isolated unit-fixture branch controls, not qualification of
changed production limits. Persistent full-cohort generation, public import and
real-worker scientific hashes, all new native families, measured policy and final
application/release gates remain open. No campaign-store diagnostic SQL is used.

### Deferred control currentness preparation — 2026-11-25

The criteria-session capability now has a pure public lifetime check. The hook's
render-captured ticket and currentness callback depend only on owner, project ID,
opaque visit and connection; ordinary criteria revisions preserve their identity.
Canonical workspace identity is checked outside rendering. Three new owner/bridge
controls cover pure checks, ordinary edits, canonical ABA before rerender, disconnect,
client replacement and teardown. No App wiring or acquisition policy is added.

Focus handoffs and each pending announcement retain the exact captured capability.
Validate at enqueue and immediately before delivery, alongside the mounted root and
original scope. A retired enqueue cannot displace legitimate new-scope pending work;
an old scheduled frame may publish the current pending record using that record's
own authority. Ordinary callback replacement cannot repeat unchanged idle/error
messages during a slider gesture. Existing newer-focus/caret precedence remains.

Actual independent architecture and UI source assessments find a further P2:
a retained old pointer listener clears shared dragging before publication checks.
The two-file correction checks its captured capability, scope and mounted root
before any mutation. New pointerup and pointercancel controls invoke the actual
retained listener after reconnect/new drag, then observe later count arrivals:
announcement text stays unchanged until the actual current completion publishes
latest counts. The UI has 51 authored cases, including two added for this defect.
All latest tests, static checks and native/rendered checks remain NOT_RUN during
#161's full browser qualification. Independent corrected-source architecture
and UI reassessments pass; UX finds no consequential source issue and remains BLOCKED
on execution. All three cover the same six-file candidate. This is bounded source preparation,
not feature readiness. The earlier 321-case receipt excludes this six-file delta.

Frozen local source artifacts:

- `.issue-11-evidence/issue162-controls-currentness-owner-preparation1`: four
  source/test files. Before bodies are explicitly reconstructed afterward and
  verified against the actual earlier validation map, not original emitted bodies.
- `.issue-11-evidence/issue162-controls-currentness-preparation1`: original two-file
  UI capability correction, 49 authored cases and actual before/after bodies.
- `.issue-11-evidence/issue162-controls-currentness-preparation2`: pointer correction
  with exact previous/current bodies, 51 authored cases and independent findings.

After the resource hold, run the two new controls against the retained pre-correction
body to establish meaningful failure, then focused session/controls/probe tests,
project typing, lint and build on the corrected source. Preserve all earlier results.
Final integration still follows actual released #161; no production policy or
capacity/latency result is established here.

### Actual sidebar integration handoff — 2026-11-25

The retained independent architecture consultation is recorded at
`.issue-11-evidence/issue162-app-integration-consultation2/architecture-design.json`.
It reconciles actual161 source with this branch's criteria/matrix/controller seams;
it does not establish implementation approval or actual released161 availability.
Replace the older workspace browser filter ownership and local browser sort at
integration rather than introducing a bidirectional mirror. Share one canonical
criteria session, stable lifetime focus scope, guarded actions and one projection
above both responsive mounts. Keep full project membership for canonical actions
and a shared all-entry matrix/inventory independent of rendered results. Rename
must update matching and order with zero causal chemistry work. Preserve the
inspected entry and distinguish known exclusion from pending/unavailable outcomes.

The retained acquisition controller owns the same lease/quarantine for its App
lifetime. Bind refresh immutably to canonical client/project visit/connection;
extend the actual project GET with AbortSignal and guard older/equal intervening
cache publication. Stop/Retry check the rendered capability before side effects,
never inside a criteria updater. No measured admission/polling defaults are chosen.
All source/native integration regressions listed in that consultation remain
required after actual released161 reconciliation.

### Fresh-campaign lifecycle and fairness source preparation — 2026-11-25

An independent architecture consultation defines a small live component experiment
using the existing coordinator functions unchanged. New
`tests/support/entry_filter_campaign_live_controls.py` and
`tests/unit/test_entry_filter_campaign_live_controls.py` prepare real isolated
normal-zero/nonzero descendant cleanup, genuine executable-start failure,
component-driver SIGTERM, marker-only refusal and unrelated-sentinel survival.
Deterministic raw-byte sidecars are explicitly not scientific SQLite fixtures.
Positive process closure must precede fresh exact copies and a second closure;
no diagnostic SQL is used. READY/release handshakes avoid fast-exit ambiguity and
all signals require observed exact pidfd-bound identities. Unobserved constructor
failure retains original error and cleanup refusal. Only deliberate nonce/data
fields are serialized; inherited environment is not copied into evidence.

The two-file source capsule and handoff are at
`.issue-11-evidence/issue162-live-lifecycle-source-preparation1`.
Independent architecture review identifies a partial-JSON handshake race: file
existence precedes completed writing. Bounded retry now preserves the original
deadline and refuses child termination, while complete nonobject JSON stays invalid.
Six additional source-authored controls cover partial publication and refusal;
there are 22 in total. The complete corrected two-file source reassessment passes.
The exact correction capsule is retained in
`.issue-11-evidence/issue162-live-lifecycle-source-preparation2`; the actual assessment
is in `.issue-11-evidence/issue162-live-lifecycle-source-readback2`.
All checks, including syntax/import, Ruff, typing, units and the actual live
experiment, are NOT_RUN. This experiment does not establish production
CLI signal-handler coverage, actual outer tool completion, browser qualification,
scientific correctness or capacity/performance. The fresh sibling sentinel directory
must be included in later retention using its recorded literal locator.
The earlier 136 passing Python cases do not cover these two new files.

Independent performance consultation also defines two remaining active-fairness
cases: actual App active editing on one frozen editable project contends with the
new standalone controller's cold distinct-thousand-entry project. Hold only a real
accepted bulk PUT acknowledgement, then require actual exact-source active
publication and an ordinary public job to progress before later successful bindings
from that accepted wave. Counts of undemanded rows are insufficient evidence.
Use worker trace and public APIs during execution; do not reuse the inherited live
SQLite observer. Require full trace/source/job/resource joins after verified closure
and fresh raw copies. Keep traced work-order evidence separate from mandatory
untraced timing. This is explicit cross-project component contention; integrated
App-only same-project acceptance remains required after released161 integration.
The source family is being authored in `active-fairness.spec.ts` and
`activeFairness.ts`; no execution, measured policy or favorable-overlap result is
inferred. An early-finished wave is an unsuccessful overlap, not permission to retry
silently until ordering is favorable. Preserve D-148 targets and every portable miss.

### Encoded proof-envelope accounting observation — 2026-11-25

A source read identifies an additional accounting detail for later capacity review:
`LigandPropertyCache.publish` seals the report together with retained semantic source
fingerprints, not only the fourteen descriptor outcomes. Up to 1,024 associated
proofs may remain per content; the separate 4,096-record locator-index limit does
not itself remove sealed associations. Original annotation text is not embedded
in descriptor values, but distinct genuinely qualified raw-source proofs may grow
the same scientific content's encoded envelope. This inference needs independent
scientific/architecture assessment and actual source/hash/proof measurements before
choosing any workload. No large envelope, byte saturation or changed policy is
established; preserve every production limit. The source-only observation and exact
file hashes are retained in
`.issue-11-evidence/issue162-proof-envelope-source-observation1/observation.json`.
Do not infer either infeasibility or achieved pressure solely from nominal scalar
report size, proof-count arithmetic or large uploaded annotation bodies.

Independent scientific consultation supports the proof-envelope mechanism and
qualifies the earlier annotation statement: large annotation text is not descriptor
value payload, but actual distinct qualified raw-source associations can enlarge the
sealed envelope. Its bounded proposed experiment uses three short equal-length
annotation variants of one frozen SDF, genuine public producer qualification,
identical molecular/scientific facts and distinct actual qualified proofs. Verify
committed envelope members/size/hash only after strict closure and fresh exact
copies; optional observer samples retain their precommit meaning. A new fingerprint
adds 67 bytes to a nonempty compact array with other bytes fixed, but changed report
serialization/timestamps can affect total measured growth. No proof ceiling,
locator eviction, byte saturation, performance or admission-policy result is inferred.
The actual consultation is retained in
`.issue-11-evidence/issue162-proof-envelope-theory-consultation1/theory-assessment.json`.
Architecture/retention consultation precedes any implementation of that experiment.

Independent architecture and performance reviews of the original active-fairness
source find three P2 oracle gaps. Freeze the actual accepted producer generation
and complete trace prefix before ACK release, and preserve that exact prefix/fence
through final replay. A later generation or post-fence bind cannot prove original
held-wave overlap. Recompute all observed App allocations and maximum issued
sequences during retirement polling and final readback; require safe-integer exact
higher DELETE request/acknowledgement equality. Add counterfactual negative oracles
for those cases without forging actual producer evidence. Correction is being
authored; all static/native execution remains NOT_RUN. Original candidate and actual
assessments remain preserved in `issue162-active-fairness-source-preparation1` and
`issue162-active-fairness-source-readback1` under the local evidence directory.

Architecture consultation accepts the bounded three-variant experiment contract,
with public evidence explicitly separate from the private committed-envelope join.
Load the frozen SDF directly rather than importing extra baseline entries. Its narrow
postclosure consumer must retain database/sidecars plus the small owned immutable
artifact tree and complete trace/source maps, proving exact hashes/stat/inventories
and rechecking closure before any diagnostic SQL. Analyze only separate fresh
analysis copies made from the immutable retained raw pairs. Join the three actual
completed private producer captures/results/bindings/proof rows/content record to
copied original/current bodies and exactly three recomputed proof fingerprints in
one sealed envelope; check committed byte size/hash and report identity/coverage.
The final envelope proves final size, not intermediate growth history.
The actual architecture consultation is retained in
`.issue-11-evidence/issue162-proof-envelope-architecture-consultation1/architecture-design.json`.
The assigned scientific implementation agent is authoring only the two new native
files and narrow support consumer/unit controls. All execution is NOT_RUN and
independent source assessment remains required; existing coordinator is unchanged.

### Early Retry and real failed-owner retirement — 2026-11-26

The existing foreign record-capacity case now includes same-controller early Retry
while its genuinely failed foreground owner remains live. Hold its first DELETE
before forwarding; preserve the real cache failure/NULL cells, finite automatic
nonreacquisition, exact target/owner evidence and all original pressure assertions.
A same-sequence/body public PUT is an explicitly labelled fixture liveness witness,
not client ownership knowledge. Invoke Retry on the same facade without replacing
the original sample; no replacement allocation/demand may cross the unproved
release. Free the planned foreign shard while that gate remains held after the
failure/liveness proof, then deliver the real exact higher DELETE acknowledgement
and allow queued READ-first recovery. Validate original and recovery ownership
episodes separately. No second pressure cohort or latency claim is introduced.

Independent architecture approves the original test delta at source level but
identifies a P2 in its production dependency: early READ observes the old failed
consumer and terminalizes the new attempt; retirement later wakes reconciliation
without reopening it. This is source inference, not executed red evidence.
One focused controller regression now models those actual producer semantics:
one Retry, no replacement before proof, then fresh postproof READ and qualified
recovery without another user action. Production controller/matrix/lease bodies
remain unchanged for the first meaningful red after #161's browser resource hold.

The architecture correction design is recorded in D-200 and
`.issue-11-evidence/issue162-early-retry-controller-design1/architecture-design.json`.
Use bounded deferral only for exact current Retry tokens behind their known same-
project old consumer; preserve independent new-source/unrelated/held-PUT reads,
unknown-allocation warm reuse, cancellation and temporary-unknown-context semantics.
The native demand for READ during the hold is reconciled explicitly: either
inspection or deferral is allowed; a fresh target READ after the ACK delivery-start
lower fence must precede replacement allocation. That lower fence does not claim
the browser's unobservable validation instant. The final outcome is unchanged.

Source artifacts are `.issue-11-evidence/issue162-foreign-pins-early-retry-preparation1`
and `preparation2`, and
`.issue-11-evidence/issue162-early-retry-controller-regression-preparation1`.
All new import/type/lint/unit/native/scientific checks remain NOT_RUN. Obtain actual
red, implement the accepted bounded correction with cancellation/ABA/new-source/
unknown-context/late-READ regressions, then applicable checks and independent reviews.
The remaining lifecycle proposal incorporates actual same-sequence DELETE retries
and explicit reload recovery after uncertain allocation in
`.issue-11-evidence/issue162-controller-lifecycle-design2/proposal.json`.

### Proof-envelope and remaining lifecycle source review — 2026-11-26

The four-file proof-envelope source now has independent scientific and architecture
PASS for the same preparation3 candidate after an actual current-authority finding:
historical captures/bindings/envelope associations cannot certify a changed current
entry. The committed project, original/current artifacts, resolved designation,
instance, source and canonical membership now join through the existing pure source
key. Twenty-one new authored controls reject coherent stale chains; there are 65
in total, all NOT_RUN. Source artifacts are in
`.issue-11-evidence/issue162-proof-envelope-source-preparation3`, actual assessments in
`.issue-11-evidence/issue162-proof-envelope-source-review3`. Actual native producer,
terminal authority, raw custody and analysis-copy SQL joins still remain required.

Four controller-lifecycle cases are source-authored. Architecture review identifies
a P2 coverage gap: while stopped and DELETE ACK remains held, actually remount the
presenter and perform heavy+TPSA → heavy → heavy+TPSA, awaiting the observable middle
state. Preserve the same facade, qualified heavy facts, stopped NULL TPSA and zero
new causal acquisition. The author is adding this within the existing case.
Original source and actual review remain in `issue162-controller-lifecycle-source-preparation1`
and `issue162-controller-lifecycle-source-review1` under local evidence.

The fifth case now has scientific and architecture design acceptance, conditional
on actual outcomes. Use two exact frozen C10 originals and one distinct C14,
qualified C10 seeds only, actual mixed READ and first unforwarded PUT containing
only C14. Stop, preserve qualified/unfinished states, complete the old exact retirement
without disposal, then make the existing guarded terminal-C1→N edit with the App's
automatic hydrogen policy. Capture one current publication ticket before editing;
publish the exact applied DTO and inspect synchronously in that browser task.
The edited row loses old numbers at canonical publication and acquires automatically
without Retry; unchanged rows remain paused. All new postpublication READ/PUT tuples
must match the new target DTO. Compare actual normalized N, nine carbons and ten
heavy atoms to the qualified new report and changed input hash; record actual
hydrogens/charge/warnings/reconciliation without guessing them. Preserve originals
and heavy connectivity apart from the requested element change. This introduces
no molecular policy or performance claim. Actual consultations are in
`.issue-11-evidence/issue162-stopped-new-source-consultation1`.
The same author owns the fifth case and stopped-control correction in one coherent
five-case candidate; all source/static/native execution remains NOT_RUN.

The coherent five-case preparation2 handoff is now complete. Independent
architecture and scientific source assessments both PASS on the exact same two
files, with no consequential source finding. The architecture review confirms the
stopped dependency/remount P2 is resolved. Actual bodies, prior bodies and diff are
in `.issue-11-evidence/issue162-controller-lifecycle-source-preparation2`; the
actual read-only assessments and source-phase index are in
`.issue-11-evidence/issue162-controller-lifecycle-source-review2`. Reviewers returned
their assessments for recording by the primary agent and did not edit files.
All imports, static checks, discovery, five native cases, scientific execution and
resource joins remain NOT_RUN. Preserve the intended same-task stale-value
retirement and changed-source-only automatic recovery assertions if execution
fails. The unchanged-production early-Retry negative control remains the first
check after the resource hold; this source review does not waive it or establish
App integration, policy, feature readiness or release qualification.

### Actual bounded correction and validation — 2026-11-26

After161's actual diagnostic closure/custody passes independent readback, the
first162execution is the required single early-Retry regression against unchanged
production. It fails meaningfully: the replacement demand never appears after
retirement. The exact original3,027-byte oracle remains unchanged throughout the
correction. Root and independent review retain all subsequent failures and fixes.

The matrix returns a frozen retained project and opaque Retry-attempt cohort before
notification. One exact controller intent waits for the captured consumer's actual
adapter retirement, then performs fresh READ-first recovery. Temporary unknown
context preserves scheduling identities without exposing scientific facts or new
READ capability. New source/project/ABA attempts and healthy work remain independent.
Actual already-unknown controls produce3RED→3GREEN. Further notification controls
produce2RED→2GREEN for nested Retry/deactivation, then2RED→2GREEN for Stop and active
wave retirement notifications. The final correction uses narrow binding/generation
fences, including retire's own locally captured generation, without an action queue
or broader observer redesign. No timeout retirement proof or new admission policy.

Final correction4 passes217cases (61acquisition/91matrix/46lease/19harness), full
TypeScript and scoped lint. Independent architecture inspects the complete intended
four-file diff, original baseline, all corrective deltas, source capsules, actual
command logs and retained failures, then returns bounded PASS with no findings.
Evidence is in `.issue-11-evidence/issue162-early-retry-controller-correction4` and
`issue162-early-retry-controller-review4`. This does not certify arbitrary observer
reentrancy or complete App/native/feature readiness.

The currentness source separately passes96cases (51controls/13session/13bridge/
19harness), full typing and two meaningful old-pointer assertion failures. The
negative uses a unique copied old component and test with only its two import
targets changed; production is never overwritten. Both temporary files are removed
after exact identity checks. The test-only EventTarget spy typing correction keeps
the same window object and assertions. Independent architecture returns PASS and
verifies all403 historical source bindings per command; only the later core changes
differ today, with subsequent full typing/harness evidence. The six reviewed sources
and historical receipts/runner/logs/capsules/overlay are sealed in
`issue162-controls-currentness-preparation3/handoff.json` under local evidence.
Focused subprocess completion records are not outer full-campaign tool authority.

The new proof-envelope65 and cleanup22 pure unit cases now all pass. Initial Ruff
and mypy findings are preserved before a static-only two-file correction: rename
a local Path variable, make existing boolean precedence explicit and escape literal
dots in two test error regexes. Corrected Ruff/mypy and all87cases pass; no producer,
SQL authority, scientific method or capacity contract changes. The exact before/
current capsule and diff are in `issue162-qualification-static-correction1`.

The latest complete frontend suite passes2,404tests across154files and project lint
passes, with1,083selected source bodies unchanged within every check. Actual logs,
source capsules and subprocess receipts are in `issue162-integrated-validation4`
and `issue162-integrated-validation5` under local evidence. Production build passes
with the existing large-chunk warning. Independent architecture verifies currentness
packaging and the two-file Python static delta/evidence with no findings.

Strict typing across all fifteen qualification TypeScript sources first finds eight
errors. Three bounded helper corrections make the same strict check pass: clone a
spread trace array for mutable synthetic negative controls; preserve exported
readonly observations while typing the private observer-owned mutable result; and
type fixture inputs with their existing pin shape and Buffer bodies. Before/current
sources, exact diff and original/corrected checks are retained in
`issue162-qualification-native-typing-correction1` under local evidence. Discovery
then lists44instances in seven files, without starting services, browsers or stores.
The full frontend/static pass remains applicable to unchanged App sources; these
three qualification-only changes do not claim any native scenario has passed.

Native component execution, real public producer/custody/analysis joins,
full pressure cohorts, actual released039 App integration, measured admission
defaults, all-seven final assessments and complete delivery gates remain open.

### First actual live cleanup experiment — 2026-11-26

The original independently reviewed live harness actually runs after its22pure
controls pass. It exits2 at the first normal case: an immediate post-Popen process
observation captures an empty command hash; the child's ready handshake then has
the exact expected command with unchanged PID/UID/session/kernelbirth. The existing
strict identity check correctly refuses the drift and does not signal with that
pin. Preserve the failed experiment, all source bodies and raw byte fixtures.

The unrelated sentinel closes normally. The driver exits naturally and a later
independent observation proves its PID absent; a fresh complete strict process/
marker/known-session closure passes without root signals or SQL. Evidence is in
`.issue-11-evidence/issue162-live-component-execution1`. This is failed component
evidence, not a successful five-case experiment, production CLI-handler test,
browser/native qualification or scientific/capacity result.

A bounded architecture proposal in
`.issue-11-evidence/issue162-live-startup-identity-consultation1/proposal.json`
requires the exact expected NUL-delimited argv and stable process birth before
granting the existing pin. It proposes retry only for empty command observations
within a fixed deadline, with liveness and stable kernel identity; any nonempty
unexpected command or identity change refuses. No correction is implemented or
accepted yet. Preserve no-unobserved-child signalling and all custody guards;
require deterministic refusal controls and a fresh actual experiment after review.

### Verified startup correction and live component — 2026-11-26

The subsequent independent architecture consultation accepts the bounded design
with one clarification: after the first expected command, a later empty command
also refuses; do not restart acquisition. D-200 records the accepted contract.
Root corrects only the harness and its unit file. The granted cleanup pin now
requires two independent expected-command observations within the original fixed
deadline, stable kernel ownership and Popen liveness. Unknown observation, drift
or failure leaves the pin absent. Original cleanup/campaign/raw guards remain.

The behavioral oracle first fails against unchanged production with the empty
command hash, then passes unchanged after correction. All48harness cases and65
unchanged proof-envelope cases pass, with Ruff and mypy zero. The13preexisting
test functions, representing22parametrized cases, remain byte-identical. Independent
complete source/evidence assessment passes; four initial line-length lint findings
and original failed execution remain retained. Sources/diff/capsule and receipts
are in `issue162-live-startup-identity-preparation1`, `red1`, `green1`, `validation1`,
`validation2` and `readback1` under local evidence.

The fresh live component actually returns normal outer0 in session77416. All five
cases pass: payload0, payload7, missing executable without fabricated identity,
component-owned driverSIGTERM, and marker-only campaign refusal. The same unrelated
sentinel survives all five; its final exact owned SIGTERM returns actual-15 without
cleanup errors. Seven campaign cleanup signals retain actual permitted ownership.
Six direct-child argv/pin/READY bindings,15actual owned pins/12sessions and15raw
file pairs totaling665bytes per side pass independent complete readback.

The final strict closure covers both complete-run and sentinel-directory roots.
Closure1 lacked serialized root arguments and remains unchanged. A separate
source/tool-bound supplemental closure3 explicitly records both roots and returns
zero; supplemental2's import failure remains failed evidence. No experiment is
rerun to obtain that supplementary proof. The raw bodies are explicitly NOTSQLITE;
this verifies byte custody rather than database behavior. No diagnostic SQL or
extra root signal is used. Evidence and actual assessments are in
`.issue-11-evidence/issue162-live-component-execution2` and `issue162-live-component-readback2`.
All1,083selected source bodies remain fixed throughout and at independent readback.

This completes the bounded live component requirement. Genuine browser/producer/
capacity/active-fairness/lifecycle/proof-envelope campaigns, actual released039 App
integration, measured admission defaults, all-seven final assessments, full gates,
release and closeout remain required. Component signal handling does not qualify
the production CLI handler.

### First genuine native campaign preparation — 2026-11-26

Independent architecture execution-preflight finds no consequential source issue
preventing the standalone acquisition component. The first exact selector is
`acquisition.spec.ts`, Chromium, `acquires repeated 100 entries cold and reuses warm
coverage`. It needs neither App wiring nor released039. The authored inventory is
44 instances:16 acquisition,10 lifecycle,4 source-byte,4 foreign-pin/capacity,
2 proof-envelope,4 App-baseline and4 fairness. Baseline/fairness deliberately require
actual released039 integration; do not bypass that check.

The pinned recipe is at
`.issue-11-evidence/issue162-native-acquisition-preparation1/recipe.json`, SHA256
`fa0400ed8d0dd8ad827c063b384ce3ae23a5aa8e072a97029fbdb5a4cf64dd9c`.
It selects one never-used store and explicit API/worker/web ports18440/18441/15423,
observed absent from both TCP LISTEN tables during preparation. They are not reserved
and must pass actual launch-time checks. Execution remains NOT_RUN until #161's
qualification resource window ends. Independent bounded architecture recipe readback
passes, with no consequential finding. Actual source/head/ports/ignore-path/freshness
and prospective launch/terminal authority checks remain required.

An actual bounded performance consultation supports an initial experimental tuple
of32 entries,8192 atoms,1000ms polling,1000ms release retry and15000ms disposal wait,
with ordinary worker tracing enabled and cache profiling disabled. These are
diagnostic settings, not measured or production defaults. The900second coordinator
timeout applies separately to each launched phase, not the entire campaign. Existing
test600second/sample180second/server-start waits remain unchanged. Elapsed disposal
time never proves retirement. Preserve every portable timing miss and actual outer
completion, source/worker/retirement evidence and positive closure before raw custody.

The recipe and nine relevant current source bodies are bound in `preparation.json`;
actual architecture and performance summaries are retained beside it. After the
first successful case, unchanged fresh-store comparisons precede one-field policy
experiments. Five cold/warm pairs give five observations each, not twenty warm runs.
Repeated chemistry does not prove distinct-input capacity, App-list latency, cache
or pin headroom, peak memory or production policy. All remaining accepted cohorts,
source-byte/proof/pressure joins, App integration and final delivery gates remain.

Prospective tool-attachment source is now frozen under
`.issue-11-evidence/issue162-native-attachment-preparation1`. The helper SHA256 is
`fd63142b2291ff4f077aa8e3267f753bd25dbea8bda86fae0e3ff5a1499d72a0`; its control
source SHA256 is `9832afd8018ee4a1e8cc289cb685c0122db3f0b2b62e688edeb34bfdb0357c01`.
Independent complete source review passes without a consequential finding. Runtime
readiness remains blocked on actual static checks and 38 authored synthetic control
functions, all NOT_RUN during #161's resource window. Synthetic fixtures cannot
establish actual tool or process authority.

The helper pins the externally retained actual launch tool return and intended
terminal call, original recipe/source catalogue/lineage and two independent live
PID/UID/PPID/session/birth/argv/cwd observations. It rejects terminal races and
aliased inputs and writes a never-used disjoint receipt. Its only subprocess is a
bounded read-only HEAD check; it performs no service launch, signal or database
access. The original coordinator, proof consumer and recipe remain unchanged.
Preserve its actual invocation/results and source bodies separately from the run;
the coordinator does not automatically package this sibling evidence. Genuine
preterminal capture and exact later integer outer zero remain required.


### Native acquisition launch readiness — exact original inspection proof

2026-11-27: #161 completes actual full43/outer0/strictsummary0/retention0 and
independent complete source/scientific/custody/archive readbacks. Its source-equivalent
evidence checkpoint ebdc43ad remains under all-seven final review; actual039release
and this child's final App integration remain required. The exclusive candidate
qualification resource window has ended.

The prospective-attachment helper passes all38actual synthetic controls and selected
critical Ruff rules E9/F63/F7/F82, with full actual command/log/receipt/tool0 evidence.
Independent complete source/control receipt reassessment passes. These are not
full-project lint/types, genuine attachment, native semantics or final feature approval.

Read-only prelaunch inspection finds the original recipe omitted the existing
optional unrelated-process proof. The unchanged fail-closed coordinator would
refuse the exact four known desktop processes; no predictably failing campaign is
launched. Preserve preparation1. Preparation2 adds only that existing recipe field
and a byte-exact2063byte copy of the original immutable proof, SHA256
`ac72a2ea6c326f84bb16a01a20b69f0ed22c6f7fb983948f1aa85d676229f205`.
All kernel boot/clock and PID/UID/PPID/SID/birth/argv/cgroup fields recheck exactly.
Independent bounded architecture assessment passes. No new exception or relaxed
inspection/source/scientific policy is introduced.

The preparation2 recipe has SHA256
`9119a463e67bc451b85d49b35adc5e4c4ce7a7f42b65bbba4055b4436473bfae`.
All nine prepared source pins and the campaign/title/Chromium/experimental-policy/
timeout/ports/output tuple remain unchanged. Recheck actual HEAD, complete source
catalogue, guidance hashes, ignored fresh output, live proof identities and free
ports at launch. Use the new recipe path/hash for coordinator and attachment.
Actual outer tool return, prospective live capture, exact terminal outcome, strict
closure/fresh raw custody and native semantic/scientific readback remain required.
Experimental admission values remain diagnostic, not production defaults.


### First actual acquisition failure and canonical unchanged-project oracle

Actual outer session37865 returns2. The first native repeated100case completes its
cold/warm and zero-traffic remount assertions, then fails exact full-project equality
because the import response ends modified_at withZ and canonical GET omits that
suffix. Preserve failed execution1, source/guidance equality, strict closure and
three fresh raw DB/WAL/SHM pairs/1,263,240bytes per side. Independent bounded
readback verifies61originals/two empty directories and complete7,153,095byte
forensic archive, SHA25674c6a9e50cb22ba718cec000c659a6708a31d3185ed3004e5328d5534293a1bb.
No diagnostic SQL is used. The prospective-attachment helper correctly refuses
a capture attempted after the campaign ended; no live authority is inferred.

Independent architecture accepts the minimal native oracle correction: GET the
canonical project immediately after fixture import and before mounting acquisition;
GET again at completion and compare both full DTOs exactly. Keep modified_at and
every field. Retain both snapshots. Plain project GET neither writes nor requests
properties, so cold null-report/genuine-demand qualification remains unchanged.
Do not alter import evidence, fixture.project, controller/sample inputs, application
API or chemistry. The old native failure is the meaningful red. The corrected
acquisition source SHA256 is
f05cca4ad23bd48674f898e569c6e43369e8606c8376d94135c606138db0a8df.
The same strict15-file native typing command returns actual0 with source equality.
Existing project lint covers App; no new full-native lint claim is made. Independent
implemented-source/receipt/failed-retention/recipe reassessment passes.

Recipe3 changes only to never-used execution2 and a unique campaign ID. Its SHA256
is7883de9c70dd7bce3715ca975a607e77f724bb756c0f3b64d46fda5b4ad35def.
The exact original four-process proof, experimental tuple, ports, workload/title and
per-phase timeout remain fixed. Recheck real inputs, then orchestrate actual start
and immediate prospective live capture within one tool execution. Actual corrected
native/terminal/closure/raw/semantic readbacks remain required. No production
admission choice, general family qualification or App integration is established.

### Corrected native pair and unchanged diagnostic repetitions

2026-11-27: corrected execution2 returns actual outer0. The genuine attachment
is captured while coordinator42708 remains live and before native execution.
Independent architecture and scientific-implementation readbacks pass under
`issue162-native-acquisition-readback2`. All1,347 selected sources and seven
guidance hashes remain exact. Three raw DB/WAL/SHM pairs retain1,259,120bytes per
side after positive closure. No diagnostic SQL is used.

The one repeated100 Chromium case verifies exact entry/instance/current-row and
all14descriptor identities, cold demand and subsequent new-client warm reuse,
zero added remount traffic, confirmed retirement and unchanged full canonical
project DTOs. Cold4,812.6ms and warm246.5ms miss their2,000ms and100ms portable
diagnostic targets. The heap snapshot and empty observed long-task list do not
qualify peak memory or growth bounds. Preserve the failed first run as failed.

The actual independent performance continuation assessment accepts preparation
of four unchanged fresh-store repetitions, serial in one existing coordinator
recipe. Use unique pair2 through pair5 IDs/stores and the same experimental
32entry/8,192atom/1,000ms poll/1,000ms retry/15,000ms disposal tuple. Recheck the
entire source/guidance catalogue, exact existing unrelated-process proof, current
HEAD, unused ignored output and free ports immediately before launch. Retain
prospective real attachments for all four IDs while the coordinator is live,
plus the actual terminal result and each run's closure/raw/semantic evidence.
Wait until #161 publication traffic ends to avoid competing measurements.

Five successful pairs provide five cold and five warm observations. Report every
value, range/median and miss before any one-field experiment; failures remain
separate. This does not replace the44family instances, distinct-input capacity,
legal bytes, foreign pins,2,049content pressure, committed-envelope, lifecycle or
fairness requirements. Actual released v0.39.0 integration still precedes final
App wiring/baseline/fairness and all-seven/full-gate delivery.

Complete successful-pair retention is now independently verified under
`issue162-native-acquisition-success-retention2`: ZIP6,261,685bytes, SHA256
1374649dbbdee2548321eaed94ad2e1977d000e83e2424ebd5689c5f0440ceea.
All75 originals across six roots and two empty directories remain byte- and
node-exact. The78-payload union, eight recursive ZIPs,83manifest entries and
1,347-member source capsule pass independent body/CRC/union readback. Actual
construction returns0 using reviewed buildered2bbbbb. A P2 node-type substitution
gap was corrected before construction with metadata-only controls; original
source and review are preserved. Future execution/output receipts remain external
to the packet. The earlier failed campaign remains separately failed.

### Delivered sidebar handoff — 2026-11-28

#161 is fully delivered in published v0.39.0 at e3fd5858763dfa37520b8d812e6df30d9c031a3d;
its terminal documentation is normally merged through PR184 at
f3deefa6dd8faeead04e16b987f4fbf075bfc7f1. All seven feature and terminal assessments,
the fresh exact-merged 43-command gate, all168 anonymous public asset bodies,
canonical closeout comment7230929921, completed child closure and ordinary cleanup
of both owned branches are verified. Parent11 stays open;162/163 remain required.
The finite final receipt is release asset neistra-v0.39.0-final-delivery.json,
SHA256033b4eeead7dbe0c6eceefc7af29d749a499c90b12179deb49c3fac4879c7196.

Publication traffic has ended. Resume the already reviewed four-pair recipe with
fresh launch-time source, current guidance, original process-proof, output and
port checks. These guidance bodies intentionally differ from native2; record the
new baseline without relabeling historical evidence. App remains unwired. The
accepted actual039 integration-delta assessment still requires integrating the
delivered contracts before App baseline/wiring/fairness qualification.

### Five-pair baseline and one-field polling experiment — 2026-11-28

Actual SDK62330 completes four serial additional repeated100 Chromium cold/warm
pairs with outer0, unchanged1,347 selected sources and the seven current guidance
hashes. All four native cases and independent architecture/scientific readbacks
pass. Twelve original/copied DB/WAL/SHM pairs retain5,040,600bytes per side after
strict closure; no SQL is used. The complete finite packet preserves181 original
files across five closed roots, eight empty directories and184payloads. Independent
readback verifies8ZIP/189manifest/10projectfile unions and1,553member reads.
Archive7,358,388bytes/SHA256183a216d28488a206cc673c8ecca36ea40ee387c3fcb60bb700f6b41a4ceee4b.

Five cold observations are4,812.6/4,762.0/4,777.8/4,745.3/4,795.7ms; warm
246.5/245.9/263.1/246.7/246.9ms. Cold median4,777.8ms, range4,745.3–4,812.6;
warm median246.7ms, range245.9–263.1. All five miss2,000ms/100ms; none misses
the5,000ms bulk comparison. The earlier failed campaign remains failed.

Independent performance analysis observes four32/32/32/4 admission waves and
approximately one-second pending-READ gaps. Its smallest accepted experiment
changes only pollMs1,000→250, preserving32entries/8,192atoms/retry1,000/disposal15,000,
all scientific/source/worker limits, the workload/oracle and fresh-store protocol.
Actual SDK73485 completes that one recipe5pair with outer0. Independent
architecture, scientific and performance readbacks pass: cold2,062.4ms and
warm245.9ms still miss their respective targets. READ gaps now approximate250ms;
four admission waves remain exact. Page requests26→27, READs16→17 and response
bytes525,434 versus510,828–519,528 across the five baseline traces. Worker work
remains comparable. Neither one faster observation nor the unchanged warm path
establishes a controlled-host speedup, candidate median or production default.
All actual100rows/14cells, new-client warm reuse, remount, retirement and full
canonical project DTO checks pass. Three raw pairs retain1,263,240bytes per side.
These separate closed originals/readbacks remain retained for later family custody.

Proceed at this same experimental250ms setting through the remaining15acquisition
instances on both configured runners: distinct/mixed100, repeated/distinct/mixed1000,
partial coverage and held-demand acknowledgement, plus mobile repeated100. Desktop
repeated100 is already qualified at250ms; repeated runs do not count as different
matrix cases. Recipe6 uses fresh unique campaign/store identities and the existing
coordinator,900seconds per phase and unchanged inner deadlines. Fresh launch-time
source/current-guidance/proof/ports checks, actual prospective attachments and
terminal/closure/raw/semantic/performance readbacks remain required. All five
lifecycle cases, foreign pins,2,049content pressure, source bytes, three proof
variants/closed-copy committed joins and later actual039 App baselines/fairness
remain required. This is ordering within the44-instance matrix, not a reduction.

The fresh UX integration consultation passes for design only. It confirms one
session/projection above both browsers, full canonical project targets, the sidebar
outside-filter hint only for known Excluded rows, truthful Pending/Unavailable empty
states, stable owner/visit/connection focus scopes, precise Stop/Retry/reload
recovery, committed-preview wording and bounded editor/results space. App wiring
and rendered/native acceptance remain unfinished; no new product decision is needed.

### Retained broad-family failure and complete verification correction — 2026-11-28

The first15-instance attempt actually returns outer2 at SDK14544. Desktop
distinct100 and mixed100 pass. Repeated1000 exceeds the unchanged600,000ms native
deadline and reaches its final canonical GET with a disposed request context;
twelve later cases never execute. All1,347 source bodies and seven launch-guidance
hashes remain exact. Preserve every original and the failure classification.
Nine closed original/copied DB/WAL/SHM pairs retain16,714,264bytes per side.
Independent actual custody passes:477 run files/96,687,515bytes, six positive
closure records and no remaining owned processes or TCP/TCP6 listeners.

Complete forensic construction returns actual0 at SDK3871. Independent packet
readback verifies570 originals/96,986,559bytes across five closed roots, seven
empty directories,573payloads,9ZIP/578manifest/10projectfile unions and2,407member
reads. Archive20,360,348bytes/SHA25611fb373d86c22f62f2627a00ad69a00854285854e324852211199068359c6e06.
Its qualification_pass remains false. The first builder proposal incorrectly
indexed the absent native_pass field of the failed campaign; the corrected source
requires the actual missing-field/error/native-exit1 shape before construction.
No original is discarded or relabelled; construction and later readback remain
external to the captured roots.

Read-only performance sampling measures the test worker's main thread consuming
approximately one core while the API, renderer and scientific worker are mostly
idle. Installed test-runner source supports a repeated step-tree traversal
hypothesis with approximately60,000 preceding steps; no exact JavaScript stack
or application acquisition slowdown is inferred. Both result-verification stages
remain outside the trusted input-to-painted-settlement acquisition clock.

After verified complete forensic retention, extract only the post-gather oracle
into pure rowOracle.ts using node:assert/strict. Scientific implementation source
review confirms every original branch: canonical row order/identity, unresolved
and reportless state/nulls, nonpending API status, lowercase64hex input hash,
every requested descriptor's presence and exact ready/unavailable value/state.
Object.is behavior, including signed zero, is retained. Explicit missing-row,
result and cell guards only improve failure messages. Browser observation,
all16-row API batches, HTTP/project/source-array assertions, complete observed and
reported evidence, return values and all clocks remain byte-exact in the caller.
No scientific, production, resource, policy or deadline change is introduced.

The new candidate has1,349 selected sources: add the pure oracle and its unit
controls, change only workloads.ts delegation, preserve all other1,346 bodies.
Twenty-six controls cover mixed ready/unavailable/unresolved/reportless rows,
requested subsets, missing/swapped/foreign rows, pending results, bad/missing hashes,
missing descriptors/cells/results, wrong states, unequal/coerced numeric values,
nonnull unavailable values, signed zero and corruption of the final cell in the
1,000th row. All pass. Strict typing of all16native files, frontend typing and lint
return0 with source equality. Initial TS7022 is retained; an explicit
DescriptorValue annotation resolves it without suppression. Production build
evidence is unaffected and reused for unchanged production bodies; no new build
or native qualification is claimed by these focused checks.

Recipe7 repeats the same failed repeated1000 desktop cohort in a fresh store with
the same32entry/8,192atom/250ms poll/retry1,000/disposal15,000 tuple, tracing,
600-second native and900-second outer phase deadlines. Fresh source1349/current
guidance, exact original process proof, unused output, ports, actual launch and
prospective attachment remain mandatory. Only actual complete native, custody,
scientific and performance readbacks can qualify the correction. Then resume the
full44-instance matrix; no cohort, physical limit or independent acceptance is
reduced to obtain a pass. Main App integration and final delivery remain unfinished.

### Corrected1,000-entry native result and remaining acquisition matrix — 2026-11-28

Recipe7 actually returns0 at SDK92472 with1,349 selected sources and all seven
launch-guidance bodies unchanged. Exactly one native repeated1000 Chromium case
passes without skips/failures/flakes/retries/errors; native wall57.848637seconds.
Independent architecture, scientific and performance assessments pass. All1,000
distinct entry/instance/current-source identities and28,000 observed cells across
both stages match the retained API reports. Each stage keeps63 manual verification
batches. Cold starts with null reports, one allocation and32 bounded waves
(31of32entries plus8); new-client warm reuse has32 READs and no allocation/demand.
Remount, exact retirement and the full final canonical project DTO pass. Three
original/copied raw pairs retain9,167,120bytes per side after positive closure.
The43 original run files/62,741,464bytes remain closed and retained for the finite
family collection; no new per-case ZIP is required.

Cold18,376.6ms and warm3,537ms miss the2,000ms/100ms and5,000ms comparisons. The
165 page requests include127 READs/5,545,790response bytes. All123 observed cold
long tasks fall within that measurement, totaling7,185ms/max77ms;31 warm tasks
total1,813ms/max82ms. Serial warm READ response durations total1,372.39ms. These
show real standalone-browser and transfer costs, with no exact function attribution
or exclusive cross-clock decomposition. The42.1MB heap snapshot establishes no
peak or growth bound. The original failed case's partial values remain failed.
Faster completion of the corrected verification does not establish application
speedup or production readiness.

At the same experimental tuple, recipe8 covers all remaining15 acquisition
runner/file/title instances on corrected sources: all16 minus the now-passing
desktop repeated1000. Include a fresh desktop repeated100 because its earlier
passing source inventory was1347. Seven desktop and eight mobile instances use
unique oracle2 IDs and fresh stores; no selector, inner deadline, phase limit,
science, admission or resource bound changes. Actual performance continuation and
bounded architecture preparation assessments pass. Fresh current-source/guidance,
original process proof, ports/isolation, real launch and15 genuine prospective
attachments remain required. Their execution/terminal/closure/raw/semantic and
performance results must be observed. Complete the28 other matrix instances and
final candidate gates afterward; no App/default/fairness qualification is inferred.

### Qualification correction — explicit Stop fallback and canonical intervals

The second family attempt remains failed: actual82055/outer2, five passing desktop
cohorts, partial-coverage assertion failure and nine unrun instances. Complete
forensic2 custody independently passes (archive SHA61d73f5d73fc7b6d88b979a8eda66423d1bf20824bc1dd76f7e9698533275bff);
all captured roots remain closed. No historical outcome is relabelled.

Current complete rows retain all values and cell states on Stop while the
missing-descriptor fallback reason explicitly changes to `Update stopped`. The
new full100-row oracle permits only that transition. The complete two-row
lifecycle subset uses the same oracle; unfinished rows retain separate checks.
All canonical preservation tests compare full GET DTOs across explicit unchanged
intervals, with a fresh post-edit checkpoint before recovery and separate
reference/capacity intervals around intentional source annotations. Raw import
and edit responses remain operational inputs and retained evidence. No timestamp
normalization or field omission is allowed.

Validation3 records66 meaningful unit controls, strict17native sources, frontend
types and lint actual0/source unchanged. Validation4 renews affected native
typing after the final lifecycle caller correction. Bounded architecture/science
review precedes fresh partial and held-acknowledgement execution; remaining native
families, actual039 App integration, final all-seven gates and release remain open.

### Acquisition composition and lifecycle readout correction — 2026-11-28

Independent scientific coverage now composes16unique acquisition instances,
8perrunner, from retained successful runs and five verified passing desktop-prefix
cases in the failed families2attempt. Exact relevant main-caller/oracle/workload
bodies support scoped reuse; neither failed attempt becomes successful and this
is not a current full-feature gate. All8freshmobile cases pass bounded custody,
scientific and performance review, with every timing miss retained.

Actual lifecycle33291terminates2: first laneABA passes, heldDELETE fails the
pre-Stop pending-TPSA assertion,8notrun. Complete153-original/six-root custody and
forensic7,339,647-byte packet independently pass (SHAd755fa9f7936e0e1c2a248fbf8cf69220ee680a8dba4975a1aeac4a1162cd560);
all six roots remain permanently closed. The formatter omitted the matrix's sparse
current fallback, while production projection already interpreted it.

Two mounted-harness reds preserve this mismatch, one with the original demand ACK
and later-row READ held. The test-only effective-cell formatter preserves explicit
cells and exact ready values, maps sparsecurrent from facts.missing, sparse
unverified/pending to pending/null and unavailable to unavailable/null. Missing is
reserved for absent authority. The source-byte singleton check explicitly expects
unavailable/null in both terminal row branches. No production authority or work is
granted by this readout. Current1352sources change three existing test/native files
and add a formatter plus14union/precedence/value controls. All101focused cases,
strict17native inputs, frontendtypes and lint pass; bounded source reviews and
fresh native lifecycle execution remain required. Original19harness case bodies
remain except the configurable test mount helper and two additional reproducers.

Source-derived dense resource-oracle matcher counts justify a later assertion-only
conversion before first resource execution: preserve every predicate, complete
fields, API/source/owner checks, clocks and limits; add meaningful corruption and
old/new equivalence controls. This is not an unrun failure or speedup claim.

### Passing component checkpoint before actual039 integration — 2026-11-28

Resource-oracle extraction changes three native callers and adds one pure typed
assertion module plus90meaningful equivalence/corruption controls. Together with
the unchanged readout/original oracles,191cases pass, as do strict18native inputs,
frontend typing and lint. Bounded architecture, scientific and performance reviews
pass on the1354source candidate and explicitly reconfirm the prior readout bodies.
Coverage-superset/empty-request/first-find/Object.is/nullish/fullJSON predicates,
requests, qualification, batches, owners, clocks and limits remain. Only the
undefined-property nonJSON boundary was tested; prototype behavior is an explicitly
untested out-of-domain limit. No resource success or speedup is established.

All five Python-helper suites pass249cases together; API/packages plus helpers
pass mypy285files. Root Ruff initially fails47locations exclusively in the unchanged
historical retained rejected Python snapshot. Apply only the alreadyqualified
upstream normalization fromf3deefa6: rename the unchanged18214-byte body to .py.txt,
retain the original checkpoint as exact gzip, update one inventory path key and
adopt its three upstream receipt/readme/gzip files. Every current blob matches
upstream, all57record identities stay exact, independent custody passes and fresh
root Ruff passes without configuration exclusions. Record1354→1355selectedbodies;
the previous1354 are unchanged. Failed lint/source/native evidence remains intact.

Commit this coherent passing component state locally, with App-unwired and
qualification-incomplete status explicit. This is not feature completion or push
readiness. Next normally merge actual verified039master, resolve/review actual
conflicts and validate affected contracts. No standalone-family prerequisite
requires delaying that reconciliation. Capture four legacy161App baselines after
integration but before wiring; later run four comparable entryfilters162 baselines
and four fairness instances. Mode repetitions supplement44uniqueidentities.
Remaining lifecycle/resource cases may run on the frozen validated merged
component base before wiring. Final all-seven/full-gate/protected delivery and
release requirements remain unchanged.


### Actual released039 integration and lifecycle qualification — 2026-11-28

Passing component 9f173257 integrates actual terminal master f3deefa6 of the released039 base through
normal merge 085c9db1. Both parent histories and all delivered ownership boundaries
remain. Eight integration phases pass, including 2,787 frontend and 264 targeted backend
tests. Ten fresh lifecycle instances on that component with 1,391 selected sources component pass actual session9413
terminal0, complete raw custody and bounded architecture/scientific/performance
readback. Earlier failed lifecycle evidence remains failed and closed. These are
component qualifications; App integration and final feature gates remain open.

### Measured cache scaling correction — 2026-11-28

The first actual ten-instance resource campaign32280 terminates with exit2: foreign1000 desktop
passes, content2049 desktop fails its unchanged 480 second initial foreign-report
qualification wait with 144 entries pending, and eight instances never run. Native
1,200 second and outer 1,500 second pressure budgets are not exhausted or extended.
All 12,208 originals and 556,321,355 bytes across six roots remain closed. Independent full
forensic readback verifies every original, 1,391 selected sources and seven guidance files, six raw pairs and
the exact multipart union. Required supplemental release evidence is:

- issue162-native-resource-failure1-01.zip, 39,983,151 bytes,
  SHA256 1a619fc1c5b2eed4ca40475978cf036607c6bfe17055442c932560b8c89bcfd3;
- issue162-native-resource-failure1-02.zip, 77,409,449 bytes,
  SHA256 bcc449909c358dbd59834b65465191d4174b6846389346486ba714e0006fbbbb;
- each adjacent literal 107 byte checksum and the complete index as `issue162-native-resource-failure1-retention-index.json`
  (a byte-exact publication copy of local `retention-index.json`, SHA256 1ca408082f563bcd6bb7465adb49f9ae03b43cb12eb9d31552f731e7426e8e2c).

These local retained assets are not claimed publicly available. Original capture
caller/result envelopes were recovered exactly from their original transcript
records, without rerunning capture or native work. Actual packet construction56216
terminates with exit0; independent complete packet custody passes, qualification remains false.

Measured diagnosis rejects another assertion-overhead correction: 6,556 matcher
durations total 226.9 ms, while 1,119 complete worker turns occupy 487.52 seconds. All
1,905 prunes are below capacity yet compute unused pin hints over 3,852,289 source IDs.
Controlled original then candidate experiments use identical synthetic operational
SQLite fixtures, 32/32 and 1904/2048 record/request dimensions, two warmups and seven
samples per observation mode. They contain no calculated molecular reports.
Original session92270 and candidate session54515 both terminate with exit0 with exact source/guidance maps,
logical/artifact equality and on/off SQL equivalence. Unobserved high-point medians
are 27.741971 → 10.444100 ms; observed medians 67.678493 → 26.946145 ms; SQL 13 → 1.
The observer still adds overhead and content-row loading remains. No whole-worker
speedup, native 480 second recovery, capacity success or production default follows.

The production delta only resolves pins once inside the first eviction-required
iteration. D-201 records unchanged pressure/retirement/source authority, intentional
removal of the unused query dependency and truthful observation. Twenty new real
SQLite pruning controls have six meaningful original-code failures, then pass with
the correction. Observer/source/hash/owner/turn/pressure controls retain exact
current-data and full2049 requirements. Sixty-five pure witness corruption cases,
frontend types/lint and strict 19 native TypeScript inputs pass.

The first combined backend collection fails seven equivalence cases with 353 passes because
prewarmed ORM default descriptions bypass its argument-only fixture clock. Both
independent reviewers return CHANGES_REQUIRED; this failure is retained. The
test-only correction restores callable arguments and both cold/prewarmed default
descriptions, including raised exits, without normalizing any field. A minimal
ordered reproducer and four new controls show RED→GREEN;100 focused and 12 ordered
checks and the final combined 364 case collection pass. Root Ruff, mypy over 287 files and
production build pass. All 587 frontend/native/config inputs remain exact after the
fixture-only change, so the four passing frontend phases are reused explicitly.

Architecture, scientific implementation and performance bounded assessments pass
for the same correction with 1,394 selected sources correction after inspecting the complete eight-file delta,
actual logs/capsules/provider joins and controlled comparison. They do not replace
the required all-seven final feature gate. Detailed local evidence is retained
under .issue-11-evidence/issue162-cache-pruning-* and
issue162-cache-prune-benchmark-*; source snapshots distinguish original1391 and
corrected1394. Documentation added afterward changes no selected code body.

Next commit this coherent passing local checkpoint, then run a fresh ten-instance
resource recipe, putting content2049first while preserving every original selector,
runner, workload, clock, bound and timeout. Require complete actual terminal,
closure/raw custody and fresh-analysis-copy private joins; never open original or
audited retained native databases with SQL. Preserve all 44 unique native identities.
Legacy039 App baselines must precede wiring; measured admission comparison, App
vertical integration, comparable baselines/fairness, all-seven feature assessment,
full candidate/exact-merged gates and verified 0.40 delivery remain open. #163 and
parent closeout follow; no endpoint or exclusion is reduced.


### Resource3 partial native result, complete custody and byte-episode oracle — 2026-11-28

Local cache checkpoint a9451545 has 1,394 selected source bodies. A fresh ten-instance
resource run (actual coordinator70777, terminal exit2) preserves all original workloads,
32-entry/8,192-atom experimental admission, limits and deadlines. Desktop content2049
passes in602,223ms, including the unchanged initial qualification helper window:563
READs complete in445.409s against its480s limit. Desktop foreign1000 passes in148,461ms.
Joint source bytes then fails the one-consumer assertion after the reference and
capacity acquisitions; seven instances are NOT_RUN. The whole attempt remains
incomplete and failed. Individual native passes do not complete resource qualification.

Independent architecture custody and bounded scientific/public and performance
assessments pass for this scope. The public/ordinary-worker history contains2,049
distinct qualified scientific hashes, an actual2,048-loaded-pin capacity failure and
exact retirement/READ-first same-hash recovery. The other case retains all500 foreign
reports and1,000 distinct current hashes with truthful unobserved pin metrics below
capacity. Private committed-copy source/binding/content and retained failure/recovery
lineage joins remain OPEN. Historical publication, precommit samples and final durable
state are separate evidence. No general speedup, strict-host result, production default,
full44-instance, App or feature qualification follows.

The complete failed attempt is retained under the same forensic requirements:

- issue162-native-resource-failure2-01.zip:77,696,729bytes,
  SHA2564a6b2e81e3ff50ccaf70c35144ec20ca392d97d2d5ece8c4fac1c6c7b7c758b1;
- its107-byte literal checksum, SHA256729e9c9e7137e01777c403fddb4748e6d6cf19122deadf319157138539861778;
- the8,342,555-byte retention index, SHA256dfb1ee281a67f9b695adab7be3306429a263388a64958d54e78b405fad5889ad,
  to publish byte-for-byte as `issue162-native-resource-failure2-retention-index.json`.

These supplement the earlier failure1 assets; no public availability is claimed.
Actual builder6888 exits0. Independent full readback passes all12,463 original files
(752,549,482bytes), five original roots,1,086 directories/eight empty directories,
12,466 exact payloads, recursive archives/manifests/CRCs and all nine raw database/WAL/SHM
original-copy pairs with18 distinct inodes. All eight original/preparation/execution/
retention roots stay closed. Receipts are under
`.issue-11-evidence/issue162-native-resource-failure-retention-readback2` and
`.issue-11-evidence/issue162-resource3-native-public-readback1`.

The byte failure is qualification scope, not observed controller overlap. Its first
consumer retires before the later capacity action. Keep the unchanged one-consumer
and per-request bounds separately on the drained reference and automatic episodes;
require the actual cold-reference issued owner, exact higher-sequence DELETE200/full
body and an idle reference snapshot. `responseAt` records response headers before
body capture; it is not completed acknowledgement or controller-validation time.
Browser sample timing and Node traffic timing are different clock realms. Capture a
new Node monotonic fence after awaiting the correct-project idle/no-mutation/no-reading/
no-unsettled/no-consumer snapshot and draining captured bodies, before the capacity
action. Every later allocation request must follow that fence. Preserve full traffic,
original/current bytes, scientific/healthy-value, finite subdivision, singleton and
no-automatic-retry predicates. The old failed trace has no newly captured Node fence;
never manufacture one or relabel that native failure as passing.

The three-path qualification correction adds43 focused controls, all passing, including
missing/wrong/malformed/failed/low-sequence acknowledgements, unfinished idle state,
invalid offsets/clocks, early allocation, orphan mutation and multiple owners per
episode. Web typing/lint and strict20 native TypeScript inputs pass; production build
passes with its existing chunk-size warning. An initial six-error lint result from
three untyped test JSON values remains retained; type-only annotations correct it,
then43 controls/types/lint/build pass again. No production/controller/shared bounds,
chemistry, API, schema, version, cache capacity, admission default or deadline changes.
Source selection becomes1,396; all1,393 other existing bodies remain exact.

Architecture and scientific design permit a separately named selected-native-pass
analysis authority for the two actual passed cases, preserving the failed outer result
and full forensic/index/prospective provenance. It must reject failed/unrun/unknown or
source-affected selections, prove relevant-input equivalence and fresh closure/raw
custody, and use only additional fresh disjoint analysis copies for SQL. That consumer
and the required private joins are not complete. The existing proof3 whole-complete-PASS
consumer remains unchanged. Do not count the two cases as fully qualified until these
conditions and semantic/performance readbacks are satisfied.

Next qualify the corrected byte cases and remaining resource instances freshly, then
run four released039 legacy App baselines before any wiring. The prepared project-refresh
helper/test draft remains unapplied. App, measured production admission, comparable
browser baselines/fairness, final all-seven and full candidate/merged release gates,
release/closeout and child163/final parent acceptance remain required.


### Remaining resource8, private proof3 and legacy-baseline setup — 2026-11-28

Local qualification checkpoint b970d02d preserves1,396 selected sources and the
unchanged production behavior. Actual remaining-resource coordinator66130 exits0:
all eight exact selected instances pass without retries/skips/flakes, with source and
seven guidance bodies unchanged. Independent architecture custody passes12,720files,
1,214,498,795bytes,1,205directories, all24 database/WAL/SHM original-copy pairs
(37,824,248bytes per side/48 distinct inodes), all eight prospective attachments,
lossless logs, complete source capsule and fresh kernel/port closure. This is the
remaining eight-instance component, not full44/App/scientific completion.

Before any later source change, the existing validated, unchanged proof3 consumer
runs serially for desktop and mobile on additional fresh analysis copies outside the
checkout. Actual56471 and33757 both terminate0 and their committed joins pass:
three actual private producers/captures/jobs, three recomputed raw-source fingerprints
and one final2,001-byte sealed three-association envelope per case. Original and
audited retained stores receive no SQL; their custody is rechecked. Full source1396/
guidance7 checks pass before and after both consumers. Independent semantic readback
of these results remains scheduled; no intermediate envelope growth or saturation is
inferred. Results/authorities are retained under
`.issue-11-evidence/issue162-proof3-resource4-private-preparation1` and the separately
owned `/datadisk/dev/neistra-issue162-proof3-analysis` output. Other pressure/foreign/
byte committed joins and the selected-pass consumer remain OPEN.

The first actual released039 legacy App-baseline attempt80887 exits2 before `openApp`:
its fixture tries to create a group with no entries, rejected by the existing
minimum-one-entry API. One case fails, three do not run and zero baselines qualify.
The first prospective capture also refuses because this early attempt already ended;
zero genuine attachments are preserved as such, without retrospective reconstruction.
Next launch, actual-start persistence and all prospective captures are orchestrated in
one awaited tool sequence before returning to a model boundary.

Full failed originals and all capture failure records receive independent custody and
archive readback. Supplemental future release assets are:

- issue162-native-browser-baseline-failure1-01.zip:6,862,116bytes,
  SHA256a21f943121ca9d0d637b5c16307355fcaaa32036ef704159b3be3b8696b2e6e6;
- its115-byte literal checksum, SHA256e4475f1d73373d2a64014f6603edbf56aa28517623b4b60bddd6980cf03dd46f;
- the196,945-byte index, SHA25636bb0971d06873fb24d09f19d3c3a7947756a46d33f103e4f0899ea40427a5f7,
  published byte-for-byte as `issue162-native-browser-baseline-failure1-retention-index.json`.

No public availability is claimed. The packet preserves264 originals/11,393,804bytes,
five original roots,267 exact payloads, all recursive manifests/CRCs, declared empty
directories and three raw database-sidecar pairs/six inodes. Independent readback
passes all eight original/builder/execution/retention roots before correction.

Correct only the common Node fixture through existing supported APIs: take one real
Ungrouped entry, create the fifth group with that sentinel, identify the new group by
ID difference, then restore the sentinel to Ungrouped with the returned revision.
Assert the fifth group remains empty, four original group memberships and the entire
Ungrouped partition remain exact, and every original100/1000 entry remains present.
Keep final isolation and canonical capture after setup, retaining actual DTOs/history/
timestamps. No extra molecule, API/schema relaxation or production change is needed;
both legacy and new-control modes use this same setup before their measurement clocks.

Fresh strict20 native TypeScript inputs pass. All588 other selected frontend inputs,
including App, controls and their tests/build configuration, remain exact, so their
43-control/types/lint/build evidence is reused with an explicit body comparison.
The new fixture still needs four actual fresh legacy App instances; App integration,
measured admission, comparable mode/fairness, all44/final all-seven/full release gates
and the program endpoint remain OPEN. The UI and refresh drafts remain unapplied.


### C2 local App integration after four legacy native passes — 2026-11-28

Actual baseline5 completes four exact100/1000 desktop/mobile legacy App cases with outer0, no retries/skips/flakes, genuine prospective attachments and independent architecture custody PASS. Original failed baseline4 remains unchanged. Baseline performance/private internal-job accounting remain separate open gates. Preserve source785aa8e2 and its1396+7 bodies in the original owned qualification checkout while implementing in the isolated `feat/issue-162-app-integration` worktree.

Apply the prepared controlled browser and refresh helper, connect one App-level criteria session/matrix/acquisition above both responsive mounts, and remove the superseded workspace filter store and local browser sort. Preserve canonical group/action/navigation/inspection/selection semantics and filtered displayed order. Retained parsed metadata survives refetch errors; source-preview messaging describes committed inputs. The sidebar hint requires an actual excluded projection row, not pending or unavailable. Exact query/client/session refresh guards and own AbortSignal protect canonical publication.

Forty-six focused bridge/admission/refresh controls pass. Sixty-five migrated browser/App/persistence controls pass. The initial complete frontend run reports2923 passes/five failures: modal Name/status selectors need narrower scopes after adding controls, and three runtime CSS variables need declared defaults. All five are corrected;39 focused cases and full lint pass. Full rerun passes all2,928 tests across173 files; full lint and production build pass. Native integration checks remain pending. The32-entry/16384-atom admission candidate and250ms poll require measurement/final qualification; no production default approval is inferred.

The separate private evidence consumer now has129 passing disposable controls after meaningful retained RED failures. Actual independent scientific implementation, architecture and performance code reviews PASS for the same three verifier bodies, with explicit unused baseline-fixture reconciliation. Caller-bound GO, fresh custody, analysis on additional disjoint copies and independent result readback remain. No native SQL/copy or private qualification is claimed by preparatory checks. Full44-instance composition, all-seven same-final-candidate review, full candidate/merged release gates, version/tag/release/child closeout and #163/parent closeout remain required.


C2 qualification handoff correction: the new-control baseline source guard now follows the actual extracted App bridge, requiring one `useEntryFilters` call, both responsive bindings, the bridge criteria/matrix owners and absence of the retired workspace filter store. It records the bridge body SHA. The legacy mode guard is unchanged. This is a structural input check, not an executed native result. All20 strict native TypeScript inputs pass; App production bodies and prior2,928-test/lint/build evidence remain unchanged. The original source785 qualification tree remains frozen.


### C3 rendering mechanism experiment — 2026-11-28

The first integrated App source9df51c2c completes four exact100/1000 desktop/mobile native baselines, with all original19 operations/full matching DOM order retained. Independent custody/performance and internal-job accounting remain separate. Preserve that checkout/source capsule for readback while measuring in an owned rendering worktree at the same base. Independent workflow/architecture consultations select a bounded default-memo row and one-pass group-index experiment with immutable captured callback/scope authority. First capture actual React commit work on a real App1000-row fixture; then correct, keep full-DOM/canonical/action/focus regressions, repeat identical measurement and unchanged native comparisons. No UI windowing or scientific/acquisition policy change is authorized by this step.


C3 actual mechanism correction: a real App1000-row React probe retains all ordered DOM rows but observes1000 row launcher presentations on each matching-all name prefix, with466–636ms React update work in the initial fixture. The candidate stabilizes captured command/action/selection/load callbacks, uses default shallow row memoization with handlers inside the row, freezes the canonical group scope basis, supplies per-row hidden scalars and indexes groups once. No callback comparison is omitted and no latest-action ref retargets a captured event. The probe now observes zero repeated row presentations while retaining the same1000 rows and order; these are JSDOM/React mechanism observations, not native paint or controlled-host speedup.

Four new row-authority controls preserve replacement/retained callbacks, exact legacy-equivalent scopes and deep clones through source/revision/project changes, current states/inspection and actual drag consume/cancel behavior. All2933 frontend tests across175 files, full lint, typecheck and production build pass on unchanged selected candidate bodies. Initial fixture failure (mocked project list incorrectly empty), meaningful old-render RED and a test-only unsupported lookup option type correction remain recorded. Repeat the unchanged19 native baseline operations on both100/1000 cohorts/runners, then complete broader native filtering/fairness and final same-candidate all-seven/release gates before readiness.


### C2 resource joins and comparable rendering readbacks — 2026-11-28

The original scientific checkout remains785aa8e2 with1396 sources/seven guidance
files frozen. App9df51c2c adds the integrated owner; rendering4cdb9639 adds captured
callback/canonical row-scope stability and default shallow row memoization.
All2933 frontend tests/175 files, full lint/types/build pass on the rendering bodies.
The complete8file rendering diff receives bounded architecture PASS.

The unchanged19-operation browser comparison completes on100/1000 entries and both
runners before and after rendering. Independent custody verifies all four post-render
passes,4589 files/181460208B,1404 exact sources/seven guidance entries,12 original/raw
pairs and all eight child sessions absent. Post-render SDK46412 exits0 with exact
intended/actual terminal arguments. All three audited native roots remain closed.
Earlier pre-render10000/2000 display-budget discrepancy remains strict-terminal
NOT_PASS; its bounded descriptive/custody treatment is not a generic exception.

Independent performance readback verifies zero predicate API traffic and unchanged
canonical state/geometry/order across all12 comparisons. Common-name final-event
feedback for1000 entries is994.4→59.0ms desktop and888.7→40.4ms emulated mobile.
Residual maxima2692.3/2109.9ms and16/19 target misses remain explicit. Full DOM is
retained; no strict-host, statistical speedup or bounded-DOM claim is made.
All12 ordinary traces contain zero productive/materialized jobs; primary counts on
12 extra disjoint copies are zero. Reviewers do not claim to reproduce those SQL counts.

Private verifier preparation5 corrects two source-contract assumptions without
changing production: the pending wire row includes explicit null source_failure
while its qualified current snapshot omits it, and effective descriptor coverage
includes installed enabled categories beyond the raw requested IDs. Exact field,
source/owner/generation/turn, missing-capture subset, scientific, retirement and
custody guards remain.265 disposable controls, Ruff3/strictmypy3 and actual migration
schema positive pass; architecture/scientific implementation/performance each PASS
the same final three code bodies. Earlier failed consumers/results remain retained.

Fresh primary custody rechecks33 raw pairs/66 distinct inodes and22 historical
sessions before eight new caller-bound authorities and primary GO. Actual SDK74355
exits0: both capacity pressure, both foreign1000 and four byte joins pass only on
new additional copies. Original/audited retained inputs remain unchanged; none is
SQLite-connected. Resource3's whole outer2/incomplete/failed status remains literal.
Pressure retains both genuine failed/recovery tails,2049 historical inputs/2048 final
cache records and1848 still-requested foreign entries. Actual11 retained-released
plus one absent owner is public higher-sequence ACK evidence with qualified final
absence, not an invented SQL release flag. Independent semantic result readback
passes:6110 sources/6112 publications/6108 current sealed reports and1004 retained
captures across136 private jobs are independently joined to actual public bodies
and ordinary traces. This is not whole44/App/feature qualification.

Twenty real-App functional instances plus two actual desktop browser-zoom instances
are now authored and applied locally. A closed coordinator suite selects only these
two files through a fixed inherited non-reusing configuration, preserving the old
family argv, exact discovery/execution identity and all process/raw/prospective
safeguards.107 pure controls, helper typing/Ruff,24 strict native/test/config TS inputs
and scoped typed lint pass; native execution and bounded implementation review remain.
A pre-READ null report proves an absent current-entry binding, not globally cold
semantic content or a required chemistry job. No cache clearing or skip substitutes
for Stop/independent owner/one-Retry/exact retirement controls.

A scientific design assessment accepts a real-App ordered admission case with three
distinct small sources and connected8193/16384-atom V3000 inputs. The source/API bound
is16384; the kernel's existing1024-atom limit intentionally returns unavailable/null
scientific outcomes for the larger fixtures. Require actual source membership,
three stable8199/16384/3-atom waves, terminal progress, exact retirement and preserved
original/canonical state. Import cost and artifact-byte budgets still need actual
qualification. This design and the prepared four fairness cases are not native passes
or approval of the32/16384 production candidate. Final all-seven/full gates/release
and the subsequent #163/parent endpoint remain open.


The new actual-browser-zoom file is selected only by the desktop project in both
the owned integrated configuration and the ordinary root suite. Its exclusion from
the emulated mobile project introduces no authored skip or change to an existing
test identity. Strict native typing passes after that routing correction. Actual
`--list` calls for both configurations discover exactly20 functional identities
(ten per runner) and two desktop zoom identities, with no execution or created store.
This is discovery evidence only; all22 workflow executions remain pending.


### Native temporal-oracle correction and atom-boundary implementation — 2026-11-28

The first22-case integrated attempt at6c0ba31c exits2 after four actual desktop
passes (both themes for preset/domain behavior and320CSS keyboard/reachability/axe),
one held-response/edit failure and seventeen unrun. All22 prospective attachments
are genuine; exact terminal arguments match. The complete attempt remains failed.
Independent custody verifies15 original/raw pairs/30 inodes,1408 sources/seven
guidance hashes and all ten historical child sessions absent. Complete305-file
original retention and all eight original/builder/execution/packet roots are closed.

The preserved forensic assets for future release publication are:
- `issue162-integrated-native-failure1-01.zip`:14,455,981B,
  SHA2566a1f0a1b91f043a44030810dc8aaa48df596fa8e613a676141baf0e17878f312;
- its exact109-byte literal `.sha256` sidecar;
- local182,132-byte index, SHA2563c5269502c258e160c56584c6aead0b0af72fb2bc9a318aa39f38b412b066c73,
  to publish byte-for-byte as `issue162-integrated-native-failure1-retention-index.json`.
These assets are retained locally, not yet published.

Independent diagnosis identifies a test-ordering defect. A held mixed READ contains
former-source A and independently current B. The existing controller and regression
contract deliberately retain that READ for B; matrix source replacement already
revokes A's epoch. Waiting for global idle before delivering that predecessor makes
the test block its own progress. Actual cleanup releases it, then the automatic
fresh-A request returns current carbon1 and the captured UI reaches idle. No product
cancellation, timeout, scientific method or source-currentness policy is changed.

The corrected oracle first establishes both original READY bindings through ordinary
sidebar visits and exact source/method-qualified public proofs, before any filter
dependency or response route. This prevents an uneven warm-cache partial reply from
publishing B before the hold; no global cold-state assumption is made. It then holds
two genuine backend responses. Before predecessor release, source-qualified
sidebar/current backend proof establishes A1 while filter
membership remains pending/nonmatching. Deliver the mixed response and hold the
fresh-A filter READ: B3 becomes excluded while A remains pending, proving former A2
cannot revive membership. Only then deliver the exact fresh response and require
idle, current A1, canonical selection/inspection, originals and exact Undo/Redo.
Both barriers release during failure cleanup. Existing deadlines and scientific
source/method qualification remain; the checks are stronger, not a new abort policy.

Two new native sources exercise the real App admission path. Deterministic V3000
source generation occurs only within a selected case; large molecules remain hidden
from viewer loading. Actual graph/membership/original/current bytes and verification
budgets are checked independently. Three distinct small sources have three atoms
but carbon2/3/2, so inclusive carbon2–3 matches all three. The8193/16384 sources must
finish with unavailable/null model outcomes under the existing1024-atom kernel
limit, and exact8199/16384/3-atom waves must advance through one retired bulk owner.
Initial inspection order follows the actual null state contract. Four cloned genuine
traffic challenges reject missing/truncated demand, absent prior READ and forged
large numeric authority; these negative controls await actual native evidence.

Strict26-input native TypeScript plus Vite declarations and scoped typed lint pass
on all three new/corrected test bodies. Initial readonly-clone typing and unsafe
selection access failures are retained; corrections preserve deep clone isolation
and assert the actual runtime empty-selection/null-order contract. No native,
chemistry import or boundary behavior is claimed by these static checks. Bounded
implementation readbacks, fresh native execution/custody, four fairness instances,
full44 composition/final all-seven and candidate/merged release gates remain.


### Native project-departure fixture correction — 2026-11-28

At ac926394 the second24-case attempt exits2: four held-read/edit cases pass across
both themes/runners, the first desktop boundary case fails in cleanup and nineteen
remain unrun. Its main-workflow evidence records the exact8199/16384/3 admission
waves, source/graph/original/current-byte checks, truthful large-source unavailable
values, three matching small rows, five rows after clearing and four cloned boundary
plus four cloned retirement challenges rejected. That evidence does not grant case
PASS: terminalVisit is absent and the whole attempt remains failed.

Independent architecture custody passes all eight failed-attempt retention roots,
359 original files/63,218,591B,1410 source bodies/seven guidance bodies, all24 genuine
prospective captures, exact SDK58303 terminal provenance and15 raw pairs/30 inodes
with6,954,800B on each side. Fresh closure seeds all ten actual child sessions and
finds no campaign survivor or occupied service port. Original stores remain unopened.
All eight roots are closed. The future release assets are retained locally:

- `issue162-integrated-native-failure2-01.zip`:15,835,858B,
  SHA2565b852974a4ca6caec92db6be39b835d40729d61905d951dfb045fcb4111a1940;
- its exact109-byte literal `.sha256` sidecar;
- local223,177-byte index, SHA2566849888525aebf11fa046d5792a813c84b27abb633a577d9944ba67330a99450,
  to publish byte-for-byte as `issue162-integrated-native-failure2-retention-index.json`.

The trace identifies a fixture defect: out-of-band API project creation does not
update the mounted App's cached Projects list. The cleanup then waits for an absent
list button. The helper now closes owned compact panels, creates an empty project
through the actual Projects/Create project form and captures the successful full
POST response. Exact returned ID must differ from the previous active project,
match canonical activeProjectId and return an empty project through public GET.
The existing15s exact higher-sequence DELETE proofs for every observed allocation
and demand, traffic drains, cloned negative controls and final recomputation are
byte-identical. No cache injection, API creation fallback, reload, deadline increase,
scientific or production change is introduced. Focused strict26-input native
TypeScript plus Vite and full-helper typed lint pass, with source1410/guidance7
unchanged throughout execution. Architecture readback and fresh24-instance
qualification remain required, then four fairness cases and final gates.


### Complete native workflow result and fairness method refinement — 2026-11-28

At29023b946464654da337bf1c33c91e2b4346a8f4, SDK75490 exits0 and all24 exact
workflow/boundary/desktop-zoom instances pass once, with no retry, skip, flake or
reporter error. Independent custody verifies all three roots,1410 source bodies,
seven guidance bodies, all24 genuine prospective captures, exact terminal arguments,
48 actual child sessions and72 DB/WAL/SHM raw pairs/144 distinct inodes with
20,619,280B on each side. Both8193/16384 boundary workflows complete normal-UI
terminal departure and exact retirement. The source ZIP is6,157,065B, SHA256
44c2fbb0b1c97bbf1f2dd2dd3dbad65eea863d407d896b041fa864bccde6b918.
This is public/native/custody evidence; committed-source/private-producer/resource
joins and full feature/default qualification remain separate. All three roots are
closed. Preserve the rendering worktree at29023 for literal postclosure analysis.

The first four-instance fairness attempt, SDK92667, exits2 after one failure and
three unrun. Its32 accepted21-atom first-wave sources bind at records706–802,
before ordinary claim805 and final changed active bind811. The required later
held-wave overlap is absent. The unchanged180s sample wait also times out during
cleanup. Neither successful retirement nor an extended final trace repairs that
missing overlap. This attempt remains failed and must never be relabelled.

Independent complete failed-attempt custody passes all eight roots,2123 original
files/66,710,404B, three raw pairs/six inodes/9,837,600B on each side, all four
prospective attachments, exact terminal provenance and fresh all-two-session
closure. No original or audited retained store is SQLite-connected. Future release
assets are retained locally:

- `issue162-fairness-failure1-01.zip`:24,453,775B,
  SHA256f7fca4e4a8da35df7cb059ef83f652d21e90923ef80c55931c98bc6ff1a1ce48;
- its exact100-byte literal `.sha256` sidecar;
- local1,367,908-byte index, SHA2567bc2692cb5344585f1d6e879b926efe3380741112dd79480add038fa251aa286,
  to publish byte-for-byte as `issue162-fairness-failure1-retention-index.json`.
All eight roots are closed; the archive does not qualify the failed case.

Performance, scientific-theory and architecture design assessments accept the
following explicit technical-method refinement (D-208), implemented only in a new
owned fairness worktree. Keep the existing runner-specific active editable fixture,
1000 distinct21-atom cohort,32/16384 admission,250ms polling, scientific methods,
retirement bounds and every existing timeout. Holding the first acknowledgement
prevents968 later inputs from advancing and selects a duration-dependent first-wave
overlap. Remove that hold. After the FIRST complete genuine pending PUT
acknowledgement and a prospective nonzero unsettled observation, submit the ordinary
job and perform the same trusted edit exactly once. Let the real controller
naturally advance its serialized waves; do not choose a favourable later wave or
retry until overlap occurs. This new experiment does not qualify the old adversary.

Freeze the complete public control history and exact producer prefix. Bind each
participating source/project/consumer/effective coverage/producer generation to its
complete accepted mutation. An identical equal-sequence renewal preserves generation;
an accepted higher sequence increments once for these inactive bulk requests.
Generation is never assumed equal to sequence. Record actual response body
completion; the shared observer's earlier response timestamp cannot stand in for
delivered acknowledgement. Preserve clock domains rather than compare browser and
Node performance clocks directly.

Keep ordinary claim within four productive derived turns and changed-source active
admission within one permitted prefer-bulk turn. Require two separate witnesses:
a source-bound pending-binding interval at producer observation of the new active
owner, and a completed authorized same-bulk-owner binding after BOTH active
publication and ordinary claim inside the immutable fence. The witnesses may use
different naturally advanced, individually authorized generations. Pending interval
reconstruction requires an earlier live accepted wave/generation, a member with no
prior successful binding in the complete fresh trace, a later successful same-
generation binding, and no intervening revocation or membership/generation change.
Describe this as reconstruction, not a literal simultaneous pending snapshot.
Counts or target_live alone are insufficient. Post-fence traffic/binds cannot
repair missing proof. Extend the existing source-pinned final replay with strict
schema dispatch while preserving held-v1 behavior and negative controls.

The supported1000-source endpoint must contain1000 distinct, model-qualified reports
with all14 requested values ready and finite, exact source/report/cell comparisons
and unchanged bulk canonical/original state. Unavailable/null does not satisfy this
supported cohort; it remains truthful and required for separate oversized fixtures.
Retain the exact manifest-derived active carbon decrement of one after C→N, changed
input hash and automatic publication. Traced work order and untraced100ms/5000ms
timing remain separate, with portable misses retained. Full postclosure final-trace
replay/source/sealed/actual-retained-private/resource joins remain mandatory.

The actual v0.39.0 tagged1222-source predecessor and owned49-distribution frozen
environment pass independent source/environment audit. Three literal published
browser baseline bodies verify716 identities/641 passes/the same75 exclusions.
New release helper preparation retains all nine DATA bodies and the canonical43
responsibilities. Four actual earlier #162 C2 packet/checkpoint pairs are retained
as historical local component context, not final-feature approval. Read-only
configuration checks and nine refusal controls pass; version0.40.0, full current/
merged gates, final all-seven, protected publication and closeout remain pending.


Natural-progress checkpoint d766238a preserves1,418 selected sources and seven
guidance bodies. The production-realistic cross-member wave proof passes51 pure
controls, strict native typing and scoped lint; actual architecture/performance
readbacks pass that bounded checkpoint. The first fresh natural attempt, SDK52069,
exits2 with0PASS/1FAIL/3unrun. API creation time `2026-11-28T12:19:36.789158Z` and
producer time `2026-11-28T12:19:36.789158+00:00` denote the exact same UTC
microsecond instant but the raw-string assertion refuses them. The original180s
cleanup timeout is also retained. Neither the observed prefix nor closure
establishes fairness success. No favourable retry or source-data repair is allowed.

Independent complete eight-root failed-attempt custody passes:2,185 original files,
69,730,315B; three raw pairs/six inodes/10,714,144B on each side; all four genuine
prospective attachments; exact terminal/capture provenance; both actual birth
sessions closed and all required IPv4/IPv6 ports refused. All eight roots stay
closed. Original and audited retained stores remain unopened through SQLite.
Retain these exact local assets for eventual release publication:

- `issue162-natural-fairness-failure1-01.zip`:24,145,078B,
  SHA2565e5d395a8f3a7b010ce464bae26d94f7cd8072e0d4a50a2e5632972e7929e1cc;
- its exact108-byte literal `.sha256` sidecar,
  SHA256aec1fbcfe4a387b759a69b2ad7ead88aa0f4331440245f5e043c560d5e1fecaf;
- local1,422,252B index,
  SHA256eb6790986b4f1adaab4af4fb5788adbe84f26d12f8fcbc8226ea6263e184acd5,
  to publish byte-for-byte as `issue162-natural-fairness-failure1-retention-index.json`.

Correct only UTC representation equality: accept `Z`/`+00:00` and zero-padding
through exactly six fractional digits, validate calendar fields and compare the
exact instant without millisecond rounding or tolerance. Reject a one-microsecond
difference, unsupported non-UTC offsets or greater precision. Preserve original
raw values and all scheduling/overlap/scientific/resource/deadline requirements.
Run meaningful old-oracle RED, complete focused GREEN/static checks and affected
independent readbacks before a new fixed-candidate four-case native attempt.


The exact UTC correction passes a meaningful old-oracle RED,61 complete controls,
strict27-input typing and scoped lint. Actual architecture/performance five-file
readbacks PASS; local checkpoint017d7cde preserves1,418 source/seven guidance bodies.
Fresh SDK69134 exits2: both desktop cases PASS, mobile traced FAIL and mobile timing
unrun. The first mobile failure is a15s wait for visibleReady; the original180s
sample cleanup timeout also remains. Actual trace/screencasts establish Carbon40
rendered centrally after normal scroll, while the mutation-only observer never
records that geometry change. No missing timestamp can be reconstructed afterward.

Independent complete eight-root failure custody passes:8,432 original files/
225,359,868B; nine raw pairs/eighteen inodes/36,635,672B per side; all four genuine
prospectives; exact terminal/capture provenance; all six actual birth sessions and
IPv4/IPv6 ports closed. Retain these future release assets byte-for-byte:

- `issue162-natural-fairness-failure2-01.zip`:41,096,167B,
  SHA2564bbe9005ac4d948f31698e53de940eee4597927f515b9fbd87720105c418ed6a;
- its exact108B `.sha256` sidecar,
  SHA256c016d6eca0625ba0048b5036b5f92a8a5329a54ef7020a9e338c4de8ff44493f;
- local5,681,662B index,
  SHA256d6d5d42e98e970466984616143701541a9f4cf93511c14ff0c5d94066ffc1424,
  to publish byte-for-byte as `issue162-natural-fairness-failure2-retention-index.json`.

D-210 authorizes only prospective sampler observation correction. Share one actual
serializable installer with eight focused browser regression cases per runner.
Keep the exact visibility predicate and mutation-based feedback/raw/retirement
observations. After the same first trusted capture timestamp, permit one pending
animation frame to re-query current nodes and record a newly visible current value.
Stop on completion, cancellation, failure/finally, replacement or page teardown;
retain full raw observation before cleanup. First reproduce scrolling without any
qualifying mutation against the extracted unchanged old sampler; then require
positive and hidden/disconnected/wrong-value/untrusted/remount/cancellation controls.
Every deadline, scientific assertion, priority/overlap contract and timing target
remains. Full affected checks/reviews and a new prospectively frozen four-case run
remain mandatory; this evidence never repairs the failed attempt.


Checkpoint0af0414a applies the sampler correction with16 browser instances,61 replay
controls, strict28-input typing and scoped lint; actual architecture/performance
complete six-file readbacks PASS. Fresh SDK16595 exits2 with0PASS/1FAIL/3unrun. The
sampler correctly observes trusted42→41,191 frames and completed teardown. The
required pending-at-active interval is absent: first-wave G1 binds702–797 and ends
at798; ordinary claim800 and changed-active observation803 follow; G2 starts829
and binds839. The second later-progress witness exists and observed priority bounds
fit. These facts establish an unsuccessful overlap experiment, not a scheduler defect.
The original180s cleanup timeout remains. Never relabel or favourably retry this run.

Independent full eight-root failure custody passes2,626 original files/83,015,758B,
three raw pairs/six inodes/11,922,464B per side, all four genuine prospectives,
source1419/guidance7 and both actual birth sessions/IPv4+IPv6 closure. Preserve:

- `issue162-natural-fairness-failure3-01.zip`:28,007,611B,
  SHA256d9aae1160b06dea766e7c9dd4bc5b96c861189e430ce96bef784084932d899bb;
- its exact108B `.sha256` sidecar,
  SHA25620000e66b54679b71acd2c2c7dda711aa24358a88295851790fcb5cb209bd96e;
- local1,751,420B index,
  SHA2568892b58d55672c1caf7f3a28967a49cfe2e97aba91e602c2bd7ef8ed971c17a0,
  to publish byte-for-byte as `issue162-natural-fairness-failure3-retention-index.json`.

Both literal old-source boundary private joins now pass and have independent
scientific readback. Each has5 qualified source associations,3 producer jobs and
5 retained captures; CCO/CCC/CCN carbon2/3/2 match reconstructed science, while
8193/16384-atom sources remain unavailable with14 null outcomes and unknown charge.
Actual waves8199/16384/3, original/current/downloaded bytes, wire/sealed metadata,
release4 afterPUT1/2/3 and final5content/5proof/3execution/1consumer/10052contentB
agree. The verifier's initial CSS parse failure before SQL remains preserved; the
API-prefix correction passes150 controls/statics and three actual code assessments
before new body-bound GO/additional copies. No original or audited retained SQL.

D-211 separately addresses measured qualification observer overhead. Actual traced
validation emits roughly seven instrumented assertions per row;865/1089/1522 rows
produce6055/7623/10654 assertion calls and4.321/8.458/25.634s recorded validation
spans. Translate only traceRecords to plain strict assertions, preserving the full
accepted/refused raw-JSON domain, caps, partial-tail handling and returned values.
Actual early performance/architecture proposal assessments PASS. Before final
approval, run differential boundary/counterfactual controls, existing61 replay
controls/statics, and three fresh trace-enabled trials per implementation in fixed
balanced order on the exact1,311,054B/1522-record prefix SHA256
086b08c40a8841b93e24819e12787f100b97870f59a4e9ea528b0ffafb3eb99d.
Read/hash/compare outside parser-only monotonic timing; retain every duration and
assertion-step count. No candidate speedup is yet measured. Optimization cannot
create the missing historical interval. A separate controlled first-turn method
contract remains under theory/performance/architecture design review before code.


Actual D-211 parser verification now passes124 focused cases (63 differential
parser controls plus61 replay controls), strict29-input typing and scoped lint.
Exact/over200000-record old/new parity passes in a separate Node process. The
initial all124-pass run also emitted an unhandled unit-runner RPC timeout after
119.8s of legacy assertion construction; it remains failed/preserved. Moving that
unchanged legacy capacity comparison outside the RPC runner preserves every
boundary, while the current parser retains full capacity tests in the unit suite.

All six prospectively ordered fresh-worker trace-enabled trials pass on identical
closed1522-record bytes and exact accepted output. Order OLD/NEW/NEW/OLD/OLD/NEW
yields parser-only milliseconds3837.228/7.437/5.319/3914.353/3735.241/5.596.
Every old trace has10658 parser assertion steps; every new trace has zero. This
isolated observer-mechanism comparison establishes no whole-application speedup,
strict-host, peak-memory or physical-device result. Controlled command/environment
overrides, runtime versions, lossless logs and source pins are retained; inherited
secret-bearing environment bodies are not dumped or claimed as captured.

### D-212 — Accepted controlled-contention qualification contract

Scientific theory, performance and architecture each return actual design PASS on
the exact11,883-byte contract below, SHA256
a04411b3986fb7ccffadfb172439fc0cb6688a415a11108c866da67d85e8d261.
The primary accepts this technical refinement within the existing authorized scope;
its wording is not individually reviewed by the owner. Implementation is pending.
The embedded body preserves its proposal-time metadata; this section records its
subsequent acceptance. D-208 and all failed attempts remain historical evidence.

Interpretations form part of acceptance:0af0414a is the review base; runtime records
bind the newly frozen campaign commit. Ungated timing forbids staging runtime
import/activation/mode/control artifacts; helper source may exist in its capsule.
References resolve only through fixed field-specific namespaces. The producer
reference describes the fixed worker trace's literal prefix and byte range; normal
later appends do not change that frozen prefix. Early failures retain honest null
phase references and every error rather than fabricating successful cardinalities.
The defensible claim is conditional productive scheduling with a known partial
wave; no free-running overlap probability, simultaneous CPU work or elapsed
performance follows. Both natural untraced timing cases retain their targets.

```json
{
  "acceptance": [
    "Realworkerintegrationprovesparkafteroriginalcleanup/outsideDB/child whileAPIacknowledgesgenuineedit; no diagnosticSQL",
    "Unknownfields/types/oversized/symlink/alias/collision/mutationrefuse",
    "Wrongproject/owner/G/source/coverage/fullybound/priorBbind/laterstage refuse",
    "Old-sourceACK/missingrelease/replacement/expiry/cancel/countermutation/untracedactivation refuse",
    "Validfirstpartialwave24unbound+concurrentgenuineACKrelease preservesexistingtwo-witness/source/science/endpoints",
    "Affectedtests/statics/all7finalgate; freshprospectivelyfrozen4-casecampaign andfullcustody/scientific/private/resource replay"
  ],
  "bootstrap": {
    "hook": "Existing tests/support/ligand_property_performance_qualification.py QualificationWorkerTrace.install(): optionalOUTERrun_once wrapperAFTERtracerinstallation. Calltracedmethodexactlyonce; inspectonlyliteralflushedcurrent-turnbyterange; parkONLYafterreturnnormally/recorder.contextNone/DBsessionandchildcleanupcomplete.",
    "no_sql_instrumentation": true,
    "production_worker_unchanged": true,
    "retain": [
      "worker.main",
      "recovery",
      "healthserver",
      "run_forever",
      "sameJobWorkerinstance",
      "_property_streak",
      "_active_property_streak"
    ],
    "source_inventory": "Conditionallybindnewstaginghelperinthesameproducer-sourceinventory; absentmodekeepslegacybehavior/sourcebranchunchanged."
  },
  "candidate": "0af0414aa0ff73bc5102251b8e9f3e9b6803164e",
  "closed_protocol": {
    "actor_fields": [
      "pid",
      "ppid",
      "session",
      "uid",
      "start_ticks",
      "boot_id",
      "command_sha256"
    ],
    "cardinalities": {
      "arm": 1,
      "atoms_each": 21,
      "cohort": 1000,
      "descriptors": 14,
      "entered": 1,
      "first_turn_bound": 8,
      "first_wave": 32,
      "prospective_unbound": 24,
      "release_at_most": 1,
      "terminal": 1,
      "trigger": 1
    },
    "common_fields": [
      "schema",
      "phase",
      "campaign_nonce",
      "candidate",
      "cohort_manifest_sha256",
      "actor",
      "body"
    ],
    "directory": "Dedicatedfixed store/qualification/staged-fairness directory, heldidentity; nopayloadpaths.",
    "file_ref_fields": [
      "filename",
      "bytes",
      "sha256"
    ],
    "filenames": [
      "cohort-manifest.json",
      "arm.json",
      "entered.json",
      "trigger.json",
      "release.json",
      "terminal.json",
      "abort.json"
    ],
    "generation": "Scopedproject+consumer; derivefromactualproducerandcompleteacceptedwirehistory, neverassumeG==sequence.",
    "immutable": "No replacement/rewrites. No lease/deadline pauses. CompleteACKs arenotheld.",
    "maximum_bytes": {
      "cohort-manifest.json": 2097152,
      "each_control_record": 1048576
    },
    "nested_types": "ActualexistingPropertySource/demand/aggregate/project/job DTOs andexactrawControlBody bytes/SHA/base64; stablefullprotocolvalidation,nounvalidatedopaqueauthority. Nullablephase-absentreferencesexplicitnull; unknownkeysrefuse. Actoractualkernelidentity, notPIDclaimsignalpermission. Ordinary/model-editACKstatusmustmatchexistingendpointsuccessfulcontract; activePUTexact200/fullbodycompletion/newsource andowner/sequence/effectivecoverage.",
    "publication": "Fsyncedtemp+no-replacehardlink+tempunlink+directoryfsync. Readersrequirecanonicalownedregularsingle-linkstableinode/size/hash; retryONLYexactknownpublicationtransient(tempaliasofsameinode), boundedbyoriginaldeadline. Unknownalias/collision/malformed/mutationrefuses. Manifestcontrolcapsenforcedbeforeparse.",
    "record_body_fields": {
      "abort": [
        "arm",
        "entered",
        "trigger",
        "reason",
        "preceding_records",
        "node_recorded_ms"
      ],
      "arm": [
        "cohort_project_id",
        "cohort_count",
        "manifest",
        "descriptor_ids",
        "selector",
        "policy",
        "active_project_id",
        "initial_active_source",
        "expected_edit",
        "node_started_ms",
        "node_deadline_ms"
      ],
      "entered": [
        "arm",
        "worker_source_pins",
        "producer_prefix",
        "turn_byte_range",
        "anchor_live_record",
        "anchor_bind_record",
        "turn_end_record",
        "completed_bindings",
        "owner_generation_coverage",
        "scheduler_before",
        "scheduler_after",
        "delegated_calls",
        "context_closed"
      ],
      "release": [
        "trigger",
        "ordinary_ack",
        "model_edit_request",
        "model_edit_response",
        "new_active_source",
        "active_put_request",
        "active_put_ack",
        "node_recorded_ms"
      ],
      "terminal": [
        "entered",
        "trigger",
        "release",
        "abort",
        "outcome",
        "scheduler_at_park",
        "scheduler_at_exit",
        "producer_bytes_at_park",
        "producer_bytes_at_exit",
        "failure"
      ],
      "trigger": [
        "arm",
        "entered",
        "first_pending_ack",
        "accepted_wave",
        "prospective_unbound_members",
        "anchor",
        "owner_generation_coverage",
        "positive_unsettled",
        "node_recorded_ms",
        "node_deadline_ms"
      ]
    },
    "record_schema": "entry-filter-first-bulk-turn-record-v1"
  },
  "deadlines": {
    "existing_ms": {
      "automatic_ready": 90000,
      "bulk_settlement": 180000,
      "ordinary_completion": 120000,
      "visible_poll": 15000
    },
    "node": "ONEexisting30s monotonicNodeobservationbudget beginningimmediatelybeforebulkopen; sameabsolutedeadlinepassedthroughstage+edit+witness capture, nofresh30safteredit.",
    "outer_coordinator": "Unchangedexistingper-case bounds; nofrozenclocks/leases.",
    "worker": "Independent30smonotonicwatchdogfromentry crashprotectiononly; nevercompareworkerclockwithNodeclock. Acceptance requiresoriginalNodebudget."
  },
  "decision_number_when_accepted": "D-212; D-211 alreadyrecordsindependentparsertranslation",
  "failures": {
    "abort": "Publishoneabortifpossible; settle/trackedit+resumer promises; retainoriginal+cleanup errors.",
    "continuity": "Anyreplacement/revocation/expiry/source-membership-coverage-change whileparked invalidatesstage; exactequal-sequencebodyrenewalallowedonlywithpreservedgeneration.",
    "worker": "Onabort/malformed/collision/watchdog refuseoutsideproductiontransactions, preservefailureterminal; knownownedterminationonlyviaexistingowner. No retry/laterwave/counterreset."
  },
  "files": {
    "documentation": [
      "AppendD212after3roleacceptance",
      "Append162plan/progressbeforeimplementation",
      "PreserveD208andallfailedstatuses"
    ],
    "python": [
      "NEW tests/support/entry_filter_staging.py",
      "tests/support/ligand_property_performance_qualification.py optionalbootstrap/sourceinventory",
      "tests/support/entry_filter_campaign.py mode/env/controlledactorcapture",
      "NEW meaningfulPythonprotocol/real-workerintegrationcontrols"
    ],
    "typescript": [
      "NEW tests/qualification/entry-filters/stagedFairness.ts",
      "tests/qualification/entry-filters/active-fairness.spec.ts controlledbranch/cleanup",
      "tests/qualification/entry-filters/activeFairness.ts sharedcapturedeadlineONLY afterparsercheckpoint",
      "tests/qualification/entry-filters/playwright.config.ts controlledworkeroption side-effectfreeinventory",
      "NEWmeaningfulTSprotocolcontrols"
    ]
  },
  "implementation_authorized_by_this_proposal": false,
  "method_selected": false,
  "modes": {
    "controlled_traced": {
      "cache_profile": false,
      "title": "qualifies actual active App priority and ordinary fairness across a controlled first bulk turn of distinct 1000-entry filter work",
      "worker_staging": "first-bulk-turn-v1",
      "worker_trace": true
    },
    "natural_timing": {
      "staging_module_artifacts_or_mode_forbidden": true,
      "targets_ms": {
        "automatic_ready": 5000,
        "feedback": 100
      },
      "title": "measures untraced actual active App edit during naturally advancing distinct 1000-entry filter work",
      "worker_staging": "ABSENT",
      "worker_trace": false
    }
  },
  "ownership": {
    "controlled_only_monitor": "While nativephaseprocesslive, independentlyreadfixedentered; validateactualworker/procPIDbirthUIDsessionbootcommand+exactcampaignnonce/storeenvironment+trace.header.worker_pid. Retainlaunch-side actorreceipt andappendactualbirthtoexistingcumulativechildren BEFOREcleanup. JSONPIDalonegrantsno signal.",
    "owner": "Existingcampaign.launch/children/pidfd-noncecleanup remainsSOLEprocessauthority.",
    "untraced": "Originalblockinglaunch branch unchanged; nostagingactororcontrolfiles.",
    "whole_case": "Bothphaseexecution/running/cumulativechildren andnewactorreceiptmustreconcile; fullUIDchangeddescendant/whole-runbirthclosurepolicyunchanged."
  },
  "recorded_utc": "2026-11-28T14:10:54.920890+00:00",
  "scope": "Qualification-only controlled traced ordering; no productionendpoint/scheduler/science/schema/productstate change. Fixed1000distinct21atom/14finite cohort,32entries16384atoms250ms policy andexistingpriority/source/private/resource/retirement requirements.",
  "sequence": [
    "PrepareexistingrealactiveAppandcohort; mountprobe withoutdemand.",
    "Publishimmutablemanifest+arm BEFOREsample(open); Node30sabsoluteobservationdeadline startsimmediatelybeforeopen.",
    "NormallydeliverallHTTPACKs. OuterwrapperconsidersFIRSTproductivecohortturnonly, requirekindJob/eightactualinactivecohortbindings/oneownerGcoverage/successfulturn_end/nopriorcohortproductive; failurecannotfallback.",
    "Enterparkoutsideproductionfunction; persistAfirstlive+actualbind/end/prefixrange/scheduler snapshots andstopcallingrun_once.",
    "ParentjoinsenteredwithFIRSTcompletependingACK; validatesaccepted32wave,currentownerG/membership/effectivecoverage,24memberswithoutANYearliersuccessfulbind inwholefreshprefix, positiveunsettled. PersisttriggerBEFOREordinary/edit.",
    "Submitordinaryonce; setconcurrentresumerbeforetrustedCtoNeditonce. Resumerawaitsactualmodel-editresponse/newcanonicalsource thenFULLsuccessfulPUTACK forexactnewsource/activeowner, neveroldrenewal.",
    "Publishsingleimmutable releaseafterordinaryACK+matchingactiveACK; awaitedithelperconcurrently soREADYwaitdoesnotdeadlock.",
    "Resumeoriginalscheduler/counters/turns. Unchangednaturalproofmustestablishactiveobservation/admission/publication/ordinaryclaim/sameG A-Binterval/authorizedlaterbind.",
    "Completeall1000numeric14reports/original-canonical-source/private/resource/retirement checks, preserveallerrors andstage terminal/supplement."
  ],
  "status": "PROPOSED_CONCRETE_CONTRACT_PENDING_THREE_ROLE_ACCEPTANCE",
  "supplement": {
    "claims": "Conditionalcontrolledproductiveorder only; no free-runningoverlaptiming/simultaneousCPUwork inference.",
    "fields": [
      "schema",
      "mode",
      "candidate",
      "campaign_nonce",
      "manifest",
      "arm",
      "entered",
      "trigger",
      "release",
      "terminal",
      "abort",
      "stage_actor_receipt",
      "proof_anchor",
      "proof_unbound_member"
    ],
    "private_consumer": "Updatecontrolledtracedtitle/mode/supplementvalidation together; rejectstaginginungatedtiming; preserveheld/naturalhistoricalreplay.",
    "schema": "entry-filter-first-bulk-turn-staging-v1",
    "separate_from_natural_fence": true,
    "source_pinned_validator": "Validatecompleteclosedrecords/physicalidentities/controlcausality/firstturn/full32unbound24/schedulercontinuity/changedsourceACK/deadline/actor beforeexistingreplay. BactualproofwitnessmustbeinprospectiveunboundsetandGanchormatch. Markers/countsneversubstituteproducerproof.",
    "trace_format": "Unchanged; nouneventinsertions."
  },
  "version": 1
}
```


### D-212 implementation clarifications and verification corrections

The parked bulk wave retains the exact first accepted consumer, generation,
member set and descriptor coverage until release. The independent active App
keeps its normal lifecycle: it can release completed READY ownership before bulk
opening, retire old-source ownership and reacquire the edited source. Accept only
actual successful sequence/ACK-joined active requests; this is not permission to
replace or revoke the parked bulk wave. The initial disposable worker fixture
incorrectly kept completed active ownership alive and therefore did not produce
the cohort job. Its failed result and cleanup failure remain retained. Correct
the fixture to obtain actual READY and its genuine release using the same
worker/tracer/counters, with an explicit pre-park driving-loop stop condition.

Independent scientific implementation review of private preparation2 reports
CHANGES_REQUIRED (two P2 findings). A staged ordinary acknowledgement must name
the exact ordinary job used by unchanged replay and private analysis, including
its canonical creation identity. The selected changed-source active ACK must
also join the replay App consumer, sequence, source and effective descriptor
coverage. Join the prospective inspection/unsettled count, ordinary submission
and trusted edit invocation to their actual captured control observations. Do
not combine separately valid jobs, owners or triggers into one experimental
claim. Keep browser and Node clock domains separate.

The shared complete provenance/fence validator must run for live acceptance and
before private producer replay or analysis SQL. It binds the exact natural
trigger and literal release control-history prefix, and requires the original
arm start <= release <= retained witness-fence capture < original arm deadline.
A capture exactly at the deadline is refused. A fresh bounded analysis I/O budget
never creates a new experimental allowance. Complete synthetic positive controls
and conflicting job, owner, sequence, trigger-clock and deadline counterfactuals
must exercise the complete shared validator and bridge; isolated leaf predicates
or malformed transport refusal are insufficient. Synthetic fixtures establish
validation behavior and never stand in for native or scientific qualification.

A focused twenty-trial browser transport experiment also rejects a false causal
assumption in the observer. In every trial, browser code awaited the synthetic model
reply JSON before issuing the next PUT with its returned source, yet the passive Node
response.body() retrieval completed after the PUT request was observed. The
recorded differences are 0.352–1.258 ms with no inserted observer delay. This is a
synthetic observer-order mechanism, with no application speed, scientific or
native-fairness claim. Require exact model-returned source and genuine request
causality, each request's own completed body, and both full acknowledgements
before release. Do not require a later request to wait for the independent
observer's earlier-body retrieval. All original experimental bounds remain.

Retained correction review: SCI assessment SHA256
`6d15a6d11ad13cdcd927e89c34808b7aefbb696bbde3718560c07e88eb02226d`.
Observer-order mechanism receipt SHA256
`f7d370e647cc1286a9c148d3f5f41b6766287e7be7bb5ca391b61e8edb69f9f2`;
runner/result/trace are retained together. Private preparation2 keeps its179-control
passing evidence and CHANGES_REQUIRED review. Corrective preparation3 and the
complete shared fixture are separate work in progress; no new native or private
program analysis pass follows from these implementation decisions.


### Corrected controlled component verification

The corrected qualification implementation passes197 Python protocol/campaign
controls and196 TypeScript controls (72 staging,61 unchanged natural/held replay,
63 parser), Python strict typing/lint across five affected files, strict
qualification typing across32 explicit inputs and typed lint across six files.
The complete shared synthetic positive and coherent counterfactual tests enforce
exact job, active owner/sequence/source/effective coverage, trigger and original
fence-deadline joins. Their standalone unchanged producer replays also pass where
required, isolating the missing-link mutations. Synthetic evidence is not native
or scientific qualification.

The final disposable worker/API integration passes using the same actual worker
through initial READY and genuine release, first eight bulk bindings, closed
sessions/descriptor-child work and outer parked state. Genuine edit and new-source
full active ACK complete while producer bytes and scheduler counters remain
unchanged. Test-only thread-local dispatch keeps API instrumentation separate from
worker instrumentation while invoking original services. It does not qualify
native process custody, worker-main startup/recovery or the1000-entry endpoint.
A separate stop Event covers pre-park cleanup; primary and cleanup errors are
preserved. The first failed fixture result remains retained.

Final private preparation3 passes all192 no-SQL controls, strict typing/lint and
both bridge/factory syntax checks on the same source. This includes two complete
positive and eleven coherent counterfactual bridge chains; each counterfactual
also passes unchanged standalone producer replay. The original179 consumer
controls remain. No program database, additional analysis copy, native campaign
or private execution GO is implied. The earlier preparation2/SCI findings and
first preparation3 checked snapshot remain historical, never rewritten.

Final narrow guards read only the fixed bounded no-follow parked prefix. Arm and
manifest share one100ms worker-monotonic publication retry window; missing arm
returns immediately. Exact known publisher-temporary disappearance is retryable
only after rechecking the unchanged owned fixed inode and completed single link,
within the original window. All other alias/disappearance/collision states refuse.
Physical caller-level controls unlink the real temporary during stat. The original
Node30s observation budget and independent worker park watchdog are unchanged.

These are passing component checks on1426 selected sources and seven guidance
bodies. Documentation records results after checks, with tested guidance identity
retained separately. Actual corrected same-candidate specialist assessments,
fresh two controlled traced plus two ungated timing cases, full custody/private
joins, composition/default qualification and feature/release gates remain open.

Runtime implementation handoff SHA256
`fd5aa39097b8ad446201884b408802560d62f2d7bc451af214c064a8b89f63dc`.
Private preparation3 handoff SHA256
`f0b6776ea1596d7743205135a779c588d977ab3475ca93a45a319dfcc074bdeb`.
Both final runs bind source inventory SHA256
`5689c0c98097b1347210988a4126381a945901100aebc8c1a4afa1df3c79f62f`
and tested guidance SHA256
`9a03bb61d6d5b2c538e36662ea9f8982fcd15cf7f4c02038fa23944e7ed00004`.
These result notes are added after check completion; unchanged source checks and
separately reviewed current guidance must remain distinguished.


### First controlled native attempt: cold-start monitor refusal

Checkpoint ee3311ef passes the actual scientific implementation, architecture and
performance component assessments. Its fresh four-case attempt returns SDK85382
terminal2:0PASS/1failed launch/3UNRUN. Exact discovery identifies the first test,
but controlled native launch calls the actor monitor before asynchronous startup
has created the cold store. The canonical path check incorrectly requires that
store to exist. No test body or molecular result runs; there is no store or raw
database file. All four genuine prospective captures are retained, and all1,426
source/seven guidance bodies remain exact.

Complete failed-attempt custody independently passes across five original and
three retention roots:61 original files/13,177,231B;71 files/25,464,623B across all
eight roots, with one empty directory. Both actual phase births and60 prior
sessions are reconciled. Fresh process/port closure has no live owner or unknown
denial, exact four established exceptions and six IPv4/IPv6 refused connections.
The failure remains failed; zero raw pairs/inodes is verified declared absence.
Custody assessment SHA256:
`5c455255f76dbd14142f685d180db360ad3b4227586597a33b6be5ba232bb0ab`.

Retain/publish the complete literal forensic packet at release, without changing
the failed source or thinning its payloads:

- `issue162-controlled-fairness-failure1-01.zip`,12,241,896B,
  SHA256 `221c7abeb918642db3be9e005f5ec56d462825bd269e09d926d795fe282242c0`.
- Its literal111B `.zip.sha256`, SHA256
  `548802917422cf32b75c144143b02c6adf476ef1bad0053d672f9392afc7fa32`.
- Literal31,637B index, future release alias
  `issue162-controlled-fairness-failure1-retention-index.json`, SHA256
  `70b838220c862e173f99674f2f920c9834d23ef9bc5ced9cb630f64a606951f0`.

The bounded correction permits a canonical not-yet-created store path. The
read-only monitor waits for missing expected startup state without creating or
warming storage; invalid paths, symlinks, non-directories, malformed protocol,
foreign actors and ownership mismatches still refuse. A real controlled-launch
regression must observe absence, let its actual child create empty storage, then
observe it again through the real monitor. This is a process-startup control,
not a substitute molecular worker, native case or scientific result. The proposed
one-line fix and17 controls remain to be applied/verified after custody clearance.
No scientific method, scheduler, staging proof, experimental budget or endpoint
requirement changes. A new never-used four-case attempt is still required.


### Startup absence correction verification

The one-argument canonical-path correction is applied without any other campaign
implementation change. All172 focused tests pass:17 new startup-monitor controls
and155 existing campaign/lifecycle controls. Strict typing and lint pass on the
two affected files, with1,427 selected sources/seven guidance bodies unchanged
through each invocation. The actual owned bootstrap child completes two real
monitor handshakes, creates only its own empty store, exits normally and requires
no termination action. Four known-absence cases prove no writes or actor probe;
twelve invalid path/type/protocol cases still refuse. This is process bootstrap
verification, with no services, SQL, molecular computation or native-case pass.

The stable application/check handoff SHA256 is
`37309fd82e8591d57029e8cf321a867ed9f2618cbd1a895b0edda64ddae4bafc`.
Existing controlled/private code and scientific predicates are unchanged. The
failed native6 source and eight closed custody roots remain immutable. These
post-check result notes do not replace affected specialist review, passing local
checkpoint or the required new four-case native campaign.

### Second controlled native attempt: conditional helper loading

The startup correction receives actual scientific implementation, architecture
and performance component PASS and is committed locally as8d7e1175. The next
fresh four-case campaign returns actual SDK35602 terminal2, never repolled:
0PASS/1FAIL/3UNRUN. Startup succeeds, but the first test fails before scenario
setup at active-fairness.spec.ts46 with `Cannot use import statement outside a
module`. Native exit1/errornull is distinct from the preceding launch refusal.
No cohort, edit, scientific result or fairness acceptance is established.

Complete independent custody passes across all eight closed roots:77 original
files/14,064,192B and90 total files/26,542,248B, with four empty directories.
Three DB/WAL/SHM original/copy pairs retain six distinct single-link inodes;
no SQL is used. Both actual phase births and62 prior births reconcile, all four
genuine prospective captures remain retained, and fresh closure has no live
owner or unknown denial, exact four pinned desktop exceptions and six refused
IPv4/IPv6 connections. Current1,427 source and seven guidance bodies remain exact.
The actual read-only reviewer returns its report in chat; the primary transcribes
it outside the closed roots and identifies that transcription explicitly.

The initial reviewer report counts84 recursive evidence entries. Its explicit
supplement corrects that premature inner-manifest claim after independently
checking ten additional entries in two historical source fixtures and running
the pinned read-only recursive verifier:16 ZIPs,94 evidence entries and20 project
files. The initial report stays unchanged; the supplement completes custody PASS.
Initial report SHA256 `35247f41467503069ae6d599571f53c47985bbc273764591430dc96f53612828`;
supplement SHA256 `b83dead510bd3a2a9561b39acac8cc593297c37c4a8d4c7fdc372c7ddd85160c`.

Preserve and publish these literal forensic assets at release:

- `issue162-controlled-fairness-failure2-01.zip`,12,395,310B,
  SHA256 `e142b73bd12d39b1c9b8725ae486b03bb79edcfe214a7a9d82bcc6c6e364d017`.
- Its111B literal `.zip.sha256`, SHA256
  `39c12e6ea3e98f13b2c188e227e9f3581054e280c2e48906fa5d925898889180`.
- Literal43,271B retention index, future release alias
  `issue162-controlled-fairness-failure2-retention-index.json`, SHA256
  `f464c046d691297fcdde0b3a49cd8db3161744ada46b657b32f684a9fd0a11fb`.

The bounded correction uses standard Node createRequire only inside the existing
controlled traced branch, preserving the typed module interface and untraced
non-evaluation. A production-expression-bound isolated actual Playwright runner
must reproduce the old loader's controlled SyntaxError with untraced PASS, then
pass both paths after correction. The probe constructs no stage or store and
uses no browser/API/application worker/services. This is mechanism evidence;
focused TypeScript controls/typing/lint and a new never-used full four-case
fairness attempt remain required. All scientific, process, staging, private,
resource, timeout and release acceptance requirements remain unchanged.

### Conditional loader component verification

The accepted two-file correction is applied. The isolated actual Playwright1.55
old-loader probe returns actual SDK7708 terminal1 with exactly one expected
controlled SyntaxError and untraced PASS. The corrected production loader branch
is copied byte-for-byte into a separate fresh probe with the real source filename;
actual SDK39900 terminal0 reports both projects PASS without retry/skip/flake.
Staging is absent from the untraced worker cache and evaluated in the controlled
worker. No stage constructor, browser fixture, services or store is used.

The same corrected1,427 source bodies and seven guidance bodies pass196
TypeScript controls (72 staging,61 natural/held replay,63 parser), strict typing
across32 explicit inputs and typed lint across six files. Actual terminal handles
20559/49143/2244 return0 and are never repolled. The primary verifies all91 pinned
artifacts, check receipt/provider exit joins, fixed per-invocation source/guidance
maps and the exact two-source delta. No Python, scientific, private-consumer or
production implementation changes; their earlier evidence remains historical and
requires explicit unaffected-scope assessment for final reuse.

Stable applied handoff SHA256
`3263257d8a23b0a63776c42f98c3e9885ea150c85459c939574f8a57ff8d8441`;
tested source inventory SHA256
`12a7c2b724fae04670d9acf967c2fefc90c83e2cd8dcf3a2ee421107bff9c069`;
tested guidance SHA256
`bbf32cc2dbe46ffc2db805af4c9af7030be40154b0d179918d9f4765a0158d39`.
These result notes are added after checks; current guidance is recorded separately.
This is a passing local component, not full application test-body execution or
fairness/private/default/full-feature/all-seven/release qualification. Complete
candidate review, a passing checkpoint and new never-used four-case native
attempt remain next.

### Accepted native/scientific component composition and0.40.0 preparation

The corrected loader checkpoint is committed locally as `f5092feb`. Native8
actual SDK68788 exits0 with four once-only passes: controlled traced order and
ungated timing on both runners. Whole independent custody passes for the three
closed original roots,12251 files/2101 directories,329800533B, twelve raw pairs
and twenty-four distinct single-link original/retained identities. All1427 source
and seven guidance bodies remain exact. The primary custody receipt SHA256 is
`826dc97f339ecaf42f5c9e6cc8b20beed98db4e3a5f5f5bdaee5aa7a91103522`;
actual independent custody assessment is
`e6e58741bab61cd29db430863ba1870c6f42617cc749ff900cf2118a6e51cf63`.
Earlier failed attempts and all required forensic assets stay unchanged.

The first private invocation refuses before copy/SQL because its capture-provider
reference names the aggregate envelope rather than the genuine launch record.
The exact corrected binding has independent architecture PASS. The second private
invocation preserves a successful closed source-pinned replay, then refuses an
old-source READ409 before SQL. Both failed invocations and their outputs stay
immutable. No successful status or invented server response replaces either.

The D-213 correction is limited to a new private verifier preparation. It classifies
only one exact fixed-fixture rejected old-source App READ, requiring old/initial
identity, a successful same-entry edit, unambiguous observer count/ordinal/order
and complete current-source READ/ACK/READY. Browser and passive clocks remain
separate. The literal diagnostic contributes zero numbers or failure/recovery
authority; body, server code and cancellation cause stay unknown. All later
scientific/source/sealed/ordinary/resource/deadline checks remain mandatory.
All294 no-SQL controls (192 inherited plus102 added), affected Ruff/strict typing
and both bridge syntax checks pass. Actual architecture, scientific implementation
and performance assessments pass on the same six final bodies. Main SHA256
`21fc57de930349601018ddfdda1162b312f10d183d82e891f012790b2764b8af`;
test SHA256 `7210c8de3d595f45415870fee2a96b0f4a2879711da91579d6e81047f0e28578`.

New five-body check envelopes and four exact root authorizations bind fresh
analysis3 outputs only. Actual SDK56999 exits0: all four corrected private
consumers pass. The batch receipt SHA256 is
`1d9cf87408f5a6135908b782d134f535bbea2d621f5ff0f6199ce017cf04b539`.
Independent scientific semantic assessment SHA256
`9b9f87accfc2c6b4e53abaabdb54fb51ecd06dccd3a768637e10da9f2f9b8cd3`
checks4004 current source bindings,56056 finite descriptor values,12108 artifact
metadata joins,128 retained executions and1024 captures, plus both actual traced
replays and original fences. Each case has1000 distinct bulk inputs and one
current active source; the ordinary job retains its pre-edit input. Every result
preserves `whole_qualification_pass=false`. Only new additional copies were SQL
inputs; original/audited/previous failed stores remain unopened by SQL and all
inputs/source/guidance remain unchanged. Closed copies must not be reopened.

The accepted44-case composition maps exact file/title/runner identities across
nine actual groups: acquisition16, lifecycle10, foreign4, source-byte4, proof2,
App baseline4 and fairness4. Five acquisition and two resource cases are explicitly
selected closed passing prefixes; their whole failed/unrun outcomes stay failed/
unrun. The immutable draft's then-pending private statements remain historical.
The final record supplements them with the actual four results and subsequent
scientific acceptance, preserving the exact immutable backup for its mutable
input-ledger reference and explicit unknown attribution in four historical
scientific reports. No historical reviewer name or successful combined44 launch
is invented. Actual current first40 scientific reassessment supplies attributable
bounded acceptance; all nine capsule and98 source-diff checks support scoped reuse.

Current accepted composition SHA256:
`350c6f122b090a226e43a864166424cb13adacdf036b5afb7c732c10d94bdb5e`.
First40 scientific reuse assessment:
`9b820e4be638e60df0efe710fd5f77ffe0d2427bdf2b58b20818ec936c77eaa6`.
Performance composition/default assessment:
`b2a44f60aaa4abc0dafb07dcb00171e0fd45e9d59bc3ec69ee419e551d82f890`.
The separately transcribed architecture composition and current UI assessments
are retained alongside their actual chat-origin metadata. The UI role inspects
the complete144-file intended-change scope, actual components, all eight retained
PNGs and the24-case theme/runner/boundary/zoom evidence; no blocking finding remains.
These assessments do not substitute for final all-seven same-candidate review.

The selected32-entry/16384-atom/250ms default follows D-214. In the reused cohorts,
sources have at most44 atoms; any32-source wave is at most1408, and recognized
actual requests peak at736 atoms. The8192 cap was therefore inactive. Separate
8193/16384 boundary cases establish ordered8199/16384/3 waves and truthful large-
source unavailability. Current ungated feedback98.4/71.4ms and automatic network
READY3891.9/2960.9ms fit their diagnostic100/5000ms targets. Earlier cold/warm/bulk
misses, full1000-row DOM, slow remaining interactions and unknown peak/history
limits remain explicit. Portable success is not strict-host or universal latency.

Prepare0.40.0 as a minor release for the added filter workflow and name-OR behavior.
Update all five authoritative sources consistently; dependencies, chemistry and
schema0017 remain unchanged. Original canonical/history/archive compatibility must
pass actual v0.39.0 reader/producer qualification. Use exclusively owned real
environment directories, preserving frozen alias targets. Commit the configured
43-command recipe before executing it. Complete full candidate qualification,
all-seven same-final-candidate review, protected PR/merge, exact merged gate,
annotated tag/release/assets/reply/closure/cleanup before declaring #162 delivered.
Then integrate #163; parent #11 remains open through its complete endpoint.

### First complete release-gate attempt: two integration refusals

Release preparation is committed locally as `b33b928f`. Fresh actual-source frozen
installs create exclusively owned real dependency directories:49 Python packages,
Node22.19.0 and Playwright1.55.0, no shared regular-file hardlinks and no JavaScript
symlinks outside the owned checkout. Only this worktree's old alias entries were
unlinked; their frozen targets remain unchanged. The archive-version/schema/
dependency guard and diff check pass. The43-command candidate1 recipe is committed
before execution, SHA256
`35730492e23ec0319be7d27629d1916b79d9d05b58968fc6bfb365fe4a3de220`.

Actual SDK65632 exits1 and is never repolled. Eight steps pass:both frozen installs,
migration/downgrade/remigration, Ruff, mypy280 and reader-tool typing10. Python
records4701 cases:4598 pass and103 fail, with475 warnings. The step lasts996.978s;
the test report records990.80s. All49 historical archive cases stop at a stale
APPLICATION_VERSION0.39.0 assertion against the0.40.0 candidate. The other54 cases
stop at the stale qualification-observer pin before44 offline fixtures and their
provenance/release-tool controls reach their intended boundaries. No browser or
later release-gate step ran. Source1323, predecessor1222 and nine DATA bodies remain
unchanged at failure; this is an incomplete failed whole gate.

The observer is the sole changed body among the generation manifest's ten declared
repository inputs. D-215 admits only its exact reviewed current identity, recording
both historical transitions without rewriting the original generation manifest or
any original SDF. Scientific fixture functions and all other source/library pins
remain unchanged. Actual theory design PASS is separate from the still-required
corrected implementation review, negative controls and actual44 requalification.
The archive correction retains all49 old cases and adds the actual0.39.0 predecessor.
Neither correction changes application behavior, storage schema or chemistry.

The failed gate's literal recipe, manifest, nine lossless logs, actual tool returns
and dedicated owned run files are preserved as24 payload files plus their
retention index,25 archive members total, before correction.
Its Python gzip decompresses to SHA256
`c825b33a948fcb69900d11c7cfd55355c3ff2bf55f8e9d98dbbb8617d4c2091b`;
the compressed body is
`eee1db84f992238341968bd553228bc62c66b2909ccaa271ab0f517bd67f5ab8`.
Both recorded Python/launcher PIDs are absent and all six IPv4/IPv6 gate-port probes
refuse. Retention receipt SHA256
`d8158fe4c7df7b116956e248464e19bcf5abe59ef009e33495aa89e55d111d81`;
363308B archive SHA256
`609ced7e128a312aae41797427d93b8e189e4ca368e6e742bd2576d92e5405f7`.
Keep this failure and archive distinct from a future fresh candidate2 run.

Full-feature first-pass scientific theory, scientific implementation, UX and
reference assessments pass within their stated scopes. Architecture and performance
return CHANGES_REQUIRED for these two gate-integration defects, with otherwise
favorable runtime assessments. None is final all-seven readiness. Reassess the
correction and the final candidate after a fresh complete source-bound gate.

### Release-check corrections independently assessed

Both candidate1 causes have focused passing corrections. Archive expectations
advance to0.40.0, retain all49 historical cases and add the actual0.39.0 predecessor;
the actual54-case integration suite passes. The offline qualifier admits only
current observer `3dee9a5e…`, preserving generation and previous observer identities
as historical transitions. No original fixture, manifest, scientific algorithm,
library identity, pre-work/post-run guard, production boundary or tolerance changes.
Actual Ruff2, strict mypy2,225 focused provenance/release controls and fresh all44
scientific/history cases, including the O–O fixture, pass on stable source bodies.

A different scientific implementation reviewer, scientific theory, architecture
and performance each inspect the complete intervening correction and actual
evidence and return PASS for that scope. Both original release-integration findings
are resolved. These are specialist agent assessments; final all-seven assessments
must still cover the same final candidate after the complete gate. Primary
readback checks4036 artifact bodies,1444 current source bodies, seven guidance
bodies, exact code-capsule members and all44 source/original/graph/Undo identities.
No closed program store was reopened. The real offline history fixtures were
created afresh by the actual qualification; protocol-only unit controls stay
separate from scientific execution.

The compact correction capsule and checkpoint retain actual handoff/results,
source boundaries, logs and attributed assessments. The separately retained
4038-member full author archive includes all4036 manifest members plus its
manifest and handoff;234946301B, SHA256
`4e414dfa7fad92ca9494fb2035c15c3e9ae4e025bc3419ca7f3a8f107b98ca74`.
Publish that additional evidence with the release; the compact capsule does not
claim to contain its full disposable artifact/history bodies. Candidate1 remains
failed103/4598 and its24-payload-plus-index failure capsule and nine logs remain
immutable.

Fresh candidate2 uses all43 canonical responsibilities, actual0.39.0 source and
a new owned run root. Recipe SHA256
`6cf9e21701b106e14a9eaa2463baf662c26a08154c10219a195b64c60544a1b2`;
commit it before running. No candidate2 or merged-gate pass is yet claimed.

### Candidate2 failure and strict ordinary-smoke correction

Actual SDK36508 is terminal exit1 and must never be repolled. Its first15 steps
pass, including4,737 Python cases with475 migration warnings,3,129 frontend tests
across178 files, lint/type checks, supervisor14, build and760-test inventory.
Current1323-source, actual preceding-reader source and nine DATA boundaries remain
unchanged. Browser stops after38 passes, one observed exclusion and one failed
ordinary acquisition smoke;720 cases and the later27 release steps are unrun.
The sole global reporter error is the configured max-failures control message.
This complete attempt remains failed, distinct from every accepted component.

The failure is the old complete-row equality in
`tests/e2e/entry-filter-acquisition.spec.ts`. Existing D-200 already requires Stop
to retain qualified cells and change only the missing-work fallback reason to
`Update stopped`. Production projection uses a ready cell before consulting that
fallback. Independent source diagnosis and UX semantic review confirm this contract;
no production, scientific, source-authority, resource or timing change is needed.

Reuse the existing strict `assertStoppedCurrentRows` oracle unchanged. Capture
immediate pre-Stop rows after Undo, keep their full equality against initial rows,
require every stopped row/cell field unchanged except the exact fallback transition,
and require full Retry restoration. Retain all three actual readouts in protocol
outputs. Existing negative controls reject wrong values/states, identities/order,
missing/extra rows/cells, wrong reasons, invalid preconditions and signed-zero
changes. A bounded scan of all four ordinary filter suites finds no remaining
analogous D-200 Stop or raw-response/canonical-GET timestamp mismatch; this is not
a guarantee of a future full pass.

Actual focused SDK46274 exits0:178 controls (66 oracle,91 matrix,21 harness) and
six once-only native file cases across both runners pass with zero skips, flakes
or retries. The1323-source and seven-guidance boundaries remain exact through both
checks. Both actual protocol files preserve complete qualified rows through Stop
and exact restoration after Retry. Independent architecture and UX correction
assessments pass within that scope. Final all-seven same-candidate assessment is
still required after successful complete qualification and result documentation.

Preserve the failed gate before correction:425 total members,424 payloads,
108664084B, SHA256
`edbbc60ba17f7e0f3fedd95338f910c6ae2ff0ade9335831b201e0fa5b96df67`.
It includes all16 lossless logs, complete browser JSON/trace/outputs, dedicated fresh
owned run data and a1323-source capsule (1324 members with its manifest),94352587B,
SHA256 `420c9f7d18397b9fc10c3058ae2f369dff6a93fb08109cecc6ecfc9427e8289a`.
All recorded gate/service PIDs are absent and all six IPv4/IPv6 port probes refuse
before correction. After focused validation, primary readback rechecks all424
retained payloads unchanged. Publish this full failure archive as release evidence;
its size exceeds the repository file limit, so keep its exact local body outside
Git and persist its receipt with the correction checkpoint.

Fresh candidate3 uses every canonical43 responsibility and actual0.39.0 predecessor,
with only labels/owned paths different from candidate2. Recipe SHA256
`cf40f767936dde88216a0327b168d5dd229e3b5d53c00e64b2904b02b9a000df`;
commit before execution. A full candidate3 or merged-gate pass is not yet established.

### Explicit diagnostic-asset integrity boundary

The full4038-member author evidence intentionally retains the truncated-gzip input
from the preceding-release rejection control. The generic strict recursive verifier
correctly rejects that body; keep its failure record and leave the generic verifier
unchanged. Exact localization finds4037 other member bodies passing strict format
checks. The sole malformed input is byte-for-byte the qualified0.37.0 baseline with
its final eight bytes removed, as required by the existing parameterized test.

Publish the unchanged234946301B archive, SHA256
`4e414dfa7fad92ca9494fb2035c15c3e9ae4e025bc3419ca7f3a8f107b98ca74`, separately as
`neistra-v0.40.0-observer-qualification-diagnostics.zip`, with its checksum sidecar.
Keep it outside the primary recursively qualified bundle. Include its descriptor,
scoped receipt, validator source, original strict failure, localization and exact
negative-input source binding in that bundle. This does not remove or repair any
retained input or create a general decoder-error exception.

The pinned external diagnostic validator, SHA256
`46a3fc72612c56304be181ce754524490f28aed8d7ac54a5472e3cb1be5d3427`, checks exact
archive identity,4038 unique safe regular unencrypted members, outer CRC, all4036
manifest payload hashes, manifest/handoff identities and4037 strict recursive format
results. Its sole expected EOF requires the full exact member path, size/hash,
qualified original, source-test identity and exact original[:-8] operation. Actual
validation passes with that explicitly scoped outcome; all_nested_formats_valid
and full_feature_or_release_qualification remain false. Six real CLI controls
refuse wrong archive/helper/original/test inputs, optimized execution and replacement
of an existing receipt. Independent architecture design and code/evidence reviews
pass. The qualified generic release helper remains unchanged.

Before issue closeout, require a full anonymous download to EOF, exact bytes/SHA,
sidecar verification and rerunning this same pinned diagnostic validator on the
published body. Preserve its public URL/asset identity and scoped result separately.
Local preparation is not publication proof. The diagnostic outcome is complete
byte/outer-CRC/manifest integrity with one intentional malformed rejection fixture;
it is never described as every nested format being valid.

### 2026-11-28 — candidate3 shared-backend progress failure

Candidate `b983f923` passes the first15 complete-gate steps, including4737 Python
and3129 frontend tests across178 files, then fails native case57 before the
short-pane clipping checks. Actual browser results are55 passes, one observed
skip, one failure and703 unrun cases; the remaining27 release steps did not run.
The ordinary Stop correction passes in this run. The native failure remains a
failure, including its maximum-failures stop and complete raw diagnostics.

Independent source and timeline investigations identify accepted bulk demand in
a new project waiting through273 nonproductive materialization turns for the
preceding project's live, already-covered active owner. The source-proof checks
succeed, but the productive-only active/bulk counter stays at3. The prior isolated
short-pane case had a fresh backend and did not cover this interaction. No evidence
supports changing its timeout, warming its data or changing preferences.

D-216 records the consulted correction: count nonempty materialization opportunities
without fabricating productive work or suppressing active physical verification.
The root owns the worker change; scientific implementation owns fresh deterministic
two-project regressions. RED/GREEN, physical-fault/ordinary/resource controls,
affected specialist review and renewed scheduler-bound native evidence are pending.
No source edit or rerun preceded the complete failed-attempt retention.

The immutable external `candidate3-failed-gate.zip` is110391280 bytes, SHA256
`b3205f6acdc11bcf965cb8c624a47cb7a460e4d49ab1b7f32873f6e0f22fb077`,
with446 payloads plus its retention index. Its source capsule preserves all1323
current bodies; predecessor1222 and DATA9 remain unchanged. All16 lossless logs,
raw browser/native trace and356 fresh run files are preserved. Known owned
processes are absent and all six loopback endpoints refuse connections. No SQL
or original/audited/private-analysis store access occurred. This packet requires
separate release publication; it exceeds the Git single-file size limit.

A new complete candidate gate and exact-merged gate remain mandatory after the
correction. Earlier numerical/source-proof results can retain their unchanged
scientific scope; earlier worker identities do not qualify corrected scheduling.
Final all-seven same-candidate review, normal merge and verified release/closeout
remain open. The parent Goal stays active and #163 remains unimplemented.

### 2026-11-28 — verified cross-project correction checkpoint

The unchanged old worker records6 failed/5 passed in the new regression. The
corrected worker `885e3aee…` counts non-None materialization opportunities while
preserving productive-only ordinary accounting and the unchanged source-proof
service. All11 new checks and199 related lifecycle, warm-authority, preload,
staging and cache-observer controls pass. Full Ruff and280-file API/core/plugin
mypy pass. Actual logs and complete before/after source catalogues remain exact.

The whole20-case filter workflow file then passes once on one shared fresh
backend across both themes/runners, with zero skips, failures, flakes or retries.
This includes the real edit/Undo/Redo predecessor and short-pane successor. Its
206.446s browser duration is diagnostic, not a before/after speedup. Full process/
FD/store-root closure and six refused loopback endpoints are verified after exit.
The optional focused file does not replace the full preceding-suite history.

Independent architecture, scientific implementation and performance reviewers
inspect the exact correction, new tests and literal RED/GREEN/broader evidence,
returning scoped PASS. Their actual reports and source snapshots are retained in
[c4 correction evidence](../assets/entry-filters/c4-scheduler-correction-evidence.zip)
(11615084 bytes,87 members, SHA256
`16cedd5bfe8a609213fdd2cd97ed6b753664c8770a9726f0cad115ea409534ac`).
The unchanged strict recursive verifier passes the capsule and the complete
failed-candidate3 forensic ZIP. [The checkpoint](../assets/entry-filters/c4-scheduler-correction-checkpoint.json)
keeps those integrity checks separate from application qualification.

Fresh canonical candidate4 recipe SHA256
`ff697ee0b0699c3d66003575a9f335abc7da15961e55c6424b78dfe4d287cfe8`
preserves all43 responsibilities and actual v0.39.0 source/reader/DATA bindings.
Four current-worker large-project fairness cases, independent custody and new
exact-body-authorized private copies must precede final acceptance. Use a new
numeric native-active-fairness run identity to preserve the qualified verifier's
existing input guard. Keep every prior run, failed packet and closed analysis
unchanged. Final complete candidate/exact-merged gates, all-seven same-candidate
review and verified publication/closeout remain required.


### Renewed current-worker qualification and bounded evidence reconciliation

Candidate `ba5b2bb0d7cbc262a094b7888ec78a88360ca480` completes four fresh canonical
native10 cases: controlled traced order and ordinary ungated timing on both
runners. Actual SDK92577 terminates0; all cases pass once, without skips, flakes
or retries. The complete independent custody assessment preserves three closed
original roots,12255 files/2100 directories/329248915 bytes, twelve raw pairs and
24 distinct single-link identities. Primary custody SHA256 is
`78f1ca47ec8abb711add798f58d9aaf6944228a9bf4ad71375007e9dbc41638a`;
independent custody is
`6368faab788370c7f1c5ba551360fdc1f451a012354f1b2df8974d83913ab3dc`.
All1428 source and seven guidance bodies remain exact at that qualification.

The preceding native9 has four actual native passes but an unqualified relative
launch command. Its complete53,414,123-byte forensic archive remains literal,
SHA256 `ace00f3c18c158c08270178bc6edfcc821ae7b38c3ba820ffcc95d71070f4a72`.
It grants no private-analysis authority and was not repaired after the fact.
The native10 rerun uses the exact canonical launch and prospective provider chain.

Fresh exact bindings and root authorizations admit four new disjoint analysis4
copies. Canonical binding SHA256 is
`848f0f84754e9783599c809bd6e6c5af7f4ad9ade60a34b34debaa09672323e0`.
The five unchanged consumer bodies retain their294-control/static/code-review
qualification with actual current-source reuse assessments; native10 results and
replay are new. Actual SDK43330 terminates0: all four consumers pass. Independent
semantic assessment SHA256
`b796c646d5ad4033d528709e4f074a78f306fe85318fbdf21f5092d154df5efb`
checks4004 current sources,56056 finite values,16053 complete wire comparisons,
4004 sealed reports and16016 independent composition/charge checks. Ordinary jobs
retain pre-edit inputs. Both traced replays satisfy the original30s observation
budget; untraced cases contain no productive-order claim. Original/audited stores
are never SQL inputs; analysis4 is now closed and must never be SQL-reopened.
Final32 retained executions/256 captures per case do not establish complete
history, simultaneous peaks, leak freedom or whole-process memory.

Renewed composition SHA256
`bf8d6136e37a71732617517b278658da08429c8a8b71726f6e7c45f82a6c6626`
preserves40 historical nonfairness identities within unchanged scientific,
source-proof/service and component scope. Four native10/private4 slots replace
old fairness by exact file/title/runner identity, rather than run/row order.
Historical24 and current shared20 remain separate evidence. Seven selected passing
prefixes keep their failed whole attempts and unrun history; four unknown
historical reviewer identities remain unknown. Actual scientific, performance and
architecture source-impact assessments pass. No new combined44-case run,
current-worker timing from old results or expanded chemistry domain is claimed.

The32-entry/16384-atom/250ms default retains D-214's portable envelope. Current
untraced feedback is107.9/74.7ms desktop/emulated mobile: desktop misses100ms by7.9ms.
Automatic network READY3034.1/2855.0ms meets5000ms. Mobile visible retirement is
unmeasured because old values were not visible at trigger. Earlier98.4/71.4ms
feedback and3891.9/2960.9ms READY remain historical. Preserve other portable misses,
full1000-row DOM, residual slow interactions and all peak/strict-host limits.

[The compact current-fairness proof](../assets/entry-filters/c4-current-fairness-evidence.zip)
is4,126,352 bytes, SHA256
`719cbb1ee5fde99ebd9da000d2a6969af0b19bc971c7f8957a8ed5d4f97987a7`,
with93 manifest-bound payloads. Its scoped checkpoint is
[c4-current-fairness-checkpoint.json](../assets/entry-filters/c4-current-fairness-checkpoint.json).
Full original/retained native bytes, closed additional analysis4 copies, qualified
consumer bodies and reviews are retained in the separate67,483,737-byte archive
`neistra-v0.40.0-current-fairness-scientific-evidence.zip`, SHA256
`4b56a87e6018991c3501adad74b0fb9c51972e52d085d095ffe4da52f5b6ce87`.
The326 historical component JSON bodies occupy the separate60,245,980-byte
`neistra-v0.40.0-historical-component-records.zip`, SHA256
`f3fcbcc703eec35b2da38d9833db28762741339f6bac5c54b7900dad227ca418`.
Packaging verifies original metadata/membership/bytes before and after. These local
archives and their checksums still require full anonymous public verification.

Local standalone publication preparation verifies72 records:28 strict recursive
archives,29 literal checksums,14 JSON records and the separately scoped intentional
negative-fixture archive. Every explicitly named plan asset is present. The
negative fixture remains234946301 unchanged bytes with its previously qualified
exact scoped validator; it is excluded from generic all-nested-valid claims.
Publish all literal forensic indexes/checksums without repairing failed inputs.

All seven whole-candidate domain assessments pass on `ba5b2bb0` against actual
base `f3deefa6`; primary review reconciles the complete302-file intended change.
The canonical43-step candidate4 gate has passed its first15 steps:4748 Python,
3129 frontend/178 files, supervisor14, lint/types, migrations, build and complete
760-case inventory. Browser execution then fails with66 passes, two observed
skips, one outdated search-locator failure and691 unrun cases; the remaining27
commands are unrun. Its complete499,744,056-byte forensic archive retains all failed
raw inputs,16 lossless logs and the source catalogue without SQL access.
Source1324, actual preceding
source1222 and DATA9 remain separate from the native1428-source catalogue and stay
exact within their respective captures. No full gate or final readiness follows
from a partial prefix or domain-only verdict. Record final outcomes and obtain
all-seven explicit same-final-candidate reconfirmation after outcome/evidence
changes, then use normal protected PR/review/merge, exact-merged43 qualification,
immutable annotated tag, published assets/full anonymous readback and child
closeout. Parent #11 remains open through full #163 delivery.


### Ordinary native contracts and stable drag feedback — 2026-11-29

Four ordinary native families now use the current search/type/session interfaces.
The intentional preceding-reader qualification branch is unchanged. The retired
A-to-B-to-A check observes the actual accepted session receiver/ticket/updater,
restores the method immediately, and replays the same retired capability against
a fresh visit. Strict typing, typed lint and all48 original discovery identities
pass without suppressions. Preserve original fixture values,199-row counts and
canonical molecular/selection/group/history/request/focus assertions.

Fresh native1 passes two cases, then its first trusted native drag stalls;45 cases
are unrun. Its complete98,612,029-byte forensic archive remains failed. An unchanged
three-case protocol diagnostic and a bounded passive event diagnostic reproduce
accepted drag start followed by immediate native drag end, with the same connected
source, no observed preceding error/blur, and missing native interception. Feedback
insertion and minimum/panel changes intervene. A diagnostic-only zero-footprint
card restores the first native drop and exact two-entry membership/count checks.
Its later Ungrouped-hover failure remains separately retained. A copied-config
startup refusal occurs before any test; restoring the original server cwd in a
fresh diagnostic is recorded rather than relabelling that refusal.

D-217 confines the correction to existing presentation and real destination
reachability. Visible full feedback is an opaque noninteractive card inside filter
chrome, outside flow/minimum/resize observation. Named-group projects retain a
stable empty Ungrouped heading; ordinary zero-group heading behavior stays intact.
Current source changes are exactly two frontend runtime files and the four ordinary
native files. All other1324-catalogue entries and transitive scientific/private
consumers retain exact identities. Independent architecture impact assessment
accepts native10/private4 reuse within its original zero-group/no-drag scopes;
old timings are not fresh measurements of this correction.

Five focused static commands pass: whole frontend typing/lint, strict native
typing/lint and34 browser/group unit tests. Independent architecture/interface
source assessments pass. Workflow source inspection finds no consequential defect
but withholds qualification pending actual native/visual results. Fresh48-case
native2 terminates0 with45 passes and three exact original mobile exclusions,
zero failures/flakes/retries. Its complete desktop native sequence passes with
geometry equality, query/results separation, actual pointer-wheel scrolling and
clipping-aware native target hit testing. Exact no-op/redo, Undo/Redo, Escape and
forged-drop checks pass. The exclusions remain desktop native group dragging, the
minimum expanded desktop-pane row case and desktop synchronized-selection case.

Visual2 terminates0 with two passes and no skips/retries:light actual100% at
1280×581 CSS pixels and dark actual200% at960×650 CSS pixels, DPR2, minimum15%
browser pane142.5 CSS pixels. Actual extension zoom, fine pointer/touch0 and absent
CSS zoom are checked. Both full status cards fit below the query and above results;
source/controls/results/divider/Ungrouped rectangles stay exact. Escape removes
feedback and preserves the complete same-endpoint GET project. Four actual PNGs
and two geometry records have independent UI/UX PASS. The first visual attempt
remains failed:its post-mutation DTO timestamp serialization differed from the
hydrated GET baseline. The fresh run captures a complete GET before native input
and compares a complete GET afterward, without dropping or normalizing fields.
Both native and visual source1324 maps stay exact, all known owned processes are
absent and six ports refuse connections after execution. Fresh candidate5 and
exact-master1 recipes preserve the same43 responsibilities and actual0.39.0 reader.
All seven final assessments and verified publication/closeout remain required.

The [scoped correction proof](../assets/entry-filters/c4-drag-layout-correction-evidence.zip)
contains92 manifest-bound payloads,7,327,957 bytes, SHA256
`6df2b49e251894ea4d0fae251059b3d2fadcc8da4a1c9ae1096f518838adc401`.
Its [checkpoint](../assets/entry-filters/c4-drag-layout-correction-checkpoint.json)
distinguishes all seven bounded source/workflow/claim assessments from final
same-candidate feature acceptance. Complete closed failed diagnostic and passing
correction inputs occupy a separate378,129,500-byte release archive, SHA256
`12f6ef1e3165e2f10714d181541e066611ab8571c691206952a958cb7e8d6a75`.
The native1 failure remains a separate98,612,029-byte archive, SHA256
`1ec65d225f48ac0b5aa261fea91219406ae364f6f2767100acd951f14bc15dcb`.
The closed C4 transient spool is retained through a same-filesystem atomic rename:
9740 file objects/733,508,279 bytes still match the complete original forensic
archive, with unchanged file identities/metadata and selected sources. Its literal
archive paths and original failed packaging receipt are preserved; a separate
relocation record describes expected directory/parent timestamp changes.
Local standalone publication now prepares81 records:32 archives including the
separately scoped intentional negative fixture,32 checksums and17 JSON aliases.
All23 explicitly named plan assets remain present. Complete anonymous public
verification remains mandatory; none of these local records claims publication.

### C4 candidate5 failure and required cold-isolation correction

Candidate `1300a64b` passes all15 initial steps, including4,748 Python and3,129
frontend tests. Its browser run stops after144 passes, three observed existing
exclusions and one required-cold assertion failure;612 cases and27 later commands
remain unrun. Reporter skipped615 includes unrun cases. SDK22057 is terminal1.
All16 lossless logs, literal browser report/traces, owned fresh run and failed
profile evidence are retained in the953,552,852-byte archive SHA256
`9f79f556e7639ce6d0ffc4cc1aaa819705f7d862f9991bd9e48318ad39edc686`.
Source1324, predecessor1222, DATA9 and known process/port closure are verified.
This remains a failed whole attempt.

The profile case correctly refuses zero new jobs in required-cold mode. Earlier
entry-filter work in the same run calculated identical numerical content. The
current-source pending READ lacks an entry binding; the worker later verifies and
binds existing content. Its trace records one warm binding and zero child reports.
No production defect follows from this case.

D-218 refines the inherited issue161 global cold/order mechanism while preserving
the mandatory cold outcome. Within the existing browser responsibility, execute
three mandatory serial phases: the complete unchanged profile case for Chromium
on a never-used owned store, the same case for mobile Chromium on another, then
the complete ordinary inventory in its original order on a third fresh store.
Global REQUIRE_COLD remains1. Both isolated phases use1; only the declared full
suite uses cache-classification mode0. Both candidate and exact merged gates
require all phases, exact identities/contracts, real zero terminals, source/fixture
stability, positive closure and complete artifacts. Preserve five genuine cold
samples and20 warm switches per runner, all composite/edit/Undo/Redo/recovery
assertions, original deadlines, resources and exclusions. No cache clearing,
fixture variation, hash salting or ordinary-suite reordering is allowed.

Keep the initial cache READ provisional. Final cold classification needs exact
source READY and attributable completed numerical child work, one new job, one
allocation and actual accepted demand. An unbound zero-job result without enough
reuse provenance remains unestablished and outside cold distributions. Failed
cold attempts add no accepted timing. Meaningful old-RED/new-GREEN controls and
fresh native qualification must verify the concrete correction. Architecture,
performance and scientific implementation accept this bounded design; corrected
implementation and final all-seven reviews remain due.

D-218 correction controls:227 Python guard checks and40 classifier unit checks,
strict types, lint/format and two exact dry inventories pass. The old missing-
binding/zero-work regression fails on the original helper. Four actual disposable
process controls cover normal/nonzero exit, a detached survivor and interruption;
the latter cases retain failure and cleanup rather than qualifying. Independent
architecture, scientific implementation and performance code assessments pass.

Both focused native cases finish once with no exclusions/retries/flakes, SDK60153
terminal0. Each existing runner uses its own fresh store and proves five cold
selections,20 warm switches and the unchanged expansion/edit/Undo/Redo/metadata/
resource controls. All1326 selected source hashes remain exact. Actual ownership
and six-port boundaries close positively without cleanup actions or survivors.
This verifies a scoped correction on1300a64b plus captured working bodies; it
does not establish either full release gate or execution on a future commit.

Cold maxima are937.2ms desktop/916.7ms mobile; warm maxima86.1/60.7ms. Preserve
the five observed desktop misses: edit automatic-current2145.4ms against2000ms,
Undo/Redo feedback116.2/128.6ms and retirement231.8/218.8ms against100ms. Hidden
retirement stays null. Automatic App READY, reopened presenter/current criteria
and visible criteria remain distinct clocks; injected metadata hold is recorded
separately. Portable correctness passes do not imply strict-host/physical-device,
peak-memory, leak, full-history or universal-latency qualification. Current
production bodies remain unchanged; prior bounded fairness/scientific evidence
retains its original scope and identity. The complete class0 ordinary suite and
actual mandatory three-phase responsibility remain due in both complete43 gates.

Independent architecture, scientific implementation and performance assessments
accept these actual focused records within that limited scope. The
[correction proof](../assets/entry-filters/c4-cold-isolation-correction-evidence.zip)
contains511 manifest-bound payloads,3,002,248 bytes, SHA256
`43afc7fbf25451788709bd1a0019fa885821e86a9dfea51570caf0dbb0939f35`.
Its [checkpoint](../assets/entry-filters/c4-cold-isolation-correction-checkpoint.json)
retains the source/body identity, actual terminal and open release obligations.
C6 and exact-master2 recipes are prepared with43 responsibilities and all three
mandatory browser phases; preparation is not execution. The label-only operational
guard refinement retains the qualified raw-before-unlink/fsync/type/optimization
protections, with nine additional bounded controls and architecture acceptance.
All84 local standalone publication records remain unpublished, including the
953,552,852-byte literal failedC5 archive and its verified checksum/receipt alias.

### C4 candidate6 — constrained entry-menu accessibility

The actual complete-gate attempt on576e73b2 terminates1 at the browser
responsibility. Its first15 commands pass, including4,791 Python and3,155 frontend
tests. Both mandatory isolated profile campaigns pass separately with five cold
and20 warm samples each. The ordinary suite reports255 passes, four observed
existing exclusions and one failure;500 cases and27 later commands remain unrun.
Raw skipped504 includes those500 unrun cases. This is a failed whole gate.

The unchanged broad surface audit finds scrollable-region-focusable at the
pointer-opened entry-actions menu. Retained DOM identifies its active container
and all10 items with tabIndex minus one; the final action is clipped. Independent
UI and workflow diagnosis finds a stable missing tab-order entry, without claiming
complete keyboard lockout. Existing menu content/scroll styles predate this child;
taller filter chrome plausibly exposes the condition, but a sole-cause base/current
runtime comparison has not been performed. Reference consultation supports the
original bounded keyboard-access adaptation in D-219.

Before application correction, root byte custody retains all1326 source bodies,
the entire fresh run, eight exact profile/descriptor/primary companion directories,
16 lossless command logs, phase logs and original failure/trace/screenshot/terminal.
All three phase closures are positive with no survivors or termination actions.
The full forensic archive has50,687 payloads and1,804,426,365 bytes, SHA256
`d7d8ecfbdbc773982378f8514b87e4dc7200c08dd6617070852e2223c584c8f5`.
Its1326-source archive is94,414,883 bytes, SHA256
`4d809e41dd7de0f9924c17dd923a4deac705e056d010c6b07ca0132359cc52a6`.
CRC, every member size/hash and original file identity/bytes are verified. No SQL
or reopening of closed scientific analyses occurs. The initial retention guard's
compressed-versus-raw log-hash refusal is retained and corrected to the original
lossless raw-log contract before archival. It changes no acceptance requirement.

Add a tab-order entry only to the existing entry-menu container, retaining action
scope/order, bounded scrolling, roving item navigation and close-focus handlers.
Keep the original broad accessibility test unchanged. Verify actual pointer opening
before audit, keyboard opening, Arrow/Home/End reachability of the initially clipped
final action, Escape/focus return, Rename and contextual recovery in both themes,
constrained/narrow and actual desktop zoom layouts. Do not add an exclusion or
relax an audit, timeout or resource limit. Fresh focused validation, complete
candidate/exact-merged gates and all-seven final same-candidate review remain due.

Separate release-tool preparation now has21 offline controls, source-pinned
receipt readback and independent architecture PASS after two binding corrections.
Every verification must replay the complete actual additional-manifest/package
union and the live tag-ref to annotated-object to qualified-commit join. This
preparation supplies no actual merged commit, remote release/assets or public
verification. Historical84 standalone inputs remain fixed; later failed-run and
final release inputs must be added explicitly without changing those originals.

D-219 focused continuation: fourteen existing browser/group unit tests and the
application lint/types/build pass. The added native file introduces four identities;
dry discovery preserves all760 previous identities and discovers764 total. Its
first attempt incorrectly treats(2,2) as outside a menu already positioned at the
viewport origin. The failed6,484,056-byte run/source-overlay archive is preserved.
Correcting the point uses current geometry, a noninteractive hit target inside the
browser, actual trusted mouse/touch events and unchanged dismissal assertions.

The next attempt reaches Rename cancellation and loses the entry-launcher focus
expectation; preserve its7,773,218-byte archive without inventing a destination.
A passive diagnostic then establishes BODY as active after the original assertion
timeout. Before Rename, the connected visible origin belongs to the current entry;
opening focuses the dialog input. The closed attachment has SHA256
`314357a341ba8511b63455913671390907636b67d0750a7fbe9d46c8413650a4`.
The diagnostic archive is7,321,949 bytes, SHA256
`e949df20068c5a5f519c8c18b624450ffc203276396a8e09cebe436004664572`.
Each small archive carries both changed/new code bodies and all1327 identities,
with1325 unchanged bodies referenced to the exact retained C6 source archive.
Owned fresh stores, raw reports, traces, logs and positive closure stay retained;
no SQL or reopening of closed scientific analyses occurs. None is a passing case.

Independent workflow assessment confirms a recovery gap, and architecture supports
the caller-specific entry-dialog contract in D-219's clarification. Keep the strong
launcher expectation for unchanged-context Cancel. Use existing Modal focus recovery
with immutable local instance identity, captured exact visit authority, current
cached membership, visible eligible targets and newer-task protection. Account for
the existing null fallback without changing generic Modal behavior. Successful
Rename and Delete, failure, stale instances, unavailable origins and project ABA
need meaningful guard coverage alongside native pointer/keyboard dismissal. The
application recovery implementation and renewed complete gates remain pending.

### D-219 coherent correction and candidate7 preparation

The caller-specific recovery is implemented through the existing Modal seam.
Immutable local tickets retain the original visit capability, current cached
membership, eligible entry/search targets and newer-task focus protection.
Presentation closure rejects an older command completion after a newer dialog
opens. Generic Modal, molecular commands, scientific bodies and persisted schemas
remain unchanged. Thirty meaningful ownership/recovery guards pass; integrated
lint/types/build and3,185 frontend tests pass on437 stable frontend source bodies.
Independent bounded architecture implementation/component-reuse review passes.

Focused native4 completes the light desktop case, then fails its dark fixture
setup before the desired theme is established. Wait for the actual theme control
and select the intended mode. Native5 completes both desktop themes, then fails
only the strict cross-command/GET timestamp representation comparison: command
responses retain UTC Z while persisted reads omit it. Retain both failures before
correcting the tests. Compare validated project/entry modification timestamps with
only an optional final Z removed; keep every digit and every other project field
strict. Independent workflow assessment accepts this bounded oracle correction.
No production timestamp or molecular contract changes.

Native6 then passes27 of28 exact identities with only the original mobile desktop-
drag exclusion, no retries/flakes/failures, SDK25693 actual terminal0. All six new
menu/dialog identities pass. Existing group and unchanged broad surface regressions
also pass on both runners. The complete inventory preserves all760 prior identities
and adds six, for766 total. Native strict typing/lint and both dry inventories pass.
All1329 selected source bodies remain unchanged throughout; raw lossless log identity
and positive owned process/port closure are verified.

Actual100/200% desktop zoom retains empty CSS zoom and reports native scale factors
1/2 with450px CSS viewport at200%. Narrow touch is320px with coarse input and touch
capability. Both themes prove initially clipped final actions become visible via
End and return via Home. Trusted pointer/touch, Escape/outside close, Rename Cancel/
Escape/header Close and continued keyboard entry all pass. Real successful Rename,
an explicit failed PATCH, a genuinely committed held response followed by a newer
dialog/draft, filtered Rename and accepted/cancelled Delete keep their separate
oracles. Exactly three accepted renames and one deletion advance revision/history;
the failed command adds no commit. Canonical molecular state and original bytes
remain checked. No manual screen-reader or physical-device certification is claimed.

The five prior focused campaigns remain failed, including the first bad outside-
point assumption and the measured BODY focus failure. Their archives, exact source
overlays and source-catalogue references remain preserved. The closed candidate6
transient spool is retained by a same-filesystem rename after every current file
matches the failed-run archive:45,731 files/2,171,537,503 payload bytes, unchanged
file objects, zero observed open handles and all1329 selected sources unchanged.
No SQL or reopening of closed scientific analyses occurs.

Candidate7 and exact-master3 recipes each retain43 release responsibilities and all
three mandatory serial browser phases. Their fresh paths and contracts are prepared;
neither complete gate has executed yet. The operational guard changes only those
two labels, with six actual CLI controls and bounded architecture acceptance;
original terminal typing, optimization refusal and durable raw-before-summary
preservation remain exact. Final all-seven same-candidate review, normal merge,
fresh exact-master qualification and verified publication/closeout remain required.

Independent bounded UI and workflow assessments accept the complete native6
attachments and exact implementation pins. The
[correction evidence](../assets/entry-filters/c4-entry-menu-correction-evidence.zip)
retains336 outer payloads,55,292,882 bytes, SHA256
`fabde892a84bd24d5e9845cc3e8d7b691a77b640365e5da6ef9c235ac942b9dd`.
Its [checkpoint](../assets/entry-filters/c4-entry-menu-correction-checkpoint.json)
keeps the exact source overlays, all five failed focused packets, actual passing
campaign, controls and C6 spool custody. Whole-candidate/final review and release
qualification remain separate.


### D-220 — failed candidate7 and fixed ordinary runner lifetimes

Status: **Authorized within agreed scope; not individually reviewed**. This is a
qualification protocol refinement under the existing parent delivery authorization.
It does not alter product, molecular or scientific acceptance. Implementation has
not started at this checkpoint; early consultations do not replace final review.

Candidate `7eb135055fcc7e53c6f8571bdc673a3539f5515f`/SDK85795 exits1 and must
never be repolled. Its first15 commands pass, including4,791 Python and3,185 frontend
tests. Both isolated profile campaigns pass separately with five genuine cold and20
warm samples each. The ordinary inventory766 yields594 passes,52 observed original
exclusions, one failure and119 unrun cases;27 later commands remain unrun. Raw
skipped171 includes119 unrun identities. The original broad audit passes on both
runners; mobile dark warning/recovery case647 instead fails waiting for running.

The retained HTTP trace records the cancellation job accepted at08:39:20.918410Z,
then32 GET200 observations through08:39:36.320Z all queued with no Started value.
The recorder's incomplete marker reports200,000 records,99,557,283 bytes and
turn88,896. The lossless log shows its RuntimeError escaping turn_begin through the
real worker loop at08:39:18.75, before the new job. A short completed-job window,
stale UI or production scheduling defect is not established. Keep the original
running/cancellation/recovery assertions and their15-second observation budget.

The complete failure archive is283,180,833 bytes, SHA256
`fa69aaec47808a1d259eb88dacd01f1b348db0c40387f18e27b9e4720fa44828`, with7,360
payloads, all1329 sources,14 exact performance companion directories, all16 logs
and positive closure of all three browser phases. Its source archive is94,429,898
bytes, SHA256 `e1f58959d5295ee61676823af96f14c561f479f5a2e43e22ae83b6b4fffdf6af`.
Root recursive ZIP/gzip/manifest verification checks85 ZIPs, five evidence-manifest
entries and26 project archive files. No SQL or closed-analysis access occurs. The
[compact failure/design evidence](../assets/entry-filters/c4-candidate7-failure-and-lifetime-design-evidence.zip)
and [checkpoint](../assets/entry-filters/c4-candidate7-failure-and-lifetime-design-checkpoint.json)
retain actual early architecture/performance/scientific assessments, provenance,
root causal evidence, lifecycle source research and exact full-archive identity.
The full failure asset remains separate; no successful-gate package is generated.

The complete historical desktop384 identities use111,003 records/52,881,748 bytes
in about90.4 minutes. Mobile's incomplete263-identity prefix uses88,997 records/
46,675,535 bytes in about70.2 minutes. This supports testing fixed runner windows;
it does not prove future complete mobile capacity. Recorded boundary turns are
idle, but a stale idle row cannot authorize a future stop. No accepted requirement
spans the independent runner boundary. Preserve every same-worker and cross-project
scenario inside its original test and retain continuity within each runner window.

Implement the D-220 contract:

- Keep the two isolated cold campaigns unchanged. Replace only the ordinary
  process lifetime with fixed desktop then mobile windows, using the same ordinary
  data/database/artifact root, initially absent once. Never clear/copy/replace it
  between windows. Record legitimate startup recovery and new process-local state;
  make no uninterrupted cross-runner claim.
- Execute exactly the original766 ordered ordinary identities once, preserving all
  exclusions, retries0, inputs, assertions, resource/timing targets and deadlines.
  Retain both literal provider reports and a derived ordered index with window,
  original position and report provenance. Do not infer execution chronology from
  nested JSON traversal or fabricate one combined provider execution.
- Use an explicit finite ordinary selector with exact canonical disjoint trace
  namespaces. Preserve the legacy path, defaults and refusal behavior when absent.
  Keep per-trace128MiB/200,000record/100,000turn/256KiB-per-record caps and exclusive
  creation. Four prospective campaign lifetimes bound aggregate trace evidence to
  512MiB/800,000records/400,000turns. Overflow fails; never adaptively split, retry,
  reset a live recorder, rotate/truncate logs or discard a failed prefix.
- Before ordinary-window teardown, request a worker-side stop bound to the actual
  window, candidate/source, canonical store, launch nonce and PID/birth. Acknowledge
  only after original run_once returns False, its session/child cleanup completes,
  tracer context is clear, and no admitted target, ordinary claim, active owner or
  child remains. Seal contiguous terminal trace; run no subsequent worker turn.
  Refuse a stale idle-row snapshot and unsafe, missing or mismatched acknowledgement.
- Await an actual exit0 receipt written by the parent that owns the child wait.
  Acknowledgement alone or a post-kill snapshot is insufficient. The conditional
  configured globalTeardown hook is the supported seam before built-in webServer
  teardown. Establish actual ownership despite reuseExistingServer configuration.
  Complete request-to-parent-exit within the existing10-second ownership grace;
  no artificial idle/cancellation, lease shortening or deadline extension.
- Require positive owned-process/port closure and affirmative same-store continuity
  before the next window. No overlapping services or unexplained reuse. Preserve
  exact sources and all lifecycle/raw artifacts. Independently enforce these
  contracts in launcher, validator, summary, packager and raw-preservation guard.
  Retain43 top-level release responsibilities and stop on any failed subwindow.
- Review the exact next observer-body provenance transition in
  `ligand_profiles_fixture_qualification.py`. Preserve immutable generations and
  historical transitions, all other scientific/library identities, and existing
  fixture_manifest/trial/preflight semantics. Renew meaningful default/staging,
  cap edges, wrong-path/window/source/header/owner, interruption, drift and
  interrupted-prefix controls, plus actual current-source offline qualification.
- Keep production/scientific methods and all five private consumers unchanged.
  Closed native10/private4 source/proof/numerical/resource evidence retains its
  original bounded identity; default compatibility is newly demonstrated, not a
  source-identical or whole-current-candidate claim. Do not reopen/replay those
  analyses or invent new authority/chemical copies.

Complete focused lifecycle/native controls, a fresh full candidate43 gate,
all-seven same-final-candidate review, normal PR/review/merge, a fresh exact-merged43
gate and immutable0.40.0 release/full anonymous verification/child closeout before
#163 implementation. The entire finite parent156–163 Goal remains active.

### D-221 — normal housekeeping shutdown at the accepted idle boundary

The integrated D-220 controls pass835 tests, including new disposable worker
lifecycles. Fresh current-source offline numerical qualification passes44 cases;
the observer's exact312c transition retains the immutable earlier generations and
scientific identities. Both new four-phase recipes retain43 responsibilities and
are unexecuted. These results do not establish actual application teardown.

Two fresh original desktop dark job-state cases pass in20.2/20.1 seconds, but the
conditional teardown fails at the original10-second deadline. Mobile is unrun.
The first complete failure archive is96,297,728 bytes, SHA256
`97d623689f68c85f1cf2875b12a4adff142efa7744eea2ae4fe05eaa7ae8b0cc`, with1366
payloads and all1335 captured source identities. The second fresh-store/diagnostic
archive is1,891,041 bytes, SHA256
`3437a6c7778c61bb016b9fa5e09bf70045c956b12b4740c00bd18de875a05e4c`; its source
map matches the retained complete first source capture exactly. CRC and all
payload hashes pass; both owned process/port closures are positive. No SQL or
closed-analysis access occurs. Preserve these failed outcomes.

The first trace has98 post-request completed False turns with empty claims,
owners and admissions. An external, passive sampler in the second run observes
the exact sole remaining multiprocessing resource-tracker child after real job
children finish. Complete its normal EOF/reap lifecycle in the qualification-only
adapter under D-221, rather than exempting it from no-child acceptance. Bind exact
singleton/parent/birth/argv/pipe and inspected CPython3.12.3 source; require no
active multiprocessing Process or other child. Use a bounded lock and WNOHANG
actual wait within the original deadline, refuse unsupported private state and
all missing/nonzero/interrupted/late waits, and recheck zero children before
acceptance/sealing. No signals, job cancellation, new tracker or extended deadline.

Optional cleanup metadata on the existing terminal row binds exact identity,
normal EOF and actual wait. All producer/live/historical consumers must validate
its strict schema, pinned implementation and clock order, even after outer hashes
are rebound. No-cleanup terminals retain their original shape. The observer312c,
production/scientific/default/staging bodies and fixed trace caps remain exact.
Meaningful active/unknown/extra-child, wrong ownership/pipe/source, held-pipe,
nonzero/stolen wait, deadline and interruption controls must accompany actual
spawned-job cleanup and both-runner Playwright renewal on one fresh ordinary
store. The actual lifecycle P1 remains open until corrected execution is verified.

Publication preparation separately fixes producer/decoder identity conflation:
the new verifier pins current producer116c and frozen decoderd6d8 independently,
with29 offline controls and scoped architecture PASS. The new two-raw-report/index
preservation operator has48 controls and scoped architecture PASS. Neither runs a
live release or substitutes for a successful candidate43 or exact merged43 gate.

D-221 focused renewal now passes976 integrated controls, full/helper Ruff, mypy and
strict TypeScript, with24 exact before/after source pins. The implementation also
corrects a demonstrated owner-publication SIGTERM race: compute the exact canonical
owner hash before visibility, then verify the actual published owner before any
exit receipt. Preserve the old supervisor's two deterministic failures and the
original immediate-interruption test; five publication/absence/tampering controls
pass without changing its signal timing or failure oracle.

The final actual Playwright run passes both original dark workflow cases, once
each, with zero exclusions, flakes, retries or provider errors. Both traces record
fresh completed idle boundaries, normal tracker EOF, actual tracker wait0 and
actual supervisor parent wait0. The request-to-parent-wait durations are
424.709149/422.860860ms. Worker/tracker births are distinct, both process/port
closures are positive without termination actions, all selected sources remain
exact, and the entire closed-store snapshot matches across the runner boundary.
Independent architecture and scientific implementation assessments pass this
bounded correction. Fresh offline numerical44 independently verifies176 reports,
2464 finite descriptor values and572 finite affected-bond measurements with exact
original/current provenance and actual editor/history behavior. It does not renew
closed native10/private4 timing or broaden the chemistry domain.

The prospective list preserves all766 original ordinary identities and order;
collection is not execution. Candidate8/master3 each retain43 responsibilities and
four fixed browser phases, with both cold campaigns unchanged. Full candidate and
exact merged execution, all-seven same-final-candidate assessment and the original
publication/closeout endpoint remain required. No push readiness is declared.

The [checkpoint](../assets/entry-filters/c4-candidate8-lifetime-correction-checkpoint.json)
binds the [compact proof](../assets/entry-filters/c4-candidate8-lifetime-correction-evidence.zip):
5,290,506 bytes, SHA256
`a011b3ee688f4ca3fcbfa4275c149975e74be72e8d154e22459fa2364ed24636`, with243
manifest-bound payloads verified through CRC, all payload hashes and recursive
format checks. It includes both scoped specialist assessments with actual origin,
24 current source/control bodies and1335 source identities, all976 controls,
fresh offline44, literal focused
reports, both trace/control chains, failure history, operator controls and actual
remote scope readback. Full native failure archives stay separate. The second
failure's publication capsule is1,891,102 bytes, SHA256
`04453ea8ff94bf86dca9f6f8a40c49864559ffddbce4375d8c74cc770981eaa3`, including
the previously unlisted source-reference metadata in its closed manifest while
preserving the original retention archive. Both full capsules pass strict format
verification. Their actual five additional asset records are preparation only;
the original84 standalone inputs and actual C6/C7 records remain unchanged.

D-222 outcome and correction, 2026-11-29: candidate8 at `fe7e4246` passes the
first15 commands (5,296 Python,3,185 frontend and14 supervisor tests) and both
isolated five-cold/twenty-warm campaigns. Its ordinary desktop window fails the
original profile-performance case after147 passes and three original exclusions;
233 desktop cases, all382 mobile cases and27 later commands remain unrun.
Positive closures, exact source1335/predecessor1222/DATA9 and complete failed-run
custody are verified. The143,449,769-byte archive, SHA256
`9b892bc9f22babfbf8e29f30dc4ee8cb41da651b19cbec63bc884cdf4bb64a7c`,
contains989 payloads including exact sources, fresh store, literal reports/logs and
three performance companions. CRC, all payload identities and recursive format
checks (22 ZIP archives,248 manifest entries,18 project files) pass. It remains a
failed qualification.

Actual observer exit1/stderr confirms `E2E/settings store differs` during ordinary
`WorkOrderTail` construction, before sampling. The worker's inline settings
directory does not propagate to the observer parent. The bounded correction binds
only the observer child's copied environment to the already validated ordinary
context. Existing conflicting-setting refusals, canonical store/trace/source/owner
checks, parent environment, cold/default paths, methods, production bodies, caps,
sampling, assertions and deadlines stay intact. Require a meaningful child-adapter
regression and both original native profile cases before fresh candidate9's full43
gate. Master3 remains unexecuted and mandatory after normal merge. Final all-seven
same-candidate review, immutable release/full anonymous verification and child then
parent closeout remain the implementation contract.

D-222 focused acceptance: both absent-settings controls reproduce the old
adapter defect;17 corrected real-adapter spawn controls and123 integrated
adapter/teardown controls pass, with strict typing and lint. Both original native
profile cases pass once (no errors, exclusions, flakes or retries). Actual Python
observers publish1016/1080 samples and finish successfully. Exact source1336,
complete physical-store continuity, contiguous2106/2268-record worker traces,
actual successful parent waits within432.213603/395.448474ms and positive closures
without forced termination are verified. Independent scoped architecture and
scientific implementation assessments pass. The matching legacy-alias unit case
establishes only TypeScript spawn/context preservation; Python continues refusing
that alias. No numerical method, scientific producer, private consumer, fixture,
tolerance, cap, original deadline or sampling requirement changed. Fresh complete
candidate9 and exact merged master3, all-seven final review and publication remain
required; these two ordinary-mode cases do not substitute for isolated cold proof.

D-223 remaining observer coverage, 2026-11-29: candidate9 passes15 commands
(5,313 Python/3,185 frontend/14 supervisor controls), both isolated five-cold/
twenty-warm campaigns and the original profile case with1074 observer samples.
Its ordinary desktop window fails at the first property benchmark's old trace-path
assertion:163 passes, three original exclusions, one failure and599 ordinary cases
unrun;27 later commands remain unrun. The separate constructor has not launched
Python when it fails. Architecture also identifies its latent child-settings gap.
The full failed gate remains preserved before correction:139,287,530 bytes,
SHA256 `570ae9a0ca5130f0b055bc520102f17b011a1ee21ebd9a198a430b66e2d6e451`,
1148 payloads, source1336 and four exact companions including the failed empty
directory's metadata. CRC/all payload identities and recursive21-ZIP/five-manifest/
18-project format checks pass, with positive closure and unchanged predecessor/DATA.

The comprehensive audit finds two observer constructors. Keep the corrected
profile/shared-primary helper exact; adapt only the property constructor through
the existing strict ordinary context/path helpers and child-only canonical settings
copy. Preserve its signature, optional project, required work-order guard and every
original benchmark identity/body/assertion/fixture/deadline/cap/retry. Default,
cold, legacy and controlled/private protocols remain distinct and unchanged.
Require meaningful old RED/current real-adapter controls, then every original
property observer caller and the shared primary caller on both runners using
fresh default ordinary fixtures. These are not frozen native/private analysis
replays or renewed historical timings. Scientific methods, the five private
consumers and frozen source/membership/environment remain exact. Fresh complete
candidate10, exact merged master3, final all-seven review and the original verified
release/child/parent endpoint stay mandatory.

D-223 focused caller result, 2026-11-29: meaningful preceding-constructor RED is
12fail/18pass; corrected real-constructor controls pass32 with Ruff/format, strict
TypeScript and typed lint. The ten original caller cases now pass once each across
desktop and mobile, without errors, exclusions, flakes or retries. They include all
four property benchmarks and the shared primary-information benchmark. Observers
finish complete with positive samples; property exit acceptance is the unchanged
original asserted completion, while primary also retains its actual process receipt.
Worker-parent waits finish successfully at356.621517/594.846420ms, with positive
owned closures and no forced termination. Source1337 remains exact through both
windows and against the current physical source; complete store snapshots match
at the runner boundary and the same physical store remains after the second window.

The recorded source delta from failed candidate9 is exactly the property constructor
and one added real-adapter unit file. Existing profile helper, Python observer,
worker lifecycle, production/scientific bodies and all five private consumers remain
exact. Actual plain evidence is retained under
`.issue-11-evidence/issue162-observer-consumers-correction1/`, joined through its
`native-review1/review.json`, `actual-terminal.json`,
`actual-performance-companions.json` and `source-equivalence.json`. Preserve both
literal provider reports and all ten actual performance companion directories in
final evidence. Scoped architecture and scientific implementation assessments pass.
This does not substitute for the complete candidate10/full43, exact
merged master3/full43, final same-candidate all-seven review or release closeout.

### C10 failed qualification and D224 prerequisite correction — 2026-11-29

Candidate `f2e58aae` passes15 commands, both isolated cold phases and the full
375-pass/nine-exclusion desktop suite. Mobile records144 passes,23 observed
exclusions, one disabled-command timeout and214 unrun identities;27 subsequent
commands remain unrun. Complete failed-run custody retains7119 payloads,
1337 sources, all four phases,13 actual performance companions and the fresh store
in305,189,556 bytes (SHA256
`8920b4cf94b528707b54bfb3088b97b7d7de6a3b9924d415313bccbc0970dab7`).
All16 lossless logs, source/predecessor/DATA identities, four positive closures,
CRC/payload/source identity and66-ZIP/five-manifest/26-project checks are verified.
These are failed-run preservation facts, not release qualification.

D-224 records the bounded test setup correction supported by architecture and
scientific implementation. The actual query must establish its exact canonical
atom target before navigation, with current chemistry and an enabled command
before measured contention. Two old-helper native prerequisite failures are
retained; two earlier discovery/fixture failures are explicitly excluded from that
RED evidence. Four corrected native controls pass across both runners. The adapter
registration count is updated for the two added cases; no observer seam changes.
Original scientific workloads, complete fresh candidate/exact merged gates and
all-seven final same-candidate review remain required. No PR/tag/release is claimed.
#163 remains unimplemented beyond its authorized plan and waits for verified #162
delivery. Parent exclusions, frozen evidence and closed analyses remain preserved.

D224 focused follow-up: all14 cases now pass once, including all ten original
caller workloads and four new controls, with zero exclusions/errors/flakes/retries.
Source1337 is physically exact to both phases; complete desktop-after/mobile-before
store metadata matches. Actual normal parent waits finish exit0 at671.867018 and
689.172546ms, with13860/14158 records and positive closures without forced actions.
Scoped architecture and scientific implementation accept the complete focused
result. The actual execution identity remains `f2e58aae` plus recorded working
sources. All290 timing annotations and70 portable target misses remain explicit;
D148 policy and original targets are unchanged. This does not establish full770/43,
strict-host performance, final all-seven readiness or publication. Commit this
bounded checkpoint, then run the prepared candidate11 and fresh exact-merged
master3 gates before final review/normal delivery. #163 still waits for actual162.

### Candidate11 host interruption and fresh candidate12 — 2026-12-05

Candidate11 at `13814295` passes15 commands, both isolated cold campaigns and
the complete desktop377-pass/nine-exclusion suite. Mobile stops at50 passes,
14 observed exclusions and one interrupted100001-atom surface evaluation;319
identities and27 later commands remain unrun. Retained journal and browser clocks
establish host hibernation during the case, with a wake-time development-server
reconnection/reload interrupting evaluation. The contemporaneous screen-locker
also matches the refused unknown-process inspection; historical mobile positive
closure remains absent. Complete218,970,560-byte failed-run custody retains5473
payloads, all1337 sources, eight actual performance companions, all16 lossless
logs and the fresh store. CRC/hash/original identities and recursive57-ZIP,
five-manifest/20-project format checks pass. The old SDK handle is unavailable;
its historical terminal exit is unknown. Candidate11 remains failed.

Architecture and performance assessments support fresh complete qualification
without production/scientific/test, workload, deadline, cap, retry, host-setting
or supervision-exception changes. Candidate12 uses a new canonical label and
fresh output/store paths; reversing its label reproduces candidate11's recipe.
All1337 selected physical source bodies remain exact. Complete candidate12 and
exact merged master3 gates, final same-candidate all-seven readiness and verified
publication remain outstanding.

The [checkpoint](../assets/entry-filters/c4-candidate12-environment-interruption-checkpoint.json)
links the actual failed-run custody, diagnosis and scoped assessments. No passing
full-gate, surface acceptance, performance improvement or release is inferred.

### Candidate12 clock refusal and bounded correction — 2026-12-05

D-225 separate pinned birth identity from mutable boot wall time, 2026-12-05:
candidate12 passes its first 15 commands, then refuses before any browser phase.
Its original unrelated-process proof has btime 1793182181; the current kernel
reports 1793182174. The boot UUID, 100Hz tick frequency and every field of the
same four pinned desktop processes are unchanged. The seven-second drift is
observed; its particular clock-adjustment cause is not established. Complete
96,270,270-byte failed-run custody and recursive eight-ZIP/five-manifest/ten-project
format checks pass before correction. SDK85318 actually terminates exit1.

Architecture and performance support the bounded correction: keep the original
proof bytes/hash, four exact pins, boot UUID and tick-frequency checks. Treat its
btime as the historical wall-clock anchor for the original strict birth-before-
program predicate, not an immutable current boot identity. Linux documents that
boot's reported wall timestamp can change with wall-time correction. Do not add a
drift tolerance, refresh the proof, expand exceptions or change exact PID/UID/
PPID/session/birth-tick/command/cgroup matching, unknown-process refusal, launch
boundaries, scientific clocks, workload, deadlines, caps, retries or production.
Retain meaningful old-body failures and corrected positive/negative identity,
historical-boundary and denied-process closure controls. Fresh complete candidate
and exact-merged gates and final all-seven readiness remain mandatory.

D225 focused outcome:

Candidate12 passes its first 15 commands (5,345 Python, 3,185 frontend and
14 supervisor tests, lint/types/build and the 770-identity inventory), then refuses
before any browser phase because the current wall-clock boot epoch differs from
its historical proof. All 770 native identities and 27 later commands remain
unrun. Complete 96,270,270-byte failed-run custody and recursive eight-ZIP,
five-manifest/ten-project format checks pass; actual SDK85318 terminates exit1.

D225 keeps the original proof and four exact pins, boot UUID and tick frequency,
using its historical epoch for the strict birth-before-program predicate.
Meaningful old-body controls fail six cases and pass sixteen; the corrected
integrated set passes 579 controls, Ruff and mypy. The actual host prelaunch check
matches all four pins and reports positive closure. Architecture, scientific
implementation and performance assess this bounded correction PASS. Only the
qualification helper and its new unit controls change; all 739 production bodies
remain exact. Fresh candidate13/master3 complete gates and final all-seven
same-candidate readiness remain required.

See the [checkpoint](../assets/entry-filters/c4-candidate13-clock-identity-checkpoint.json)
for actual failed-run custody, unchanged proof, source identities and scoped assessments.

### Candidate13 catalogue refusal and D226 correction — 2026-12-05

Candidate13 remains failed after40 passing commands and the command41 predecessor
catalogue refusal. Its four browser windows pass: desktop377/9 exclusions,
mobile318/66 exclusions, zero failures/flakes/retries, and both genuine isolated
five-cold/twenty-warm campaigns. All1338 selected sources,1222 predecessor sources
and nine qualification-DATA bodies remain unchanged. All four positive closures
and both actual ordinary worker waits pass without termination actions.

The [checkpoint](../assets/entry-filters/c4-candidate14-predecessor-catalogue-checkpoint.json)
retains complete294,196,675-byte/7891-payload failed-run custody, all14 actual
companions,41 lossless logs and strict304-ZIP/five-manifest/681-project verification
before correction. Editing actors never start; private readers and final diff are
unrun. None of these prefixes completes43 commands.

D226 keeps the full1222-entry receipt and corrects only the common v2 catalogue
binding. Explicit0.39.0 uses the same pinned-publication/literal-tagged-helper
catalogue authority as recipe generation and final summary; other supported
versions keep their original profile branch. All exact tag/runtime/ancestry,
receipt/extraction, actor/worker, scientific/history/original/archive and deadline
checks remain. No fallback, reduced receipt, v1 change or new scientific method is
introduced. The nine previously excluded information-family entries remain required.

Meaningful real old-body failure and nine-fail/49-pass controls are retained.
Corrected58 new/515 combined controls, Ruff/mypy and real full-catalogue verification
pass. Fresh actual editing/private reader suites complete three phases each; both
private origins and all nine states retain their original ten-descriptor scientific
oracles. Aggregate85.573/107.938s suite times do not measure worker startup or READY
latency. The existing30-second observation remains intact. All1339 source bodies
stay equal throughout; only the reader helper changes and one unit module is added,
with1337 earlier bodies and all739 production bodies unchanged. The executed
identity is H13 plus those working bodies, not a later committed candidate.

Scoped architecture/scientific-implementation/performance assessments pass D226.
Guard10 is the exact label-only C14/master3 successor, with all older refusals and
one added C13 refusal;54 synthetic controls, Ruff/mypy and architecture review pass.
Fresh complete C14 and actual exact-merged M3 gates and final same-R all-seven review
remain required before normal0.40.0 release/full anonymous verification/child
closeout. All retained portable misses and scientific limits remain explicit.
#163 still waits for actual verified #162 delivery and retains its full C0 scope.

### Candidate14 complete qualification and operational recovery — 2026-12-05

Candidate14 `eb7bc0b0` completes all43 canonical commands at actualSDK57259 exit0:
5,425 backend tests,3,185 frontend tests,14 supervisor controls, lint/types/build,
migrations, CLI, scientific and complete compatibility readers. The770-identity
browser inventory retains both isolated genuine five-cold/twenty-warm phases,
desktop377 passes/9 original exclusions and mobile318 passes/66 original exclusions.
There are no failures/flakes/retries or new exclusions. All1339 current sources,
1222 predecessor sources and nine DATA bodies stay exact; all four ownership
closures and both actual ordinary worker waits pass without termination actions.

The subsequent guard71569 retains raw2/index durably, then exits1 on an unresolved
`tests.support` import before summary writes/compression/package. D227 preserves
that attempt and complete350,363,830-byte/9093-payload custody, all43 logs and all14
actual companions before recovery. CRC/hash/original identities and strict1106-ZIP,
five-manifest/2503-project verification pass. The retained receipt's inherited C13
scope-label typo has a separate explicit clarification; its bytes remain unchanged.

Architecture and scientific implementation assess the bounded recovery preparation
PASS. The identical guard10 runs in a fresh ignored sibling directory with exact
canonical recipe environment/eight unsets and unchanged candidate/terminal authority.
Old-context refusal and corrected current-root import/environment controls pass,
alongside54 guard controls. ActualSDK22611 exits0: summary11.464s and package32.514s
pass every original predicate. Those times concern evidence processing. All four
qualified package parts pass CRC/hash/recursive formats; compressed ordinary reports
match the preserved literal bytes. No selected source, recipe, method, library,
deadline, cap, retry, exclusion or host configuration changes.

The literal timing export retains all699 annotations and151 target misses.
Eight synthetic policy rows include four example misses and two intentionally
caught enforced failures. The691 workflow rows contain147 unenforced portable
target misses. Performance assessment confirms the classification and all literal
values, flags and comparison arithmetic. These counts are annotation rows, not
independent samples or failed tests; no strict-host or universal latency claim is
made. Original targets, historical misses, frozen Native10/five private consumers
and closed analyses remain preserved without replay or renewed qualification.

The [complete C14 checkpoint](../assets/entry-filters/c4-candidate14-qualification-checkpoint.json)
binds actual terminals, custody, summary, packages and timing export. Final outcome
and artifact review must obtain all seven assessments on the same R before push.
Normal PR review/merge, fresh exact-merged M3 full43 plus guarded closeout under its
canonical environment, immutable0.40.0 publication/full anonymous asset verification,
child reply/closure and safe owned cleanup remain required. Include all twelve
actual ordinary performance companions explicitly in release supplements; both
cold companions are already packaged. #163 still waits for verified #162 release,
then delivers its full accepted3990752d C0 scope before parent #11 closes.


### Exact merged qualification and published release — 2026-12-05

All seven final specialist agent assessments and the primary whole-diff review
pass exact R `96f3334ea81ab05321e652acc3c8ef81c6141e35`. Normal [PR #185](https://github.com/ManuelSe/Neistra/pull/185)
merge produces `9c1dfb1f9ea268d084b74fe5216f93afea72f5b9` with the identical tree.
Fresh M3 runs all43 commands successfully, including5,425 backend/3,185 frontend
and14 supervisor tests, complete readers, both isolated five-cold/twenty-warm
campaigns and the770 ordinary identities:695 passes/75 exact original exclusions,
zero failures/flakes/retries/new exclusions. Source1339, predecessor1222 and DATA9
remain exact; four positive closures and both ordinary worker waits pass.
Actual gateSDK79954 and identical guardSDK61703 finish exit0. Summary/package
closeout and all four package parts pass the original custody/format predicates.
All14 actual performance companions remain retained and twelve ordinary companions
are explicitly included in the main archive.

M3 retains all699 annotations/141 misses, classified as eight synthetic policy
rows/four example misses and691 workflow rows/137 unenforced portable misses.
C14 retains699/151 and691/147; these differences establish no speedup or strict-host
target attainment. Original targets, all historical misses and scientific limits
remain binding observations. Frozen Native10, five private consumers, closed
analyses and original/audited stores remain unchanged and unreplayed.

Immutable annotated `v0.40.0` object `35a07c50c53acf65ff0a73f91015c71795fd4f84`
peels to qualified M. Actual [release470641882](https://github.com/ManuelSe/Neistra/releases/tag/v0.40.0)
publishes at2026-12-05T21:18:08Z with the complete138-asset/8,669,408,482-byte union.
Every accepted draft ID, size and mandatory server digest matches its expected
source. Raw POST attempts/accepted records remain unchanged. Explicitly assessed
actual published GET binding objects preserve those identities; a separate actual
100/38-page inventory has distinct physical capture files. Strict published URL,
union and tag checks pass. Terminal readback receipts stay outside the closed
asset union; the immutable runtime tag is never advanced for documentation.

The first optional anonymous API inventory check refuses the exact canonical
numeric-repository Link before any asset body download. Preserve that failure.
A connected repository identity pin supports only the exact numeric alias for this
repository/release/next page/query. The narrow verifier correction preserves all
EOF/hash/format/published-URL predicates;29 earlier and four new controls pass,
and architecture independently assesses both the correction and actual published
provenance PASS. Fresh anonymousSDK47232 then terminates exit0: all138 assets
and8,669,408,482 bytes pass EOF/source SHA256,53 checksum bindings,52 strict ZIP
checks,32 strict top-level JSON checks and the one exact diagnostic exception.
The complete literal [receipt](../assets/entry-filters/c5-anonymous-public-readback.json)
has SHA256 `ab557cafe1ec76bc0affbdabc898fae0e9881c39e8e684da266809f117fa7e5a`.
No blanket nested-format-validity claim follows for the intentional negative.
Updated notes and fresh tag/release/two independent inventory captures pass final
metadata acceptance and preserve every verified body ID. No release asset changes.

The [merged publication checkpoint](../assets/entry-filters/c5-master3-publication-checkpoint.json)
records these actual results and the [final metadata receipt](../assets/entry-filters/c5-publication-final-metadata.json).
This technical checkpoint precedes normal outcome-document integration, the final
reply/closure and safe owned cleanup; consult the canonical final #162 reply. #163
retains its full3990752d C0 and waits for verified #162 delivery; parent #11 closes
only after integrated0.41.0 and all eight children. Exclusions and dependencies
remain unchanged.
