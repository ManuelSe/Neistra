# Performance Qualification

Status: Neistra regression budgets, established for MolWeave v0.1.

Default test and merge gates execute every workflow on battery or AC without
enforcing reference-machine latency targets. Scientific outcomes, exact state,
request counts, bounded work/DOM/memory, cancellation and production resource
enforcement remain mandatory. Measurements must still be finite and nonnegative;
bounded readiness waits catch hangs. No power profile change is needed.

Set `NEISTRA_PERFORMANCE=1` to additionally enforce the original latency targets
below on a controlled reference host. `0` or an unset variable selects portable
correctness; any other value is an error. Browser report annotations retain each
measurement, original target, target result and whether it was enforced. Native
minimization evidence includes `performance_limits_enforced`. A portable pass is
not a claim that reference performance was qualified.

```bash
# Complete portable correctness gate, including real performance workflows.
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm e2e
.venv/bin/pytest

# Additional reference timing qualification; use stable hardware/resources,
# browser, native toolchain, power and thermal conditions, and no competing load.
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm e2e:performance
NEISTRA_PERFORMANCE=1 .venv/bin/pytest
```

This user-approved policy (D-148) supersedes historical requirements below to
enforce all timing budgets in every candidate/master run. Historical measurements
and thresholds remain reference evidence, not hardware-independent throughput
promises or recommended scientific system sizes. Production computation deadlines
and safety/resource ceilings are unchanged. Some native tests still require the
documented locked toolchain; portable does not mean replacing real chemistry.

## Local presentation (issue #97)

Presentation captures the existing molecular canvas rather than loading another
molecular scene. Output requests at most 30 frames per second; actual delivery
depends on the browser, source visibility, rendering load and hardware. There is
no independent high-resolution renderer or universal throughput guarantee.

The C3 native 1AON profile uses 58,870 atoms and three open/navigate/close cycles.
It observes one live source per owner, one unchanged main renderer, no child
molecular canvas, zero repeated normalized-structure reads and zero live tracks
after closure. Open-to-frame samples are 4,688/3,046/7,778ms and the longest main
task is 371ms on this run. These are portable measurements on pinned Chromium/
SwiftShader, not strict reference-host or hardware-GPU qualification and not a
measurement of total GPU memory. Exact records are in
[the profile](assets/detached-presentation/c3-presentation-resource-profile.json).

Pointer publication retains one latest value per 33ms scheduling interval; 1,000
queued unit-test movements yield one update. Inactivity/source retirement clears
the marker and pending work. Connection leases are separate from image activity:
stationary scenes do not force periodic native redraws. Existing scientific,
resource and reference timing policies remain unchanged. Complete candidate and
exact-master gates remain required; see the approved feature plan.

## Protein residue navigation (issue #94)

The [C2 profile](assets/protein-residue-hierarchy/c2-final2-performance.json)
uses10,000 synthetic observed residues/30,000 atoms in a loaded hidden entry, with
the existing unvirtualized atom property table unmounted. Desktop/mobile
expand-and-first selection213.6/161.5ms, endpoint focus81.6/55.0ms and complete
range674.7/624.8ms meet the5s operation bounds. Longest tasks220/196ms meet the
unchanged750ms bound. Mounted rows13/22 stay within24/33 viewport+overscan/focus
bounds; repeated normalized reads0/0. This qualifies hierarchy navigation and
canonical full membership, not general full-table throughput or protein chemistry.

Failed native gates exposed quadratic summary, reference-validation and closed
Edit eligibility scans. Immutable identity indexes and entry-local sets preserve
exact selection semantics while removing those paths. The diagnostic CDP profile
is not qualification; passing native runs disable profiling. Existing1STP,
scientific, movement and surface budgets remain separately required for release.

## Selection gestures (issue #90)

Issue #91 reuses those immutable membership indexes for canonical Residue targets.
Moving within one residue/component reuses its materialized target; unchanged
hover targets avoid loci conversion and marker updates. Hover performs no API
reads/writes, molecular serialization, jobs or surface recomputation. Native loci
comparison also precedes canonical materialization for repeated Atom/Chain/Structure
hits. Different-atom native hits in the same Chain/Structure target must leave
resolution/marker counters unchanged. These are work bounds, not a speedup claim.
Native hover qualification records exact marker/canonical state and unchanged-event counts.
Existing 1STP, movement, surface and minimization thresholds remain unchanged;
final candidate/exact-master evidence is tracked in the issue #91 feature plan.

Artifact-keyed immutable normalized/hierarchy objects own weak membership indexes.
Atoms/residues/components are indexed once; intervals use normalized residue order
within exact source component/chain identities. Viewer gestures reuse loaded
projections and do not introduce per-gesture normalized requests or serialization.
Canonical selection algebra materializes exact member references, including hidden
atoms, without depending on renderer visibility. These are implementation bounds,
not arbitrary-size throughput promises.

The complete candidate and exact merged-master suites must retain the existing
1STP1001-atom30s import/5s minor-interaction/750ms longest-task/zero-repeat-request
budgets, alongside unchanged movement/surface/minimization limits. Native gesture
qualification uses trusted input, exact references and camera equality. Read-only
raster/readiness helpers live only in test modules, absent from production output.
[Clean candidate measurements](assets/selection-gestures/c4-candidate-browser-summary.json):
1STP import/viewer1154ms, interactions3861ms, longest observed task652ms, zero
repeat requests. Every existing movement/surface/minimization budget passes.
[Exact released master](assets/selection-gestures/c4-merged-browser-summary.json):
import699ms, interactions4473ms, longest task655ms, zero repeat requests. All existing
budgets pass again; these are pinned-host results, not universal throughput claims.

## Selection-driven editing (issue #69)

Small-molecule chemistry is admitted only for bounded components (256heavy/
1,024resulting atoms). Membership uses one residue index, and only the component
enters RDKit. Six cached cap templates/seeded embeddings and six fixed torsions
bound fragment placement. Environment overlap checks use a spatial index rather
than a whole-complex pairwise distance array. These controls are not throughput
guarantees or proof of an optimized structure.

The panel reuses the artifact-keyed query and memoizes eligibility by immutable
projection/selection, avoiding camera-driven molecular rescans. Responses update
only the affected entry through existing topology patches; transient
`selection_after` avoids another structure fetch just to resolve new selection.
Normal opening, section browsing and display choices do not serialize molecules
into mutation requests. UI positioning observes layout only and coalesces work
to animation frames. C4 qualifies native prepared-complex H/new-atom picks with
zero section/remount reads and one affected-entry reload. A25,000-atom synthetic
context passes only3-/9-atom projections into RDKit, retaining unrelated atoms.
This is algorithmic scope evidence, not physical or throughput qualification.

Existing pinned movement budgets pass: first preview102.8/36.2ms, exact coordinate
Cancel9.8/14.4ms, longest tasks87/0ms (protein-fragment/bound-ligand). Surface
Cancel9.5ms/regeneration1034.6ms; gestures make zero molecular requests. The
representative-project interaction budget also passes unchanged. See
[C4 evidence](assets/molecular-editing/c4-verification.json) and
[movement measurements](assets/molecular-editing/c4-movement-performance.json).
Final candidate/exact-master release gates must repeat the complete budgets.

## Compact component navigation (issue #59)

The artifact-keyed membership index visits the normalized atom collection once,
then materializes actual component/category membership. Scroll and appearance
changes reuse it; current selection coverage uses one entry-local ID set.
The 10,000-component unit case verifies one atom-collection visit and complete
category operands, independent of how many rows are mounted.

The component pane uses fixed32px fine-pointer/44px coarse-pointer rows with eight
overscan rows on either side and at most two retained focus/Details rows. Native
tests bound rendered DOM by viewport rows plus16overscan plus2retained rows and
reach off-screen endpoints by keyboard. Every member remains selectable; virtual
window membership never defines scientific selection. Excluded entries cannot load a hierarchy.
Reuse and scrolling add no normalized requests. Full entry-list virtualization remains deferred.

Qualification uses 200 grouped entries with long names and actual normalized
10,000-component synthetic O-only waters, narrow widths, responsive remounts and
real browser zoom. These are navigation/caching/DOM regression cases, not realistic
solvent preparation, throughput promises, or larger molecular-size guarantees.
Existing movement, surface and molecular resource budgets retain their owners.
Exact evidence and limitations are recorded in the
[feature plan](plans/issue-59-compact-project-navigation.md).

## Viewer toolbar/navigation (issue #46)

The native movement benchmark now cycles camera/transform ownership six times
for each protein-fragment and bound-ligand case, preserving accepted coordinates
and camera between transitions. Actual orbit/pan/zoom and updated-plane movement
are separately qualified through the native toolbar UI. Established budgets are
unchanged; navigation makes no molecular requests.

C4 pinned Chromium/SwiftShader values: first preview **144.5 / 26.7 ms**, exact
coordinate Cancel **14.2 / 14.7 ms**, longest task **125 / 0 observed ms**. Each
40-frame burst renders first/latest only (two frames, one active update), with
exact restoration. Surface coordinate restoration **18.9 ms** and full geometry
regeneration **1074 ms** are reported separately. No profiler or competing build
ran during timing. [Raw evidence](assets/viewer-transform-toolbar/c4-performance.json).
Candidate and exact-merged gates must repeat these unchanged budgets; these are
host regression gates, not hardware-independent throughput guarantees.

## Interactive movement (issue #4)

`interactive-transform-performance.spec.ts` applies native preview patches on an
already presented ordinary RCSB 1STP scene: a three-atom protein fragment and the
16-atom bound biotin. First-preview response includes pose math, coordinate update
and transient cue completion. Exact Cancel timing observes restored native model
coordinates at update completion, independently of the later animation frame or
surface regeneration. The production queue receives a burst of 40 frames and must
render only the first and latest, with one active operation. The profile requires
zero normalized projection, transform-command or job requests during these previews.

| Measure | Budget | C4 fragment / biotin |
|---|---:|---:|
| Native preview response | `< 500 ms` | 91 / 30.5 ms |
| Exact native coordinate Cancel | `< 500 ms` | 16.2 / 19.2 ms |
| Longest movement main-thread task | `< 750 ms` | 75 / 0 observed ms |

[Raw C4 evidence](assets/interactive-selection-transform/c4-performance.json)
reports all values, frame counts and request assertions. Inherited surface
coordinates restore in 16 ms; full regeneration completes separately at 1,047.1 ms.
That regeneration time is not substituted for coordinate Cancel or hidden from
the report. Test-only coordinate observation and optional `MOVEMENT_CPU_PROFILE=1`
CDP diagnostics are absent from production imports; the passing timing run had no
profiler or competing build/qualification. D-079 records the mesh-cue correction
for an identified first-use shader stall; accepted budgets are unchanged.

The actual UI hidden multi-entry workflow separately asserts no normalized refetch
or job submission through multiple pointer gestures/steps before one explicit
Apply. These are pinned desktop Chromium/SwiftShader host regression gates, not
arbitrary-system-size, hardware-independent throughput or physical-phone promises.
Surface/pocket capacity qualification remains independent. Candidate and exact
merged release runs must recheck these gates.

## Representative Project

The profile uses official RCSB PDB `1STP`, a 1,001-atom streptavidin-biotin
complex with protein, ligand, and water components. Its immutable checksum and
scientific expectations are documented in `FIXTURES.md` and asserted before the
browser profile.

`tests/e2e/release-hardening.spec.ts` requires:

| Measure | Budget |
|---|---:|
| Upload, normalization, API commit, projection fetch, and nonblank viewer readiness | `< 30 s` |
| Entry selection, zoom in/out, reset, and representation change after load | `< 5 s` total |
| Longest observed main-thread task during those minor interactions | `< 750 ms` |
| Repeated normalized-structure GETs during those minor interactions | `0` |

Each run attaches `performance-profile.json` with observed timings, longest
task, fixture, atom count, and request count. A canvas pixel assertion guards
against treating an empty WebGL surface as ready.

Run the profile with:

```bash
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright test \
  tests/e2e/release-hardening.spec.ts --project=chromium
```

## Architectural Controls

- Only visible entries request normalized projections; structure query data is
  cached by project, entry, and artifact ID.
- Opening an included entry hierarchy reuses that same artifact-keyed
  query. Repeated category/component actions do not refetch or serialize the
  normalized document; the dedicated browser workflow requires one total
  structure request before reload.
- Opening selection styling explicitly loads only selected entries whose
  artifact-keyed normalized data is missing. Repeated style applications reuse
  that query; the qualified workflow requires one structure request before
  reload and one after reload, with no per-style refetch.
- Component derivation performs linear identity/membership passes followed by
  deterministic bounded sorting. Category unions are built from individual
  memberships rather than duplicated full category atom arrays.
- Entry and category disclosures start collapsed. Water/solvent instance lists
  are absent from the DOM until explicitly expanded.
- Camera, selection, metadata, and representation interactions send compact
  state/command payloads, not complete normalized molecular JSON.
- One multi-entry style application sends one canonical selection command and
  increments the project revision once. The renderer performs one deterministic
  linear membership projection per affected loaded entry and rebuilds its
  disposable exact Mol* bundle components while restoring camera and selection.
- Hydrogen-mode changes update only viewer settings and rebuild each affected
  disposable Mol* entry projection while restoring camera and canonical
  selection. Repeated changes reuse the artifact-keyed normalized-structure
  query; the qualified protein/ligand workflow observes one structure request
  before reload rather than a request per toggle.
- Spatial selection runs in a browser worker.
- Mol* is a lazy production chunk and loads only when structures are present.
- Coordinate commands return affected atom spans; topology commands replace
  disposable viewer projections from authoritative artifacts.
- At 250,000 atoms, surfaces degrade to lines and dense atom/residue labels are
  suppressed with a visible reduced-detail notice. Imports above 1,000,000
  atoms are rejected by default.
- Import and export execute in cancellable child processes; jobs execute in a
  separate worker and spawned plugin child.

## Interpretation

The `1STP` gate detects startup, serialization, query invalidation, WebGL, and
main-thread regressions in an ordinary protein-ligand project. It does not
bound surface generation on very large structures, GPU memory, spatial-query
complexity, chemistry cleanup, force-field convergence, plugin runtime, or
network-mounted storage. Those operations expose loading/progress,
cancellation where applicable, limits, or documented degradation instead.
Selection-styling qualification proves query reuse and nonblank output for the
1,001-atom representative project and the compact hierarchy fixture. It does
not establish an incremental-rendering advantage or a new large-system
latency/GPU-memory budget; the existing 250,000-atom reduced-detail behavior
continues to apply while retaining exact selection assignments.
Polar-only hydrogen qualification detects request-cache and rebuild regressions
on compact explicit-connectivity fixtures. It establishes neither incremental
rendering nor a new latency, GPU-memory, or large-system budget. Neistra does
not silently fall back to atom-name or coordinate heuristics when projected
connectivity is absent; the existing reduced-detail threshold and WebGL limits
still apply.

## Historical v0.7.0 bounded selection surfaces (issue #30)

This extends the historical baseline above for the fixed `molecular-v1` fragment
profile. One browser worker runs per viewer, with preallocation admission at
20,000 effective atoms and four million padded grid cells. Extraction checks a
conservative mesh allocation bound before marching cubes (64 MiB per surface);
retained selection meshes are limited to 128 MiB per viewer. Calculation has a
30-second deadline. Failed or oversize targets retain membership and show labelled
lines. The inherited 250,000-atom parent-entry degradation still applies.

C4 production 1STP measurement, without competing builds/tests:

| Measure | Desktop Chromium | Pixel 7 emulation |
|---|---:|---:|
| Production surface ready (budget <10 s) | 727.2 ms | 490.1 ms |
| Longest observed surface main-thread task (budget <750 ms) | 385 ms | 129 ms |
| Worker cancellation qualification (budget <500 ms) | 21.7 ms | 20.7 ms |
| Summed browser-descendant RSS baseline → peak | 800,176 → 982,204 KiB | 768,936 → 876,160 KiB |

Both produce 91,194 vertices / 71,012 triangles, 567 atom-owner groups, a 3,405,576-byte
mesh and a 133,020,368-byte conservative working-allocation estimate. RSS samples
include browser processes and potentially duplicated shared pages; they are not
worker heap or GPU measurements. These bounds do not promise a browser/GPU memory
ceiling or latency across arbitrary hardware. The recorded measurements and
allocation evidence are [desktop](assets/selection-surfaces/c4-chromium.json) and
[mobile emulation](assets/selection-surfaces/c4-mobile-chromium.json).

Production tests verify geometry reuse across color changes, cancellation/retry,
coordinate-preview invalidation, per-entry failure isolation and disposal of every
worker. The actual palette Add/reset/selection-clear workflow issues zero additional
normalized-structure GETs before reload. C4 and final release commands/results are
recorded in the [feature plan](plans/issue-30-selection-surfaces.md).


## Qualified capacity — issue #38 C1

The current molecular-v1 resource policy is 100,000 effective atoms, 64 million
padded grid cells, 512 MiB mesh allocation, 1 GiB retained mesh output per viewer,
2 GiB accounted active calculation buffers and 120 seconds, with one worker.
The 250,000-atom parent reduced-detail policy is unchanged. Mesh-byte evidence now
includes the returned stable atom-ID mapping as well as vertices/normals/groups/
indices. Staged bounds include native lookup, extraction/grouping chunk rounding,
compaction and transfer copies (D-067); no resolution or science changes.

Host: Linux 6.17.0-119029-tuxedo, Ryzen 7 8845HS (8 cores/16 threads), 60 GiB RAM;
Playwright 1.55.0 / Chromium 140.0.7339.16, SwiftShader WebGL, desktop and Pixel 7
emulation. No competing test/build jobs were run. These are host qualifications,
not physical-phone guarantees. RSS sums browser descendants with possible shared-
page double counting and includes test inspection; it is separate from allocation
bounds and is not a JavaScript heap or GPU limit.

Complete imported entries, all components/H enabled; fixed native profile and
source coordinates unchanged. Synthetic-100k is the single artificial component
specified in FIXTURES, not a protein or chemical preparation. All cases assert
checksums, exact atom membership and coordinate mapping, rendered pixels, readiness
<120 s, longest surface task <750 ms, bounded output and disposal of every worker.

| Fixture / browser | Atoms | Ready ms | Longest task ms | Retained output bytes | Accounted working bytes | RSS baseline → peak KiB |
|---|---:|---:|---:|---:|---:|---:|
| 6vxx / chromium | 23,694 | 4332.6 | 187 | 85,392,860 | 606,979,788 | 650,752 → 1,352,056 |
| 6vxx / mobile-chromium | 23,694 | 3956.3 | 181 | 85,392,860 | 606,979,788 | 661,588 → 1,359,996 |
| 1aon / chromium | 58,870 | 9538.5 | 437 | 219,986,372 | 1,326,940,068 | 670,724 → 2,422,480 |
| 1aon / mobile-chromium | 58,870 | 8845.9 | 428 | 219,986,372 | 1,326,940,068 | 667,472 → 2,405,116 |
| synthetic-100k / chromium | 100,000 | 8459.2 | 168 | 49,639,320 | 381,667,584 | 716,008 → 3,361,424 |
| synthetic-100k / mobile-chromium | 100,000 | 8115.4 | 194 | 49,639,320 | 381,667,584 | 712,324 → 3,354,008 |

Raw measurements, grid dimensions and checksums: [capacity evidence](assets/selection-capacity/).
The unchanged 1STP <10-second readiness and <500 ms cancellation gates also pass
on both configurations; their raw files are in the same directory. Additional
production regressions cover camera, coordinate preview/commit/cancel, reuse,
per-entry failure, H filtering, exact fragments and palette persistence.

The initial mobile picking test checked before the native render-loop event;
it now waits for delivery after each real canvas click, preserving the canonical
atom assertion. The corrected focused rerun passes all eight cases; full command
and prior unchanged-workflow evidence are recorded in the feature plan. Initial
synthetic projection with 100,000 separate components timed out; this qualification
does not claim capacity for that unrelated component-count stress case.


## Full-protein pocket qualification — issue #36 C1

Same Linux/Chromium/SwiftShader and Pixel 7 emulation host as #38. Each pocket uses
the first protein atom as a captured seed, radius 5 Å, all classified protein
context and supplied protein H, even with atomic detail/H display hidden. It
computes the complete native surface before retaining centroid-near triangles.
No competing builds/tests ran during qualification.

| Fixture / browser | Protein context atoms | Ready ms | Longest task ms | Full → compact output bytes | Accounted working bytes | RSS baseline → peak KiB |
|---|---:|---:|---:|---:|---:|---:|
| 1aon / chromium | 58,674 | 13164.2 | 398 | 220,336,136 → 296,364 | 1,577,129,988 | 649,956 → 2,406,632 |
| 1aon / mobile-chromium | 58,674 | 13064.4 | 289 | 220,336,136 → 296,364 | 1,577,129,988 | 654,280 → 2,411,864 |
| 1stp / chromium | 901 | 936.4 | 396 | 3,452,740 → 65,268 | 27,904,624 | 563,276 → 917,296 |
| 1stp / mobile-chromium | 901 | 623.0 | 207 | 3,452,740 → 65,268 | 27,904,624 | 556,988 → 841,100 |
| supplied-h / chromium | 4 | 424.6 | 300 | 30,252 → 24,776 | 2,522,564 | 651,080 → 898,856 |
| supplied-h / mobile-chromium | 4 | 235.0 | 130 | 30,252 → 24,776 | 2,522,564 | 669,912 → 828,264 |

All required readiness (<10 s for 1STP, <120 s larger cases), main-thread (<750 ms),
working/retained bounds and one-worker limits pass. Native Pocket cancellation on
small fixtures takes 2.5–3.9 ms, below 500 ms, without cancelling the Fragment
channel; retry restores the pocket. Tests compare every triangle against a separate
full-context reference, preserve native normals/ownership, and exercise color
reuse, hiding, isolation, empty results, coexistence and real pixel-targeted picks.
Only compact geometry and the receptor identity mapping are retained; isolation
index allocation is reserved within the combined 1 GiB retained budget.

RSS includes the independent reference calculation and subsequent display
lifecycle, and can count shared pages repeatedly. It is distinct from accounted
calculation buffers, not a browser/GPU heap bound or physical-phone guarantee.
Raw evidence and actual native captures: [pocket assets](assets/pocket-surfaces/).
The complete fragment/capacity regression command passes 21 browser cases with
one intentional layout skip; exact commands and review are in the feature plan.

### Pocket saved-workflow qualification (C3)

The C3 native rerun again qualifies the complete 58,674-atom 1AON protein context,
including supplied protein H where present, before cropping. Desktop/mobile
readiness is 13.631/13.026 s; the full 220,336,136-byte mesh becomes a
296,364-byte patch. 1STP readiness is 922.8/593.0 ms (901 protein atoms);
its full 3,452,740-byte mesh becomes 65,268 bytes. The supplied-H fixture preserves
all four protein atoms and produces a 24,776-byte patch.

Largest observed steady surface task: 400 ms; tested native cancellation:
2.3–3.4 ms. Both channels retain one worker and respect combined allocation bounds.
Peak summed descendant RSS is 2,451,060 KiB including independent reference
calculation and display lifecycle; shared pages may be counted repeatedly. This is
not a measured worker heap ceiling or a physical-phone guarantee. Full evidence:
[qualification JSON](assets/pocket-surfaces/c3-native-qualification.json).

Earlier application tests checked hidden-seed input loading. D-278 now requires
suspension until reinclusion. The other checks cover style-only projection reuse, exact camera/selection during dependent
coordinate preview/cancel/commit, and prevention of duplicate invalidation for an
already-applied commit. A final UI-only receptor-default correction is independently
rechecked by component/workflow/real-zoom tests; it does not change this native
geometry or resource evidence.

## Molecular interactions (issue #49)

Pinned 1STP plus an explicitly typed 9-atom ethanol aligned to the BTN centroid
contains 1,010 atoms. This synthetic alignment makes no binding claim. Host gates
require first analysis-to-overlay <5 s, cached toggle <500 ms and longest main-thread
task <750 ms. Final C4 desktop: 2337 ms / 178.5 ms / 0 ms observed; Pixel 7 emulation: 2416 ms / 152.5 ms / 0 ms observed. Each uses one 279-byte identity request, zero structure GETs and 79 shown clash records. [Raw evidence/host/checksums](assets/molecular-interactions/).
No profiler or competing build ran during these timing windows. Budgets are host
regression gates, not physical-phone or arbitrary-size throughput promises.

Analysis limits are 100,000 atoms, 1 million spatial candidate admissions, 20,000 records
and 30 s wall time, with one active child/API process. Limit failure returns no complete
result. Cached switches filter records; camera/selection/theme/styles send no new
chemistry request. Reuse requires an exact match on included inputs under D-278.
Existing viewer/surface budgets remain binding and repeat in the release gate.

Final C5 candidate and exact merged complete browser gates repeat these budgets.
On exact releasedbf29b9a, desktop/mobile first2395/2019ms, cached166/157ms,
longest recorded task0/0ms; each one279-byte request, zero structureGETs,79records.
[Final desktop](assets/molecular-interactions/c5-merged-desktop-performance.json) /
[mobile](assets/molecular-interactions/c5-merged-mobile-performance.json) evidence
is separate from C4/candidate observations. Existing native movement/navigation/
surface/capacity budgets pass in both complete release runs.

## Issue #55 interaction correction

Native overlay geometry reuses attached buffer cells and explicitly bounds active
groups, retaining batched nonpickable rendering. All six cached type/scope
choices avoid new molecular requests. C3 repeats the pinned1010-atom fixture
budgets (first analysis/display<5s, cached toggle<500ms, longest task<750ms; one
279-byte analysis request and zero additional structure GETs). Measured desktop/
Pixel7 values are in [evidence](assets/interaction-corrections/c3-verification.json).
Scientific fixtures and projection/pixel inspection remain test-only.


## Independent surface objects (issue #57)

C4 repeats the existing scientific, capacity and movement budgets with multiple
independent objects. The actual worker queue admits one calculation at a time and
materializes inputs only at admission. Appearance rebuilds retain valid scientific
snapshots; cancelling a queued object never extracts its inputs. A gated native
four-object regression observes one extraction while blocked, three after one
queued cancellation, maximum one worker, and all remaining objects ready.

Pinned Chromium/SwiftShader ready times (desktop / Pixel 7 emulation): 6VXX
23,694 atoms 4.225 / 4.074 s; 1AON 58,870 atoms 9.834 / 9.264 s; synthetic
100,000 atoms 8.557 / 8.214 s. Longest tasks respectively225/231,548/534 and
158/189 ms. Worker mesh/working bytes respectively85,392,860/606,979,788;
219,986,372/1,326,940,068;49,639,320/381,667,584. All readiness and main-thread
budgets pass. Summed Linux descendant RSS reaches3,437,848 KiB; shared pages can
be counted more than once. Neither this observation nor the2GiB calculation and
1GiB retained-mesh bounds promises a browser or GPU memory cap.

Fragment/bound-ligand first movement preview86.2/23 ms, coordinate preview77/12.7 ms,
cancel14.1/16.3 ms; surface cancellation7.8 ms and separate regeneration1026.5 ms.
Appearance edits perform no field recomputation or normalized refetch. Native entry
mesh uses Mol* line geometry and actual canvas pixels without another worker field.
See [C4 evidence](assets/surface-objects/c4-verification.json) for exact commands,
raw data, resolved diagnostics and environment limits. Candidate and merged release
gates remain separate evidence; these measurements do not qualify physical devices,
other browsers or hardware GPUs.

## Direct molecular modeling (issue #74)

Direct atom/bond changes operate on normalized records. Placement embeds only a
fixed small template; parent clash ranking uses a spatial tree, without a whole-
protein RDKit conversion or an N-by-N matrix. A synthetic25,000-atom domain case
asserts retained records/coordinates and forbids parent helper conversion; it is
a scope regression, not a throughput benchmark. The configured1,000,000-atom entry
limit is a resource bound, not a responsive-size guarantee.

The existing pinned1STP movement profile now runs both the original1,001 atoms and
a1,002-atom authored draft with the native bond decorator active. Both retain the
existing <500ms first-preview/cancel, <750ms longest-task, one-active-update and
40-submitted/two-rendered-frame budgets. Surface regeneration remains measured
separately. C4 evidence records actual observations; complete candidate/merged gates
repeat the existing surface/capacity/navigation/interaction budgets unchanged.

[C4 native profiles](assets/direct-modeling/c4-performance-profiles.json) and
[source-bound commands](assets/direct-modeling/c4-verification.json) retain exact
observations and host limits. Final broad gate99passes/13intentional skips;
no timing budget was changed. Final-version complete gates remain C5.

## Hydrogen building bounds (issue #77)

Synchronous H building admits at most4096 target sites,4096 new H and16384 generated
H coordinate rows across conformers. Complete chemical perception contexts are
limited to1024 atoms and16384 analyzed atoms across count/stereo stages. Temporary
analysis H share the coordinate budget; stereo can remain unresolved with a warning
while supported literal additions are retained. Details cap at200, with full reason
counts and explicit truncation. Whole-site skipping is deterministic by canonical ID.

Request-scoped canonical adjacency, coordinate-array caching and one retained
batch contact index per conformer avoid repeated whole-entry conversions/scans. No
quadratic distance matrix, whole-protein conversion or persistent model cache is
introduced. `test_hydrogen_qualification.py` qualifies real4097-site truncation,
900-site/five-conformer coordinate admission, context limits, combined stage budgets,
index/array reuse, numerical precision and exact retained coordinates. Existing
viewer/surface/interaction/movement capacity budgets remain unchanged and must
pass the complete release gate. These are supported bounds, not universal latency
or hardware-performance claims.

Generation admission charges failed sites too, including a reserved complete set
of conformer rows. Repeated stereo assessments count atom visits per conformer.
Oversized component closure and incident pi-bond summaries avoid repeated graph
walks around shared/high-degree context. Adversarial tests prove these work bounds;
budget refusal does not allocate IDs or discard an already successful direct edit.


## Local bond-H reconciliation bounds (issue #81)

The destructive policy admits at most two endpoint sites. It shares the4096 H
operation/16384 coordinate-row ceilings, counting removals/movements, failed work
and all conformers. Chemistry contexts cap at1024 atoms and16384 analyzed visits;
reports cap at200 detailed diagnostics with full reason counts. Request-scoped
adjacency/coordinate and combined contact indices avoid whole-protein chemistry
conversion, repeated original parsing or quadratic pair matrices.

The fixed1STP-plus-butane qualification has1015 atoms; its latest C4 profile is
0.075089s and3542670 Python-traced peak bytes, with only12 atoms in chemistry
conversion. Native allocator memory is excluded. The pinned-host regression budget
is5s/64MiB, not a responsive-size or physical-device guarantee. Exact protein and
unrelated rows remain invariant. See [source-bound C4 evidence](assets/hydrogen-reconciliation/c4-gate.json).

The [clean final0.19 candidate gate](assets/hydrogen-reconciliation/c5-candidate-gate.json)
repeats the complete native surface/capacity/movement/navigation/interaction suite
without changing existing budgets. All native assertions pass; raw profile records
are retained in [candidate profiles](assets/hydrogen-reconciliation/c5-candidate-native-profiles.json).
Exact merged-master qualification repeats before release.

The [exact released0.19 master](assets/hydrogen-reconciliation/c6-merged-gate.json)
repeats the full native suite with unchanged budgets and zero failures/flakes/retries.
[Native data files](assets/hydrogen-reconciliation/c6-merged-native-profiles.json)
retain18 capacity/production/movement/interaction records, separate from a claim
of18 timing profiles. These are pinned-host regression measurements, not physical
validation or a new portable capacity guarantee.


## Selection minimization (issue #82, C5)

[Source-bound gate](assets/minimization/c5-gate.json) and
[worker measurements](assets/minimization/c5-performance-summary.json) retain exact
commands/environment and samples. Maxima across focused and full Python runs:

| Case | Atoms | Setup, s | Optimization + publication, s | Aggregate RSS, MiB |
|---|---:|---:|---:|---:|
| ligand | 9 | 1.278 | 0.177 | 549.4 |
| prepared-1stp | 2,304 | 5.818 | 1.263 | 573.0 |
| large-assembly | 18,208 | 7.411 | 10.059 | 776.0 |

Real-SQM cancellation settles in at most0.198s.
The120s setup/60s optimization/2GiB/5s bounds pass. Setup uses fresh calculation
processes/parameters with ordinary OS cache. The20ms RSS sum includes the API/test/
coordinator and live descendants, excluding browser/OS memory. These are pinned-host
measurements, not cross-hardware guarantees or cold installation timing.

Native prepared PDB/MOL uploads, explicit complete context, real jobs, preview and
Discard pass for2,304 and18,208 atoms. Trusted-event-to-queue/geometry/frame preview/
Discard remain below500ms and longest tasks below750ms. Automation/JSON-transfer
latency stays separate and visible in the native-performance JSON; no threshold
was relaxed. Existing original/authored movement performance assertions remain
unchanged and passing, with retained movement JSON. One bounded capture request,
32 selected ligand rows, exact context membership and unchanged canonical
revision/artifacts are asserted. No dense browser/Python all-pairs allocation.

The full159-residue fixture preserves901 observed heavy rows and explicitly models
missing termini/H, including disclosed generated stereochemistry repair. Neutral
CCD biotin is an explicit benchmark microstate. Eight translated full chains form
an operational capacity case, not a biological oligomer or validated binding pose.
See [fixture provenance](../tests/fixtures/minimization/README.md) and D-112.


## Quiet quick execution (issue #93)

Ctrl+M deliberately opens no minimization panel or extra progress display. The
quick performance witness therefore observes trusted-key command acceptance
through the existing transient store, and separately requires committed canonical
coordinate changes, owning-session completion and the native sync/paint queue.
It never mutates production state or replaces solver/renderer behavior.

`commandAcceptedMs` (≤100ms) is input-to-command acceptance, not the earlier
panel-render feedback metric; the two values are not a speedup comparison. Keep
cold canonical publication/paint≤2s for the small molecule and≤5s for the32-atom
pocket including18k scenes, first genuine frame≤1s on sufficiently long runs,
explicit Cancel restoration≤500ms, and existing750ms longest-task limits. No
algorithm, physics, context, iteration/time/resource limit or threshold is relaxed.
Complete candidate and exact-master evidence remains required by the issue #93
plan; checkpoint/preflight results do not qualify a release.


### Issue #94 final-version candidate

The [complete candidate gate](assets/protein-residue-hierarchy/c3-candidate3-gate.json)
and [numeric summary](assets/protein-residue-hierarchy/c3-candidate3-summary.json)
pass unchanged budgets. In the explicit loaded-hidden-entry / unmounted-property-
table navigation context, 10,000 residues / 30,000 atoms give desktop/mobile
full-range 608.2/573.6 ms, longest tasks 195/183 ms, 13/22 mounted rows within
24/33 bounds and zero repeated reads. This does not qualify the unvirtualized
property table. Existing representative 1STP interactions take 4,489 ms, longest
task 575 ms, zero refetches. Cold quick native small/pocket/18k paint takes
0.927/2.049/3.608 s; first actual frame 685.3 ms and Cancel 52.8 ms.

Battery timing failures reproduce on the unchanged tagged v0.24.1 baseline and
candidate. After the user connects AC, both pass unchanged focused repeats and
the complete candidate passes; all 249 power samples report AC online. Exact
[comparison](assets/protein-residue-hierarchy/c3-responsiveness-environment.json)
and failures are retained. No host setting, fixture, assertion or limit is changed
by the agent; no isolated causal claim or cross-environment speedup is made.
Exact merged-runtime qualification remains required before publication.


### Issue #94 exact released runtime — v0.25.0

The [complete exact-master gate](assets/protein-residue-hierarchy/c4-merged2-gate.json)
and [summary](assets/protein-residue-hierarchy/c4-merged2-summary.json) qualify
`2adeaac973a6047ee537fd8c639f3b3e18d216b0`, published stable v0.25.0. In the same
explicit navigation context, full 10,000-residue / 30,000-atom ranges take
604.4/586.3 ms desktop/mobile, longest tasks 199/185 ms, 13/22 mounted rows within
24/33 bounds and zero repeated reads. The loaded entry is hidden and the property
table unmounted; general full-table scalability remains unqualified. Standard
1STP interactions take 3,763 ms, longest task 642 ms, zero refetches. Native cold
small/pocket/18k paint is 0.874/2.076/3.597 s, first actual frame 709.3 ms and
Cancel 53.6 ms. All original budgets pass. All 251 merged power samples report
AC online. Both complete phases match all 571 source identities; no environment
speedup or isolated power-causality claim is made.

[Report provenance](assets/protein-residue-hierarchy/c4-report-tool.json) retains
byte-exact qualified C3 report source restoring the real previous-release
exclusion-baseline filename. It audits the already-completed merged gate without
changing any command, outcome, exclusion assertion, runtime/test byte or budget.
The documentation audit persists that correction and checks the actual baseline
path and executed-report hash; the runtime tag remains fixed.

## Workspace protein sequences (issue #95)

C2 uses an already-loaded **visible**10,000-residue/30,000-atom synthetic protein,
with the unrelated unvirtualized atom property table unmounted. Complete
endpoint navigation/range selection takes2033/1893ms desktop/mobile, longest
tasks384/315ms, mounted 20/15 residue tiles within 29/24 bounds, repeated normalized
reads 0/0. A24-chain case also verifies bounded vertical DOM. These retain the
5s operation and750ms longest-task budgets; they qualify navigation, not realistic
protein chemistry or universal throughput. [Exact context and counts](assets/workspace-sequence-viewer/c2-final2-summary.json)
and the feature plan retain evidence.

Immutable membership/display indexes avoid all-atom scans per residue or minor
selection/camera update. Horizontal windows use eight-item overscan per side plus
one retained focus; vertical windows use four rows per side plus one retained
focus row. Virtualization never limits canonical selection operands. Existing
1STP/movement/surface/minimization budgets remain unchanged and separately required
by the complete final candidate and exact-master release gates.

The clean [final 0.26.0 candidate](assets/workspace-sequence-viewer/c3-candidate4-summary.json)
repeats the visible profile:2050/2162ms desktop/mobile, longest 281/383ms,
mounted 20/15 within 29/24 bounds, zero repeated reads and unmounted property table.
The many-chain case and every existing native budget pass. Native cold small/
pocket/18k paint is 1.282/2.095/3.609s, first frame 708ms, Cancel 73.8ms; original
2/5/5s,1s,500ms and750ms limits remain. All 252 power samples retain AC online;
no host setting or performance assertion changes. The [exact merged-master summary](assets/workspace-sequence-viewer/c4-merged1-summary.json)
repeats the visible profile:2071/2095ms, longest 332/386ms, mounted 20/15 within 29/24,
zero refetches and unmounted property table. Native cold small/pocket/18k
0.949/2.114/3.879s, first frame 664.5ms, Cancel 58.1ms and every original budget pass.
All 253 merged power samples retain AC online. These are regression measurements,
not a host-causality or scientific-throughput claim.


## Portable gate qualification — PR #126

[Evidence](assets/portable-test-gates/README.md) records the full fixed-source
suite and one unchanged replay resolving a Vite reconnect/document reload during
a successful native calculation. Coverage is348 unique browser passes with 62
documented exclusions;1,261 Python (no skips), 370 frontend and12 supervisor/policy
cases pass. Both actual v0.26.0/current readers pass. Original source identities
match and no timing/battery exclusion is added by the amendment.

Power was sampled, not controlled: 467 discharging samples precede a 216s gap and
later AC/charging. The run is not described as entirely on battery. All 117 browser
measurements are retained; strict reference-host throughput is not claimed.
The failed full invocation and successful exact-case replay remain separate in
raw records; complete unique coverage is not mislabeled as a clean invocation.

## Issue #137 measured quick-discovery indexing

[C5 evidence](assets/authoritative-minimization/c5-summary.json) compares corrected
C4 `80adf97` with assembly-owned immutable indexes and exact count-only discovery.
The [recipe](assets/authoritative-minimization/c5-comparison-recipe.json) runs one
cold and five warm direct-plugin executions per profile, sequentially with the
same script, locked libraries, inputs, parameters and single-thread settings.

| Captured atoms | Baseline warm median | Indexed warm median | Local modeled canonical atoms |
| --- | ---: | ---: | ---: |
| 18 | 13.793 ms | 13.749 ms | 18 |
| 2,304 | 590.656 ms | 414.043 ms | 759 |
| 18,208 | 861.735 ms | 569.399 ms | 759 |

The small result is unchanged within noise. Pocket/18k results measure direct
plugin CPU work including input decoding, assembly, optimization and serialization;
they exclude worker spawn, database/API, browser and artifact-store publication.
They do not establish an overall application speedup. Cold stages, warm ranges,
cProfile, RSS and tracked allocation remain available in the full profile records.

All three full timing-free scientific documents are byte-identical, including
temporary coordinates/bonds/references, fields, provenance, proposals, objectives,
reported maximum gradients and termination. Inputs/parameters/toolchain hashes and iteration/
evaluation counts match; no cooperative-budget stop affects the comparison.

Retained indexes cost memory: tracked peak is 15.781→16.568 MB for the pocket and
72.167→78.221 MB for 18k (decimal MB); RSS also increases. No whole-job memory
reduction is claimed. A separate bounded 64-center/4,096-row dense-query witness
retains the exact 262,144-neighbor count while reducing tracked query allocation
from 2,491,568 to 165,040 bytes. This allocation witness is separate from CPU and
application latency measurements.

Retained source indexes scale with the captured scene, including atoms outside
the eventual local model. The 20,000-atom model limit bounds modeled local atoms,
not the captured scene or its indexes. Existing job RSS and deadline limits remain
in force; these measurements do not establish a lower whole-job memory bound.

Nineteen independent discovery/lifetime/order cases cover exact 6/7/8 angstrom
and adjacent-float boundaries, reordered/sparse IDs, moving centers, closure and
protein barriers, induced missing bridges, empty entries, rebuild replacement and
interpreted-order readthrough. Existing native small/pocket/18k publication, live
preview/Cancel, graph and actual zoom workflows pass under portable correctness.
No production deadline, resource cap or timing threshold changes; D-148's strict
reference-host timing remains separate. Both complete candidate/master gates now
pass portable correctness; [exact-master evidence](assets/authoritative-minimization/c8-merged4-summary.json)
retains the unchanged limits and qualification scope.

## Combined whole-entry calculation — issue #140 C2

Entry, fragment and pocket surfaces now share the bounded serial worker. Entry
admission is fewer than 250,000 effective atoms, while fragments and pockets
remain limited to 100,000. The normalized-parent 250,000-atom reduced-detail rule
still applies before lazy extraction. All kinds retain the fixed 0.5 Å grid,
1.4 Å probe, 36 probe positions and existing independent cell, mesh, retained,
working-buffer and deadline limits. Admission does not guarantee every eligible
shape will fit the other limits. No adaptive coarsening is used.

Canonical calculation order makes geometry independent of component partitioning.
The display adapter validates exact identity and accounts for ownership remapping
alongside mesh-line and pocket-isolation buffers. Cached geometry remains immutable;
Ready follows installation of the current representation. Cancellation terminates
entry workers too, and obsolete upload results cannot acknowledge readiness.
Specific native capacity results are recorded in the issue plan and evidence;
these policies are neither a total browser/GPU memory bound nor a strict timing
certification on an uncontrolled host. Historical qualifications above retain
their original profiles and scope.

## Interaction display work and geometry admission (issue #152)

Unchanged camera, panel and native-status renders reuse an application-owned
visibility projection containing only entry identity, normalized structure,
hierarchy and effective settings. Wrapper-only atom-ID/pocket/projection objects
do not invalidate filtering. Molecular identity, visibility, target/scope/type,
isolation, readiness, appearance and preview changes retain their required
invalidation behavior. Scientific result caching and native hydrogen filtering
remain independent. Source-bound baseline/candidate work counts and observations
are recorded in the [C3 checkpoint](assets/interaction-inspection/c3-checkpoint.json); they are not strict-host timing
or causal application-speedup claims.

Interaction geometry has a separate atomic admission ceiling of 500,000
conservatively estimated line segments. Preflight scans the complete drawable
batch before native builders touch previous buffers. An extra pattern cycle
reserves repeated-addition rounding at dash boundaries; this is an upper estimate,
not an exact emitted-segment counter. Over-budget requests fail explicitly and
retain scientific contacts/details/Select. Smaller cached displays can recover.

The pinned builder's raw arrays require 168 bytes per segment, or 84,000,000 bytes
(80.1 MiB) at the ceiling. A descriptive old/staging/GPU coexistence estimate is
approximately 392 MB of payload before JavaScript, metadata and driver overhead;
it is not a measured browser-heap guarantee. No ceiling-sized geometry allocation
is inferred from estimator tests. The API's 20,000-record bound alone cannot bound
marker length or drawing work, particularly for nearest-site classified charge
groups whose centers are far apart. D-148 timing policy and all existing backend
limits remain unchanged.

## Selected physicochemical profiles — focused 0.38.0 preparation

A separate source-bound campaign at `3926426e` passes 32 records on each of desktop
and 320×700 mobile Chromium. It preserves the inherited property and bulk workloads.
Five genuinely missing-coverage first selections and twenty matching-cache switches
per browser use current source/provenance and independent numerical oracles. Warm
switches create no jobs, consumer allocations or demands. Observer/setup waits and
post-READY scientific checks are outside trigger-to-result intervals; deliberate
presenter reopening is separately reported.

| Browser | Cold median / p95 / max (ms, n=5) | Warm median / p95 / max (ms, n=20) |
| --- | --- | --- |
| Desktop | 909.8 / 941.3 / 941.3 | 73.15 / 83.7 / 85.8 |
| Mobile | 888.6 / 905 / 905 | 56.3 / 63.1 / 64.3 |

Four desktop portable target misses remain: automatic edit readiness 2141.4 ms
(target 2000), Redo feedback 109.6 ms, and Undo/Redo retirement 199.5/199.3 ms
(targets 100). Mobile hidden retirement is null, not a pass. Feedback records its
visible native-control/status basis separately from numerical readiness. All exact
identity, bounded work/retention, cleanup and original-source checks pass.

These instrumented observations are not strict-host certification or evidence of
a speedup. Discrete worker samples do not establish simultaneous totals or browser/
GPU peak memory. The complete current and actual-merge gates, including inherited
bulk qualification, remain required. See the [focused checkpoint](assets/ligand-profiles/c3-profile-native3-checkpoint.json).

### Complete 0.38.0 candidate4 — portable observations

The fresh 43-command candidate at `da6dc220` passes 4,138 Python / zero skips,
1,875 frontend, 14 supervisor and 585 native cases, with exactly 75 released exclusions
across 660 inventoried cases. Sources 1,183 current / 1,133 preceding and DATA3 stay fixed.
Ten completed external case trees retain 744 original bodies/86,160,126 bytes;
the complete owned store/trace and 136 closed raw pairs are retained separately.

| Profile metric (ms) | Desktop | Mobile320 |
| --- | --- | --- |
| Genuine cold median / p95 / max, n=5 | 920.8 / 973.1 / 973.1 | 939.6 / 971.1 / 971.1 |
| Warm median / p95 / max, n=20 | 88.2 / 98.6 / 102.3 | 119.15 / 131.8 / 131.9 |
| Edit / Undo / Redo automatic READY | 2218 / 1120.2 / 1121 | 3483.3 / 2404.1 / 2481.7 |
| Metadata Retry feedback | 92.1 | 130.7 |

All 40 warm switches create zero requests, allocations, demands or jobs. The 31
profile target misses comprise 7 desktop and 24 mobile, including mobile Retry.
Historical native3's four misses remain separate. Mobile later-presenter readiness
is 4786.7/4108.5/4157.2ms; it is not automatic numerical latency. Hidden retirement
remains null. Observable desktop Undo/Redo retirement is 211.6/213.5ms; Edit is hidden.

| Inherited workload (ms) | Desktop | Mobile |
| --- | --- | --- |
| Twenty edits automatic READY median / p95 / max | 2188.8 / 2238.9 / 2267 | 3577.95 / 3674.7 / 3696.6 |
| Matching-cache presentation median / p95 / max | 62.2 / 88 / 88.5 | 127.7 / 132.1 / 135.1 |
| Repeated 1,000 active READY | 7140.3 | 5563 |
| Distinct 1,000 active READY | 7043 | 7929 |
| Accepted-demand cancellation feedback | 15.3 | 13.2 |

All 40 paired edits match independent numerical/source expectations; warm Undo adds
zero jobs. Each bulk case reaches 1,000 READY with 1 / 1,000 distinct qualified hashes.
The frozen unoptimized active specimen has 43 heavy atoms. Ordinary jobs encounter
one productive derived turn before claim. Active admission encounters zero productive
bulk fairness turns on desktop and one permitted turn on mobile. These workloads
do not establish universal 1,000-entry capacity.

The inherited property cases have 120 target misses (113 paired, 7 bulk). Of 580
test-level annotations, 155 are outside target: 31 profile,120 inherited property
and 4 deliberate policy examples. All 151 actual workflow misses are unenforced.
Cancellation qualifies consumer feedback/late-response rejection, not sole-worker
termination latency. Maximum simultaneous property jobs is 1; observed retained
maxima remain within ceilings: 1,105 content records, 2,126 proofs, 32 executions,
11 consumer records and2,145,595 content bytes. Retained is not live demand.

These are D-148 portable measurements with substantial misses, not strict-host
certification or a speedup. Later resource samples include earlier cache contents.
Profile case maps cover 940 files; the complete gate covers 1,183. Sampled RSS does
not establish simultaneous totals or GPU peaks. Actual-merged qualification and
complete candidate/merged companion publication remain required.

### Corrected complete 0.38.0 candidate5 — portable observations

Fresh `98a0676d` completes all 43 commands: 4,157 Python / zero skips, 1,879 frontend,
14 supervisor and 585 browser passes plus exactly 75 released exclusions. These
observations replace no historical record and do not qualify failed merged master1.
The [independent report](assets/ligand-profiles/c4-candidate5-records/performance-report.md)
binds all ten native reports to their unique external originals, eight native worker
attachments, 744 case bodies and 815 observed current source bodies.

| Profile metric (ms) | Desktop | Mobile320 |
| --- | --- | --- |
| Numerical-cold median / p95 / max, n=5 | 930.6 / 985 / 985 | 861.7 / 967.7 / 967.7 |
| Warm median / p95 / max, n=20 | 88.8 / 98.6 / 104.6 | 119.35 / 124.7 / 124.8 |
| Edit / Undo / Redo automatic READY | 2184.5 / 1098.8 / 1122.4 | 3467.8 / 2410.4 / 2484.7 |
| Repeated 1,000-entry active READY | 7084.5 | 4777.1 |
| Distinct 1,000-entry active READY | 7072.7 | 6912.7 |
| Consumer cancellation feedback | 20.3 | 7.8 |

The campaign did not enable the REQUIRE_COLD option; actual missing coverage before
each first selection independently establishes all five numerical-cold subjects per
browser. All forty warm switches add zero jobs, allocations or demands. Automatic
READY is distinct from later presenter reopening; hidden retirement remains null.
Each inherited bulk case reaches 1,000 READY, with one or 1,000 distinct qualified
inputs respectively; the active frozen specimen has 43 heavy atoms. Cancellation
qualifies consumer feedback and late-response rejection, not worker termination.

There are 30 profile misses (7 desktop / 23 mobile), 119 inherited-property misses
(64 / 55), and one other workflow miss: 18k-atom minimization discard at 501.4ms
against <500ms. The 150 workflow misses remain separate from four deliberate policy
examples; all annotations together contain 154 misses. D-148 portable timing targets
remain unenforced. No speedup, strict-host, physical-device or universal-capacity
claim follows. Parent/child RSS samples are separate, not simultaneous totals;
complete browser/GPU peaks remain unavailable. Actual-merged qualification and
anonymous verification of complete release evidence remain required.

## Trajectory feasibility (#244)

This is a development benchmark, before production playback. The
[measurements](assets/trajectory/feasibility.json) cover Linux on a Ryzen 7
8845HS, Radeon 780M, Mesa 26.1.6, local NVMe, AC connected, Chromium
140.0.7339.16 with ANGLE OpenGL and a 1080×720 viewport. The desktop was
shared. D-148 portable correctness and separate controlled timing still apply.

### Rendering before decoding

Replicate the 1STP fixture on a 60 Å grid. Perturb each particle's x by
0.3 sin(0.35 frame + 0.01 particle) Å. These are synthetic nonrigid motions.
The small and medium cases hide water and use protein cartoon and ligand
sticks. The larger cases request lines for every particle. Rotate and zoom
during updates. Compare the existing coordinate-edit route to direct typed
coordinate updates reusing the mapping, both rebuilding dependent geometry.

Initial run with two warmups and 12 measured draws per row. The FPS pair is
existing / targeted. Remaining columns describe the targeted path in ms.

| Total | Visible | Draws/s | Frame p50 / p95 | Cached seek p95 | Stop settlement |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 6,006 | 5,502 | 48.0 / 52.4 | 18.8 / 23.1 | 16.1 | 16.5 |
| 60,060 | 55,020 | 9.1 / 10.4 | 95.4 / 104.7 | 96.7 | 91.9 |
| 100,100 | 100,100 | 7.1 / 8.6 | 115.8 / 124.5 | 138.3 | 116.0 |
| 500,500 | 500,500 | 1.6 / 2.0 | 478.0 / 561.1 | 488.3 | 470.0 |

A 60-frame repeat reached 57.5/10.7/8.7 draws/s on the targeted path.
The stress case repeated with 12 frames. A fixed-camera pixel comparison
and real pick after seeking back passed for both small-system paths.
Count one draw notification after each committed frame. Monitor scanout is
unmeasured. Serial submission skips zero requested frames. Missed slots
estimate a rate deficit at 60/30/24 Hz, with 24 only an illustrative rate
for stress. JS heap excludes GPU memory. The five nonsequential seeks and
12 draws use nearest-rank p95, hence the maximum. Stop settlement includes
one in-flight draw and a queued timer. This bounds the prototype's drain
cost. Actual input, cancellation and stale work need player tests.

### Decode and seek

Each fresh process opens 256 OpenMM 8.4 frames of 100,000 particles with
a triclinic box. Measure 64 deterministic targets per pass, including
repeat, forward and reverse. Compare to the analytic generator in Å.
The largest component errors were 0.005034 Å XTC and 0.00000763 Å DCD.
A separate 32-seek Linux run requested eviction of the generated file
before each sample and verified positive process storage reads. Device
caches remain uncontrolled. Times in ms include copying into float32 Å.

| Reader | File | Open + index | Random p50 / p95 | Cold p95 | Peak RSS KiB |
| --- | --- | ---: | ---: | ---: | ---: |
| MDTraj 1.11.2 | XTC | 0.414 | 1.648 / 1.706 | 3.258 | 90,824 |
| MDTraj 1.11.2 | DCD | 0.040 | 0.229 / 0.260 | 2.743 | 82,500 |
| MDAnalysis 2.11.0 | XTC | 0.399 | 1.746 / 1.936 | 3.591 | 150,424 |
| MDAnalysis 2.11.0 | DCD | 0.662 | 0.380 / 0.513 | 2.046 | 147,796 |

Peak RSS includes oracle work. Standalone Python lock reconciliation
passed for each copied project under CPython 3.12.16, uv 0.12.0 and NumPy
2.4.6. Installed RECORD sizes excluding bytecode rose by 49,345,524 bytes
and two packages for MDTraj (LGPL-2.1-or-later) and 125,523,821 bytes and
19 packages for MDAnalysis (LGPL-3.0-or-later). Confirm the final packaged
application independently. A separate 250,001-frame ten-particle DCD
exposed linear seek cost in MDTraj. Median time over ten seeks from zero
rose from 0.008 ms at index 10 to 37.14 ms at 249,999. MDAnalysis used
direct offsets and stayed below 0.002 ms. Prefer its low-level readers
despite the footprint. Validate file structure and identity independently.

### Transfer and integration

For each size and reader, serve the 48-frame tiled motion from an isolated
loopback process. Compare 32 distinct binary fetches, server-side decode
and serialization, and copying a four-slot cache hit. The integrated run
uses 24 measured frames with no application cache or prefetch. MDAnalysis
XTC/DCD delivered 45.2/46.1, 9.3/9.6 and 7.1/7.3 draws/s for 6/60/100
copies. All integrated seek p95 values were below 145 ms. Drain exceeded
100 ms for 60 and 100 copies. These figures cover short local files.
The near-100 GB workflow, long-loop memory, source
identity and actual pause remain separate qualification.

All three proposed playback rates were missed. Cached seek missed 50 ms
above the smallest case. Preserve the targets for comparison and investigate
persistent geometry with bounded submission before selecting a playback
renderer. The model commit dominates even with predecoded coordinates.
Reproduction commands are in the [benchmark plan](plans/issue-244-trajectory-benchmarks.md).

### Presentation path (#248)

[Accelerated Chromium measurements](assets/trajectory/presentation.json)
on the same plugged-in host, predecoded tiles, rotation and zoom. Run
the #244 render command with `TRAJECTORY_PATH=geometry TRAJECTORY_FRAMES=12
TRAJECTORY_COPIES=6,60,100` or `TRAJECTORY_PATH=player TRAJECTORY_FRAMES=24`.
The geometry probe remaps native components, reuses visuals and updates
their properties outside the plugin state tree. The player route includes
draw acknowledgement in update time. Compare total frame times. The
first run overlapped type checking, so treat small differences as noise.

| Atoms | Direct geometry FPS | Player FPS | Player pending draw drain ms |
| ---: | ---: | ---: | ---: |
| 6,006 | 39.1 | 52.7 | 14.5 |
| 60,060 | 8.6 | 10.2 | 95.9 |
| 100,100 | 8.1 | 8.3 | 128.7 |
| 500,500 | untested | 1.3 | 499.1 |

Direct representation updates did not establish a speed advantage.
Retain the targeted typed model update with the original styles. The
three rate hypotheses remain unmet. Pending draw drain is a synthetic
single in-flight measurement. Repeat with actual controls in #255.

### Trajectory solvent visibility (#253)

On the same accelerated Radeon 780M in Chromium 140, [two predecoded
runs](assets/trajectory/solvent.json) used 100 copies of the 1STP fixture
with line style and 24 measured draws each. Hiding 8,400 water sites out
of 100,100 atoms increased observed throughput from 8.53 to 8.91 FPS.
The median fell from 116.4 to 112.1 ms and p95 from 125.0 to 115.1 ms.
Both runs missed 24 FPS. This small difference in one pair of runs cannot
predict performance on systems with a higher solvent fraction. Reproduce
with the #244 rendering command using TRAJECTORY_PATH=player,
TRAJECTORY_FRAMES=24 and TRAJECTORY_COPIES=100. Set TRAJECTORY_SOLVENT
to 0 for hidden or 1 for visible.

## Installed trajectory qualification (#255)

The installed Linux application at 7fcc7fe3 ran on the #244 workstation
with AC power and accelerated Chromium. The [run data](assets/trajectory/installed.json)
include hashes, seek orders, presentation intervals and process samples.
These observations precede the subsequent recovery and player lifecycle fixes.

The synthetic OpenMM DCD contained 832,000 samples of 10,001 particles
from 1STP and 3,000 additional three-site waters moving in opposite
directions. Its 99,869,952,276 bytes were fully allocated on local NVMe.
This exercises large offsets and transfer with a modest scene. There is
no periodic cell or physically meaningful dynamics in this load test.
Independent MDTraj 1.11.2 decoding of the separate 48-frame fixtures
agreed with the generator within 0.005 Å for XTC and 0.000001 Å for DCD.

On a fresh index the server spent 99.93 s hashing the linked DCD, 175.68 s
validating and indexing, then 63 ms publishing. The index occupied
19,968,266 bytes. The first frame request took 480 ms with the index
available. API seek p95 was 5.43 ms on the first pass and 3.40 ms in
reverse order. Extraction preserved recorded coordinates at frame 351,648.
The OS page cache was uncontrolled.

In a new browser project, re-linking still hashed the recording for
100.16 s. Cached validation took 542 ms. The player showed a sample
2.96 s after choosing import and 2.95 s after reload. Twelve scattered
jumps including both ends took 30.9 ms median and 236.6 ms maximum.
Repeating the sequence took 31.6 ms median and 33.4 ms maximum.

Each 90-second run at 1080 × 720 requested 24 FPS in every-frame mode
and completed 18 wraps across samples 1–120 without an order error.
FPS counts acknowledged frame labels. Pause took 0.9–11 ms. Rotation
and zoom changed the camera while the playhead advanced.

| View | FPS | Interval p95 / max (ms) | Browser RSS medians by third (MiB) |
| --- | ---: | ---: | --- |
| Protein and ligand | 24.21 | 50.2 / 65.0 | 1129 / 1163 / 1267 |
| All particles | 24.16 | 48.8 / 76.5 | 1323 / 1328 / 1327 |
| All in reverse | 24.19 | 48.6 / 62.0 | 1322 / 1326 / 1324 |
| All centered, Cα fit, three-frame mean | 24.20 | 48.8 / 50.8 | 1358 / 1358 / 1357 |

Browser RSS grew in the first run and plateaued within each subsequent
mode. The sampled JS heap peaked at 178 MiB. The supervisor tree stayed
below 765 MiB. RSS sums can include shared pages more than once and
omit GPU allocations. Short repeated ranges exercise the warm cache.
These observations cannot establish a memory ceiling for an entire run
or sustained rates for larger scenes. See the #244 misses above.
Native Windows, macOS, network disks and other GPUs remain unverified.

A separate managed copy of 36,000 frames (4,321,296,276 bytes) passed
streamed upload, ZIP64 export, download with SHA-256 comparison, restore
to a new project and exact last-frame verification. The near-100 GB run
used external links. Layout checks covered both themes at 1440, 841 and
320 CSS pixels and actual 200% zoom at the widest setting.

### Repeat the installed check

Use a disposable installation on loopback port 18742 with an empty
store. Reserve at least 150 GB on local storage, including temporary
space. Set DATA to a fresh absolute directory, create it and set
NEISTRA_TRAJECTORY_ROOT to it before launching. Set PID to the supervisor
process ID. Use the locked development environment for the checks and
the separate MDTraj interpreter from #244 for the oracle. Use a headed
desktop session and run the phases serially. The layout check separately
uses software rendering and the zoom extension.

```bash
export PYTHONPATH=packages/neistra_core/src
.venv/bin/python -m tests.support.trajectory_qualification generate "$DATA"
"$MDTRAJ_PYTHON" -m tests.support.trajectory_oracle "$DATA" oracle.json
.venv/bin/python -m tests.support.trajectory_large "$DATA" > generation.json
.venv/bin/python -m tests.support.trajectory_qualification large large-api.json
node tests/qualification/trajectory-installed/run.mjs --large --seconds 90 --supervisor "$PID" > large-browser.json
.venv/bin/python -m tests.support.trajectory_portable "$DATA" > portable.json
mkdir screens
TRAJECTORY_IMAGES=screens node tests/qualification/trajectory-installed/layout.mjs > layout.json
.venv/bin/python -m tests.support.trajectory_qualification small small.json
```

### Optional point playback

[Three runs per path](assets/trajectory/points.json) on AC using the Ryzen
7 8845HS, Radeon 780M and Chromium 140 with accelerated ANGLE. Repeat
the #244 rendering command with 24 frames, 6,60,100,500 copies and
TRAJECTORY_PATH in the order points, player, player, points, points,
player. Each trial uses two warm-up draws and 24 timed draws on predecoded
frames with camera motion. These are renderer rates, excluding file access,
HTTP, the player clock and side panels. The 500,500-atom trial cycles its
bounded predecoded buffer. Medians across three trials follow.

| Atoms | Full FPS | Points FPS | Switch to points (ms) | Restore styles (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 6,006 | 52.55 | 139.45 | 101.5 | 46.3 |
| 60,060 | 10.07 | 34.06 | 70.8 | 196.8 |
| 100,100 | 8.26 | 22.32 | 100.2 | 313.7 |
| 500,500 | 1.99 | 5.26 | 394.8 | 1023.6 |

Switch times include the acknowledged draw and are separate from steady
playback. In the raw results, restoreMs measures the point-to-full switch.
pauseSettledMs measures a subsequent full-style draw. The preview cleared the first two proposed rates. Both paths
missed 24 FPS at 100,100 atoms. Counts and component visibility matched
between paths. The probe checked native representation parameters before
and after preview, coordinate identity, five full-style seeks and, at 6,006
atoms, pixel changes and repeatable native picking in both modes. The
installed 99.87 GB results above used full styles.

### Ligand superposition (#269)

Local capacity observations with Python 3.12, a frozen environment, single
native threads and a disposable SQLite project used the molecules in
`tests/fixtures/ligand-alignment`. Times include worker startup, fitting
and API response through the in-process ASGI transport. They exclude browser
rendering. The first and repeated requests used the same input revision
and yielded the same digest. Apply recomputed the fit and created copies.

| Anchor reference and mobile batch | First preview (s) | Repeat (s) | Apply (s) | Peak sampled child RSS (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Automatic, Pose, Analogue, PivalicAcid and Anchor | 2.24 | 2.31 | 2.30 | 232 |
| Identical, 24 copies of Pose | 2.57 | 2.53 | 2.62 | 231 |
| Automatic, two Pose and Analogue pairs, eight flexible samples each | 2.85 | 2.41 | 2.58 | 239 |

These engineering observations preceded final scientific corrections and
do not qualify reference-host timing. Concurrent health reads took at most
3.4 ms in this sample. Three preview disconnects followed by immediate
reuse are covered in the API suite. One worker prepares the reference once
and coalesces progress updates to at most four per second. Enforce the
existing worker memory and time limits as well as the batch and per-method
bounds in [the API](API.md#ligand-superposition-269).
