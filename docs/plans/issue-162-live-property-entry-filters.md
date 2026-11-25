# Issue 162 — Synchronized name search and reversible current-property filters

## Status and identity

- Status: **Authorized within agreed scope; not individually reviewed**.
- Repository: `ManuelSe/Neistra`; [child #162](https://github.com/ManuelSe/Neistra/issues/162), required by [parent #11](https://github.com/ManuelSe/Neistra/issues/11).
- Parent contract: [finite program, shared contracts and release gates](issue-11-ligand-information.md); it owns exclusions, dependency graph, shared state/API/scientific identity and program ledger. Do not duplicate or weaken those contracts here.
- Authorization: owner's 2026-11-16 explicit plan-and-deliver invocation for parent11 and all eight required children; includes normal checkpoints/push/PR/review/protectedmerge/verifiedrelease/reply/ownedcleanup without another finished-plan approval. No claim of individually reviewed wording.
- Native prerequisites: #159, #160. Current child open with no comments. No delivered behavior assumed.
- Initial intake base: `62623a169f4e27da259c40ba1e74b1935b7c7775`. Documentation refinement uses the freshly verified master `b038e4e6cdb30cf4a296ca4dcd218a7ab5ced881`; its released runtime remains 0.35.0. Reconcile the delivered prerequisite contracts before implementation and final integration.
- Branch: `feat/issue-162-live-property-entry-filters` in its owned child worktree. Parent Goal remains active throughout. Serial delivery remains #158 → #159 → #160 → #161 → #162 → #163; #161 is an integration predecessor, not an additional native issue dependency.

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
