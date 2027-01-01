# Neistra Progress

## Current milestone

[Workspace windows #360](plans/issue-360-windows.md) shares the frame
across scientific tools, management dialogs, custom prompts and docks.
Title movement, resizing, pending minimization, draft retention, compact
touch and rotation passed focused checks. See the
[rendered pilot](plans/issue-363-window-design.md#rendered-pilot).
Personal layout passed the ethanol save, reload and Undo checks. Notice checks passed on both profiles.
The [inventory](plans/issue-362-window-inventory.md) pairs 63 captures.
All 4,245 web tests and the desktop journey passed. The desktop export retry
passed under its standard timeout. Folded focus, touch scrolling and
measurement picking across breakpoints passed after review fixes.
Standard release qualification, review
and publication are pending.

## Previous release

[Issue #290](plans/issue-290-caddforge-host.md#scope-and-delivery-ledger) shipped across
four releases. All 53 descendants are closed. [v0.59.0](VERIFICATION.md#host-lifecycle-release)
adds Slurm recovery, mapped results and local pipeline execution. Public CADDForge
packages, clean installation and upgrade from v0.58.1 passed. No release blockers remain.
Before production use, verify the [site configuration](INSTALLED_TOOLS.md) on an actual allocation
and check any optional engines needed locally. [Evidence and limits](plans/issue-290-host-verification.md#published-package-checks)
distinguish simulated scheduling and recorded scientific outputs from live execution.

## Earlier integration checkpoints

The integrated [Host lifecycle](plans/issue-290-host-verification.md#integrated-lifecycle-checks)
passed 511 backend and 116 web tests plus simulated scheduler and
installed pipeline recovery checks. Next verify the public packages and
complete specialist review and release qualification for 0.59.0.
Review corrections protect pack retirement across interruptions, keep
preparation profiles visible and refresh recovered parents across clients.
The upstream MD Host suite passed 66 tests with recorded inputs.

[Scientific results #296](plans/issue-296-qualification.md#lifecycle-checkpoint)
passed recorded trajectory, preparation, pocket mapping and diagnostic
checks. The Host regression run passed 433 tests. Live engine limits
and outstanding publication checks are recorded in the plan.

[Pipeline recovery #335](plans/issue-335-pipeline-runs.md#integration-status)
passed a two-tool local fixture under pinned Core. The parent survived lost
submission and recovery responses. The first child and file were reused.
The pipeline suite passed 11 API tests and the Host UI passed 109 tests.
Public package, integrated review and release checks remain open.

[Scheduled jobs #295](plans/issue-321-slurm-lifecycle.md) are in local
verification with #312 and #319. A pinned Core 0.28.0 build and simulated
scheduler recovered a lost acknowledgement after an outage, ran two
workers with cache reuse and cancelled queued work. The Host UI suite
passed 108 tests. Public package and release checks remain open.
Next verify the published packages and the remaining result and pipeline
contracts under #290. Live allocation is outside the agreed gate.

### Previous release

[Optional engines #304](plans/issue-304-optional-engines.md#release-verification)
and #292 shipped in [v0.58.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.58.1).
The installer accepts internal periods and distinguishes native Conda
dependency aliases. The candidate and exact merge passed 43 steps. Public
installation, offline restart and upgrade passed. The [delivery ledger](plans/issue-290-caddforge-host.md)
now records 39 of 53 descendants closed. The 14 open outcomes include
scheduler and pipeline lifecycle gaps, child monitoring and remaining
scientific workflow checks. Next verify producer contracts before enabling
those operations. No GPU, simulation or scheduler qualification.

### Earlier local release

[Dynamic tools #290](plans/issue-290-caddforge-host.md) covers 53 descendants.
[Workspace panels #291](plans/issue-291-workspace-panels.md#release-verification)
and #298–300 shipped in [v0.57.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.57.0). The candidate and exact
merge passed all 43 steps. Anonymous checksums, fresh HTTPS installation,
offline restart and upgrade from v0.56.0 passed. One installation needed
`neistra repair` after a web dependency failure. A second clean install passed.

[v0.58.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.58.0) shipped local plugin management,
generated setup, local runs, retained results and draft pipelines. The corrected
candidate and exact merge passed all 43 steps. Public installation, offline
restart and upgrade passed. At this point 37 of 53 descendants were closed.
The [verification report](plans/issue-290-host-verification.md) records the open
outcomes. Remaining producer cases still need verification.
Scheduler dispatch, child status and pipeline execution need upstream
Host support.

### Integrated review

Review of [PR #354](https://github.com/ManuelSe/Neistra/pull/354) found
that automatic imports could leave the active project stale outside run
details. The workspace now observes pending imports through the shared run
list. Desktop and mobile Chromium verified an out-of-band project write,
refresh with no run details mounted and one undo. Focused tests cover
project changes, delayed admission, archived runs and retry after errors.
The upgrade fixture now checks for the saved file directly after reopening.

### Earlier adapter checkpoints

Jobs now supports private offline installation, generated setup, explicit
roles, review, local runs, verified downloads and manual primary SDF import.
Local checks passed 192 backend cases and strict types. Desktop Chromium
installed a pinned plugin, submitted four ordered structures, imported the
three aligned outputs and undid once. A separate [upgrade run](plans/issue-345-live-upgrade.md)
discovered an unknown tool, upgraded it and restored it without navigation.
Core 5ab08300 reported GUI 0.11.0 ready. A directory result remained unavailable.
A fresh isolated install also passed both managed browser cases including
manifest inspection. Verified 164 archive and host cases, 88 typed backend
files and 24 focused web tests. Schema 8 carries portable terminal results.
The standalone backup excludes private executables and working directories.
The current local panel candidate passed seven specialist reviews. Type checking
and 15 movement cases passed after correcting an unsupported test option.
A pinned Core ef911612 installation recovered the original job by lookup and
reported an unknown submission as unobserved. Desktop Chromium verified a
collapsed result group, undo, project Results navigation and prior output reuse.
Focused runs passed 152 backend cases and 50 web cases, including opt-in
automatic import, conservative comparison and restart safety. Retention
cleanup and chemistry checks passed 191 backend cases and 40 repeated web
cases. See [identity evidence](plans/issue-322-phesa.md). Verify additional
input types, property joins and compute targets. Published
packages and release qualification remain open. The sequence release has priority.

The local [compute checkpoint](plans/issue-295-slurm.md) adds operator policy,
managed environment packs and saved presets. Focused checks passed 69 backend
and 35 web cases. Chromium saved a default in one browser and overrode a
thread hint in another without changing the preset. A local worker unpacked
a real producer-built environment. Live Slurm was unavailable. Native Slurm
dispatch and child recovery await a compatible process contract. Keep #321 open.
Table-only projects now accept CSV uploads. Chromium verified distribution
diagnostics, reopening and plotting a retained numeric table. The scoped
gate passed 207 backend cases, 33 web cases, lint, types and build. Further
scientific qualification and published-package checks remain open.

Pipeline drafts support explicit links and portable templates. Local checks
passed 214 backend and 60 web cases, types, lint and build. Chromium saved
and reopened an installed CSV stage and verified portable export. Pipeline
dispatch awaits a producer lifecycle contract.
Optional environment presets and recovery passed 104 backend and nine
manager tests using fixtures. Native profile evidence follows. Discovery rejected
missing scientific contracts without suppressing other installed tools.

Added exact entry matches, selective record import, reviewed provider fields
and coupled schedules. The integrated subset passed 36 backend cases and
24 web cases with strict typing. Seven unsupported composite units were
left unchanged in a static catalog probe. Live protocol qualification remains open.

An installed model and derivative passed the retained-source API test.
Verified 222 backend, 39 web and 14 additional issuance cases, with lint,
types and build. Interactive sessions and four ML contracts remain open.

Follow-up to the seven read-only units above. Prior-review checks allow
all 129 fields in the static fixture. Verified 28 backend and 15 web cases.
No live network or free energy protocol run is implied.

The isolated editor handoff passed a pinned Chromium fixture and simulated
recovery and admission checks. Keep #331 and both network cases open until
their actual producer contracts and scientific fixtures are verified.

The combined branch passed 393 backend checks, 71 web tests and a
production build. Repository lint, strict backend types and 14 development
tests passed. The [descriptor probes](plans/issue-326-molecular-states.md)
then passed local clustering, coordinate-free state, PSA and conformer
checks. Verified 64 focused cases including exact links to repeated parents.
The [operator guide](INSTALLED_TOOLS.md) covers setup and recovery.
Release qualification must use the actual released predecessor. Keep
published packages and the remaining producer contracts open.

After interim reviews, corrected transfer recovery, admission limits,
metric and frame handling, draft recovery and template reuse. Integrated
checks passed 413 backend cases and 81 web cases, lint, types and build.
Pose review passed 50 backend and 85 web checks. Trajectory checks passed
68 backend and 88 web cases. Separate PDB adoption passed 13 backend and
eight web cases. Workspace PDB input passed 49 backend and 44 web checks.
Next verify region review. Live GPU docking and simulation remain untested.
Scheduler dispatch and durable pipeline execution still need upstream support.

The [initial inventory](plans/issue-296-qualification.md) distinguishes
all 32 installed, simulated and outstanding cases. The next integrated
run passed 486 backend checks, 94 web tests, lint, types and build. Four
installed Chromium workflows passed against the populated test store.
Fixed compact control clipping, search and focus recovery, pose source
navigation and advancing log excerpts. Follow-up checks passed 28 archive
and pose cases and 28 trajectory cases. Confirmed native element identity,
optional templates and two archive cycles with workflow frames. The installed
minimization check reached the iteration limit. Review the remaining Host
contracts and recheck the released predecessor before publication.

Both [network editors](plans/issue-331-network-editors.md) passed local
plan publication with native OpenFE. The test checked scoped saves, stale
revisions and the exact selected transformation and archive digest. Protocol
overrides remain private when the producer owns them. Sampling, analysis,
published packages and other live targets remain unverified.

The [native Java probe](plans/issue-339-idockya.md) verified two retained
poses with the complete prepared receptor. Fourteen pose regressions
passed with typing and lint. The other docking engines remain unverified.

Requalified all 44 frozen ligand cases for grouped project import. The
original source and generation records remain unchanged. The two legacy
namespace identity cases passed after adding aliases for 34 new modules.
The first combined backend run exposed these issues and also used a
different interpreter, active checkout and user launcher. Repeat with
the required CPython 3.12.3 and isolated PATH on a fixed commit.

Ranked representative browsing passed 66 backend and 17 web cases and a
restored-run Chromium check. See [trajectory results](plans/issue-328-trajectory-reuse.md)
for source clock limits.

## Previous sequence milestone

[Sequence viewer #270](plans/issue-270-sequence-viewer.md#release-verification)
and #283–285 shipped in [v0.56.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.56.0).
The candidate and merge passed all 43 checks each. Public downloads, HTTPS
installation and upgrade from v0.55.0 passed. No release blockers remain.
Reopening requires verified local history to display an alignment.
Test upgrade from this version at the next release.

## Previous ligand milestone

[Ligand superposition #269](plans/issue-269-ligand-alignment.md#release-verification)
and #277–282 shipped in [v0.55.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.55.0).
The candidate and merge passed 43 checks each. Public download, HTTPS
installation and upgrade from v0.54.0 passed. No release blockers remain.
Inspect ambiguous mappings and flexible changes before applying. Keep
embedded ligands fixed. Test upgrade from this version at the next release.

## Previous protein alignment milestone

[Protein alignment #268](plans/issue-268-protein-alignment.md#release-verification)
and all six children (#271–276) shipped in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0).
Both the reviewed candidate and the exact merge passed 43 checks. Public
download, HTTPS installation and update from v0.53.0 passed. No release
blockers remain. Inspect local support and use explicit pairs for ambiguous
placements. Keep separate ligand superposition and trajectory fitting outside
this workflow. Verify upgrade from this version with the next release.

## Previous trajectory milestone

[Trajectory settings and connectivity #289](plans/issue-289-trajectory-settings.md#release-verification)
shipped in [v0.53.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.53.0). All seven specialists passed.
Both the candidate and exact merge passed 43 checks, followed by public
download, HTTPS and update verification. No remaining release blockers.
Reimport older PDB recordings to recover missing connectivity. Keep a
matching backup for rollback. Review provisional edges and particle order.

[Trajectory viewer #242](plans/issue-242-trajectories.md#release-verification)
and all twelve required children shipped in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0).
The corrected candidate and exact merge passed all 43 checks. All seven
specialist agents passed. Public asset verification, HTTPS startup and
update from v0.51.0 passed. No release blockers remain.

Full-detail rates still miss the proposed targets. Opt-in atom points
improve throughput but reached 22.32 FPS at 100,100 atoms in predecoded
trials. See [measurements](PERFORMANCE.md#optional-point-playback).
Native Windows, macOS and strict reference-host timing remain unverified.
Keep synchronized playback, movie export and analysis separate. Recheck
updating from this release with the next published version.

## Previous standalone milestone

[Standalone release #233](plans/issue-233-standalone.md#release-verification)
and all six children shipped in [v0.51.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.51.0).
Both 43-step gates, seven specialist agent reviews, four public downloads
and the installed HTTPS journeys passed. No release blockers remain.
Native Windows, macOS, a physical LAN and strict-host timing remain
unverified. Keep trusted-network access explicit. Verify the next
published update from this first launcher-capable release.

## Previous viewer milestone

[Issue #230](plans/issue-230-viewer-controls.md#release-verification)
shipped in [v0.50.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.50.0)
and is closed. The focused viewport supports A/R/C/S picking and temporary
depth clipping. Both 43-step checks and public download verification passed.
All seven specialist agents passed the final candidate. No delivery blockers
remain. Strict reference-host timing remains unqualified. Recheck the
projection patch on the next viewer dependency upgrade.

## Released working chemistry

[Issue #220](plans/issue-220-working-chemistry.md#release-verification)
and all seven children shipped in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0)
and are closed. Both 43-step runs passed, including desktop and mobile
PN0 replacement, archive compatibility and portable performance checks.
Public evidence downloads matched. No release blockers remain.
Ambiguous sites can still limit individual results. Strict reference-host
timing remains unqualified. Consider profiling large inputs next.

## Previous milestone

[Issue #202](plans/issue-202-workspace-ligands.md) and all nine required
children are closed. The three releases cover workspace scope, ligand
identity, pocket inspection and current chemistry. No delivery blockers
remain. Keep the supplied structures private. Redistribution rights
remain unverified.

## Released prepared ligand chemistry

[Neistra v0.48.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.48.0)
ships #205, #207 and #208 at `7806a60d`. The candidate and merge each
passed 43 checks. Seven specialist agents passed the candidate. All three
assets matched the anonymous downloads. See the [full receipt](plans/issue-202-workspace-ligands.md#unit-c-release-evidence).

The prepared evidence path in #205 passed 1,620
focused tests, all 84 supplied descriptor comparisons and six drawing checks.
The supported local graph remains conditional on explicit source evidence.
Desktop and mobile passed delayed ligand switching for #207 on both
inputs. The NAP drawing and properties report 17 missing heavy atoms.
The committed charge and bond workflow passed through reload and history.
Both inputs passed the four contact checks for #208 and desktop and mobile
marker installation. Focused interaction tests passed with 273 backend,
79 web and 13 browser cases and one registered exclusion. One bounded
retry resolved an in-flight assignment revision conflict. Both entry orders
passed the combined desktop and mobile workflow without a manual retry.
No excluded workspace reads or results were observed. Coverage remains
partial for unqualified sites. Next, monitor descriptor latency and
recovery at the interaction record limit. Strict timing is unqualified.

## Released ligand identity and pocket inspection

[Neistra v0.47.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.47.0)
ships #206, #204 and #209 from `8fca3b51`.
Entry assignments, active switching and continuous editor growth share
one migration, command and archive representation. Both supplied
structures passed paired desktop and mobile switching in either order.
The ethanol workflow passed through attachment, undo, redo, reload and
archive restore. The editor initially caps detached fluorine with hydrogen.
Neither atom enters the assignment until attachment removes the cap.

A focused 312-test run exposed two legacy history regressions. The 79
checks covering the correction passed. The 172 provenance checks
passed with unchanged generation inputs. Twelve browser cases passed
after updating the legacy comparison to check assignments explicitly.
Schema 5 now corroborates pending additions with separate receipt files.
The ligand-facing lining and explicit inspection controls are implemented.
All 342 focused surface, archive and reader checks and 155 focused web
checks passed. Desktop inspection of three structures matched the sampled
geometry. All 16 combined browser cases passed after restoring the
camera between workflows. Exact molecule selection within one display
component passed on desktop and mobile, alongside recapture and reload.
The API and form share the same current molecule boundaries. All 59
focused form and related checks passed. The first full backend run exposed
24 compatibility failures across timestamp reads, legacy imports and
filter verification. All 79 focused checks passed after correction.
All 5,937 backend checks passed on the next candidate. Its browser run
found a reading position shift when the Assign button wrapped. Grouping
the actions below the label in narrow panels kept the reading point
within 0.04 CSS pixels. Five reading and zoom checks passed.
After disambiguating Select and Assign, all 413 desktop cases passed.
A late drawing then displaced a mobile property row. Reserving its space
through both inventory and drawing checks passed the five cold starts,
20 edits, 95 component cases and five reading and zoom checks.
The keyboard workflow now waits for a verified seed before focusing
Create pocket. All six focused repetitions passed. The preceding reader
returned the exact same shared fields. Cross-version checks compare the
additional assignment list through an exact lossless conversion.

The [release evidence](plans/issue-202-workspace-ligands.md#unit-b-release-evidence)
records 43 passing checks on both candidate and merge, all seven specialist
assessments and three verified downloads. Timing remains portable only.
Migration 0019 refuses downgrade when doing so would lose retained state.

## Released workspace inclusion and viewer tools

[Neistra v0.46.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.46.0)
ships #203, #210 and #211 from `4412d9fd`. Molecular operations require
included entries. Project filters and explicit All and Selected exports
retain project scope. Fresh imports open in Lines, expansion starts at
5 Å with complete residues, and the viewer groups collapse together.

The overlap checks passed both input orders with zero excluded reads.
All 24 collapse and restore cycles preserved camera, selection and
geometry without network requests. Dense picking can take seconds with
software rendering. Other browsers may pause stationary video capture.

The [release evidence](plans/issue-202-workspace-ligands.md#unit-a-release-evidence)
records the two post-merge corrections, seven specialist assessments per
candidate, 43 passing final checks and three verified public downloads.
All three issues were closed after publication. No migration was required.

## Released local appearance and feedback

Issues #141 and #191 shipped in v0.45.0 from qualified merge `01d7384c`.
Style selection controls Atom detail and Polymer independently, with local
visibility, color, opacity and Undo. Cartoon residue hover and selection
can outline committed visible atoms, and the viewer strip shows exact
residue and chain identity. Outlines require available coordinates and
respect effective visibility.
[PR #200](https://github.com/ManuelSe/Neistra/pull/200) · [v0.45.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.45.0) ·
[Joint viewer plan](plans/issue-141-local-viewer-appearance.md) ·
[Residue feedback plan](plans/issue-191-cartoon-residue-feedback.md)

All seven specialist roles passed the exact candidate. The candidate and
exact merge passed all 43 release checks, including 5,834 backend tests,
3,906 web unit tests, and 749 desktop and mobile browser cases with 75
registered exclusions. The published v0.44.0 reader exchanged ordinary
archives under both suffixes and safely refused schema 4 archives with
new appearance settings. The v0.45.0 reader preserved those settings
through reopen. The release gate checked the version fence and
compatible downgrade. Anonymous readback verified three assets and all
198 archive members.
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.45.0/neistra-v0.45.0-qualification-packages.json) · [#141 closeout](https://github.com/ManuelSe/Neistra/issues/141#issuecomment-7694742984) ·
[#191 closeout](https://github.com/ManuelSe/Neistra/issues/191#issuecomment-7694744105)

Mapped scientific-property coloring remains with [#64](https://github.com/ManuelSe/Neistra/issues/64).

## Released qualified ligand chemistry

Issues #52 and #197 shipped in v0.44.0 from qualified merge `de9162fe`. The
offline dictionary provides 46,435 released components. Exact source and
geometry checks recover the prepared 3TDA PN0 hydrogen bonds to Ser304 OG
and the Asp301 backbone oxygen. The ligand panel shows observed composition
and attributed reference properties and profiles. The regression set spans
nine public complexes with independent positive and negative controls.
[PR #198](https://github.com/ManuelSe/Neistra/pull/198) ·
[v0.44.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.44.0)

The exact reviewed candidate and exact merged commit passed all 43 release
checks. The merged run passed 5,803 backend tests, 3,886 frontend tests and
741 desktop and mobile browser cases with 75 registered skips. Actual
v0.43.0 readers exchanged both archive suffixes and passed the editing and
property-reader checks. All seven specialist roles passed the exact candidate.
Anonymous readback verified all three assets and 166 archive members,
including the exact dictionary source for reproducible offline builds.
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.44.0/neistra-v0.44.0-qualification-packages.json) ·
[#52 closeout](https://github.com/ManuelSe/Neistra/issues/52#issuecomment-7680814510) ·
[#197 closeout](https://github.com/ManuelSe/Neistra/issues/197#issuecomment-7680814520)

## Released interaction targeting

Issue #173 shipped in v0.43.0 from qualified merge `e55f92ac`. Inter and Intra
use molecular identity within and across entries. Binding site reuses the exact
ligand designation with an adjustable 5 Å default, and Selection captures
current atoms with deliberate updates. The panel reports detected contacts,
installed markers and partial coverage separately. [PR #195](https://github.com/ManuelSe/Neistra/pull/195) ·
[v0.43.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.43.0)

The candidate and exact merged commit passed all 43 release checks. The merged
run passed 5,731 backend tests, 3,878 frontend tests and 739 desktop/mobile
browser cases with 75 registered skips. Existing archive exchange passed with
v0.42.0 for both suffixes. Seven specialist assessments passed on the reviewed
candidate. Anonymous readback verified three release assets and all 165 members
in the qualification archive.
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.43.0/neistra-v0.43.0-qualification-packages.json) ·
[Issue closeout](https://github.com/ManuelSe/Neistra/issues/173#issuecomment-7663549596)

The [feature plan](plans/issue-173-interaction-targets.md) records the evidence
and limits of raw ligand chemistry. Broader component assignment shipped in
v0.44.0 with [#52](https://github.com/ManuelSe/Neistra/issues/52).

## Released ligand chooser

Issue #190 shipped in v0.42.0 from qualified merge `41f287eb`. Prepared 3TDA's
exact PN0 choice retains its metal link and has an attributed reference drawing.
Show all supports deliberate water and ion selections. The current reader
preserves the new choices and the original upload. The fixture set adds
deposited 3HS4, 1FJS and 6OIM.
[PR #193](https://github.com/ManuelSe/Neistra/pull/193) ·
[v0.42.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.42.0)

The candidate and exact merge passed all 43 release checks. The merged run passed
5,703 backend tests, 3,878 frontend tests and 737 desktop/mobile browser cases
with 75 registered skips. Existing reader exchange passed for both archive
suffixes with v0.41.1. Anonymous readback verified all three assets and
the 165 members in the qualification archive.
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.42.0/neistra-v0.42.0-qualification-packages.json)

The [feature plan](plans/issue-190-ligand-chooser.md) records the evidence and
compatibility limits.

## Released prerequisite

Issue #172 shipped in v0.41.1 from qualified merge `cc119432`. Prepared 3TDA
gained 3,683 missing hydrogen bonds. All 3,751 parents matched the independent
reference and the original upload remained byte-identical. New PDB imports
report unresolved and suspicious hydrogen connectivity through existing
diagnostics. [PR #189](https://github.com/ManuelSe/Neistra/pull/189) ·
[v0.41.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.41.1)

Both 43-step gates passed. The exact merged run passed 5,676 backend tests,
3,873 frontend tests and 735 browser cases with 75 expected skips. Actual
v0.41.0 readers passed in both directions for both archive suffixes.
All three published assets passed anonymous SHA-256 readback, including
all 167 members of the qualification archive.
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.41.1/neistra-v0.41.1-qualification-packages.json) ·
[Issue closeout](https://github.com/ManuelSe/Neistra/issues/172#issuecomment-7632819288)

The [feature plan](plans/issue-172-pdb-hydrogen-connectivity.md) records
the import-only scope, limitations and review corrections.

## Previous milestone

All eight required children of parent #11 reached verified release. Issue #163
completes the integrated ligand workflow in v0.41.0 at `a85d9b07`.
Download the release and qualification package from GitHub. [PR #187](https://github.com/ManuelSe/Neistra/pull/187) ·
[v0.41.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.41.0) · [Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.41.0/neistra-v0.41.0-qualification-packages.json)

The reviewed feature and the exact merged commit each passed all 43
qualification steps. The merged run passed 5,652 backend tests, 3,873
frontend tests and 733 desktop and mobile browser cases. It retained 75
expected skips and ran all six parent journeys without retries. Current
and v0.40.0 archive producers and readers passed compatibility checks in
both directions. All three published assets passed anonymous readback.

## Qualification history

Parent #11 covers exactly required #156–#163. #156–#162 are delivered and closed.
#162 runtime `9c1dfb1f` is fixed by annotated v0.40.0; all138 assets and
8,669,408,482 bytes pass anonymous EOF, source hashes, sidecars and required
format checks. Documentation PR186 merges at `9cbb9673`; the verified final reply
is [#162](https://github.com/ManuelSe/Neistra/issues/162#issuecomment-7446972021).
Both owned162 branches are absent locally/remotely; qualification outputs remain.

#163 retains committed source integration `08e29b70` and the complete authorized
C0 `3990752d`. Its pre-keyboard integration snapshot passes3,826 frontend tests.
The subsequent keyboard correction passes101 focused tests, nonincremental
TypeScript and scoped lint. Selection, Edit and their source/task
ownership are integrated above responsive viewer mounts. Retained tool homes now pass desktop/mobile native qualification, including all
predicate/mode, cancellation and distance controls. C2 mounts the sole information
shell and removes the general Inspector, numeric widget and duplicate measurement
fallback. Integrated layout/native qualification and the complete final-candidate gate remain
pending; the C2 frontend/type/lint/build checkpoint passes below.
No final implementation, PR, release or all-seven readiness claim is made.

The December 9 candidate passed 5,616 Python tests, 3,848 frontend tests,
the six Selection timing arms and the full desktop browser suite. Mobile
qualification exposed a test that closed Selection Tools before a same-size
atom replacement finished. The corrected test waits for publication and
checks that deletion sends the selected hydrogen ID and preserves its carbon.
Across eight affected browser specs, 23 desktop and 16 mobile cases pass.
The corrected candidate proceeds to a fresh source-bound matrix and full gate.

That matrix passed all 72 queries. The complete browser campaign passed 729
tests, including all six parent journeys, with 75 expected skips. Step 41
refused the editing reader's scratch directory before launching its first
actor. Both reader suites passed when run with fresh scratch directories
outside the two source trees. D-258 applies that correction to the gate
and binds the reader reports to the package. The repaired recipe passed both
reader suites, verified 73 report and log bindings, and refused a command with
the wrong workspace. All 333 focused reader and recipe tests passed.

The repaired candidate passed all 43 release commands. Specialist review then
found that legacy edits could assign unknown chemistry and that workspace tool
switching lost keyboard focus in several paths. D-259 and D-260 record the
corrections. Coordinate cleanup retains canonical chemistry, conformer identity
and fixed atoms. The Selection and Measurements drafts survive tool switching
at compact widths, and Escape follows the active dialog or measurement pick.
The corrected chemistry and keyboard cases pass in both Chromium profiles,
with 10 passing cases and one expected skip each. All 270 focused backend tests
pass, along with focused frontend tests, lint and type checks.
The corrected candidate requires its own Selection matrix, release gate and
seven final specialist assessments.

The next complete Python run found a compatibility regression for SMILES sources
with qualified chemistry and missing geometry. D-261 preserves topology-only
hydrogen addition, discloses unavailable positions and keeps Properties from
showing coordinate placeholders as observed values. All 299 focused backend
tests and 169 focused frontend tests pass. Both Chromium profiles pass 10 cases
with one expected skip each. The full gate is repeated for the revised candidate.

The compatibility candidate passed 5,630 Python tests, 3,869 frontend tests,
the six Selection timing arms, and all 396 runnable desktop browser cases. A
mobile accessibility check found a picking control could scroll behind the
Selection heading. D-262 moves the existing scroll into the form body so the
heading and feedback cannot obscure it. Both Chromium profiles pass 19 focused
cases, followed by seven repeated property-access cases in each. All 163
focused frontend tests, lint and type checks pass. Fresh exact qualification is
required.

The next desktop run exposed a race in the interaction lifecycle test. Hide
used the captured scene revision before the applied scene had reached the
workspace. The test now applies the scene with an entry hidden and waits for
restored visibility and overlays before continuing. The production code and
performance harness inputs are unchanged by this test correction. The corrected
desktop case passes twice. The focused interaction inspection cases also pass in
both browser profiles.

Specialist review identified ambiguous bond endpoints and protein hydrogen
scopes, plus false geometry diagnostics on topology-only hydrogen removal.
D-263 records the corrections. Product-path checks confirmed that direct
atom and bond edits preserve unrelated stereo and active conformer identity.
All 266 focused backend and 21 focused frontend tests pass. The focused
desktop run passes four cases and the mobile run passes three, with the
existing browser exclusions. The mobile case verifies exact hydrogen removal
on a real imported complex and preserves the original upload.

The next full gate stopped at the frozen fixture source check. D-264 retains
the generation identity and binds the exact model digest for current offline
qualification. All 44 originals pass in fresh paired runs with matching
scientific output and persisted canonical hashes. All 121 focused provenance
and release recipe tests pass. The complete exact gate runs again.

The exact candidate passed all 43 release steps. Specialist review then
verified an unnecessary E/Z retirement during remote H removal and found the
compact minimization panel masking the focused Selection field. D-265 and
D-266 record the corrections. Scientific tests preserve verified E/Z and
distinguish unavailable stereo geometry from a conflict. The revised native
case checks real pointer access while preserving the minimization proposal.
The retained torsion now shows the actual fixed-to-moving axis. Ligand H
removal displays its explicit H count and stops locally when that count is
zero. Focused runs pass 507 editing and scientific cases, 167 provenance and
fixture cases, 194 frontend cases, and eight native cases in each Chromium
profile with one original skip per profile. Fresh exact qualification follows.

The exact gate passed all 5,652 backend tests and found one outdated
notification fixture. The test now supplies two explicit hydrogens and
publishes two matching removals through the App callback, with separate
warning and no-warning results. All 3,873 frontend tests pass on the
corrected fixture. Fresh source-bound qualification is running again.

Parent closeout follows integrated0.41 delivery, all eight child closeouts and final
acceptance. Exclusions #153/#164/#165 and external dependency boundaries are unchanged.

## Completed work

The released0.40 predecessor supplies synchronized entry/property filtering and
canonical selection, visibility, group, inspection and original-file authority.
All four native163 prerequisites are closed completed. Parent membership contains
exactly156–163, with only163 open. The full28,434-byte C0 remains an unchanged plan
prefix; accepted refinements are appended. Global PLAN remains historical.

The new Selection task owns drafts/progress below App, uses all canonical entries,
loads at most four active immutable inputs and publishes one complete qualified
operand. Cancel/Close/supersession stop only local waits/workers, preserving shared
read consumers. General within accepts zero; positive expansion preserves seed
union/orphans. Conservative numerical admission protects the unchanged spatial
worker from squared overflow/underflow. Browser whole-entry operands now use current
canonical membership without projection reads, including deliberate empty/no-op
retirement. Atomic transient workspace visits protect hidden ABA and early callbacks.

More editing runs inside Edit with Back/Close and existing modern versus legacy
command families. Exact captured-source dispatch, independent presentation lifetime,
monotone canonical results, qualified targets and fail-closed durable legacy unknown
recovery are integrated. Warnings and original notification lifetimes are retained.
Supplemental Atom details hierarchy counts distinguish unknown facts from known zero.

## Verification performed

- Delivered162 retains both complete43-command gates,5,425 backend/3,185 frontend
 tests,14 supervisor controls, five-cold/twenty-warm campaigns and770 ordinary
 identities:695 passes/75 exact original exclusions, zero failures/flakes/retries.
 Current1339/predecessor1222/DATA9 identities and ownership closures remain valid.
 These are predecessor results, not fresh163 release qualification.
- Actual released0.40 reader qualification accepts all1339 source bodies and both
 literal ordinary reports. The adapter passes84 synthetic controls/static checks;
 scoped architecture assessment passes. Current and frozen predecessor environments
 use unchanged locks; complete released source identity remains preserved.
- Measurement v1 accepts1STP and repeated1000-entry SDF on desktop/mobile. All
 originals/projections and exact membership remain preserved. The SDF repeats one
 unchanged32-atom input at overlapping coordinates: no distinct chemistry claim.
 Original navigation outer identity/wait failures remain failures, with separately
 established process closure. V1 cache coverage precedes gestures and does not
 establish gesture coverage.
- Renderer profiling preserves all20,000 carbon rows/30,000 atoms. The per-render
 first-match table index passes20 focused tests and its earlier complete3,195-test
 suite/build/static checks. Its scoped scientific assessment passes. Source-bound
 v2 released/table-only1STP desktop/mobile pass four chains/twelve exact queries,
 gesture snapshots, preservation and closure. Released and table-only large desktop
 navigation both fail unchanged240-second caps. Neither becomes full acceptance.
- All eight preregistered acquisition arms pass1000-entry result/original/projection
 and positive process-closure checks. Cold serial/four-input desktop pairs are
 7535/3567.4ms and7587.2/3549.1ms; mobile pairs6905.7/3202.3ms and7011.4/3285.9ms.
 All24 warm repeats use1000 complete cache hits and no structure GETs. D238 selects
 four after scoped performance assessment. These are diagnostic acquisition results,
 not native Selection, physical-device, connection-count or general speedup claims.
- D239's complete six-file loader/compute/numerical checkpoint passes82 tests,
 scoped strict typing/lint and scientific-theory assessment. D240's six-file atomic
 workspace/Edit/Selection checkpoint plus owned-publication controls passes113
 tests/static checks and architecture assessment. Both are scoped component verdicts.
- D234's four-file legacy controller/journal passes165 tests/static checks and
 architecture/scientific-implementation assessment after correcting sticky uncertainty,
 target-result validation and cleanup reports. More forms/status and target guard
 retain their focused controls; the target guard passes97 tests. Atom details counts
 pass37 focused cases, including dangling and duplicate hierarchy facts.
- Actual App/Edit/More/status plus original notification producers pass24 cases.
 They cover stale dispatch, old recovery/H completions, project visits, modern new
 selection IDs and immediate H/aromatic actions. The earlier3599/3601 full suite
 failure and corrective evidence remain retained. The fresh complete suite now passes
 all3,826 tests with zero failures/pending tests; TypeScript and full lint pass.
- Selection Task passes37 focused cases; actual App/Selection and Browser operand
 integration pass43. These include four modes, complete source acquisition, no App
 progress rerenders, cancellation/shared reads, zero-distance/orphan distinctions,
 reentrant work, foreign picks, source changes, hidden ABA, stale render callbacks
 and deliberate empty/no-op retirement. Pure canonical operands pass38 cases.
- Earlier standalone information shell/reading namespace passes65 tests/static checks.
 Current C2 information-only reading/shell passes75 controls; its obsolete namespace
 and the three legacy UI components are retired. Native source inventory
 identifies62 affected ordinary E2E files,150 declarations and206 parameter-expanded
 titles (412 desktop/mobile registrations before unchanged exclusions). This is an
 inventory, not execution. Ordinary test migration is now in progress in disjoint
 scopes; frozen private source paths are outside these ordinary E2E paths.

- Native retained-home desktop qualification now passes21 cases with the two exact
 existing desktop exclusions, zero failures/retries. This includes full More ligand/
 protein chemistry, transforms/superposition service history, recovery, measurements/
 contacts and warning/movement interactions. All sources/proof remain unchanged;
 positive owned-process closure, three closed ports and supervisor exit143 are
 verified. Mobile retained-home qualification retains its separate18-pass/one-overlap failure;
 the corrected protein/keyboard cases then pass, and complete new Selection/protein
 mobile qualification passes5 with its one exact original exclusion.
- A real nonmodal Tab-loop regression is reproduced. Capture-only fixes backward
 traversal but fails forward usable exit. D242's scoped traversal/guard correction
 passes desktop and current mobile keyboard cases and101 frontend controls; UX
 assessment passes for the three-file correction. Source-current desktop is also
 included in the21-case passing batch. Busy shared-read keyboard/source controls
 remain under preparation. Prior failures remain separate and are not promoted.
- All104 tracked ordinary E2E files preserve their exact original test-title,
 skip/deadline and performanceBudget vectors;53 sources changed for actual tool
 migration. Saved/numeric UI supersessions retain precise model/service/history
 coverage. Static helper/source checks pass or explicitly retain identical existing
 harness-typing diagnostics; parity is not described as a clean strict typecheck.

Current checkpoint evidence is retained under
`.issue-11-evidence/issue163-integrated-ownership-checkpoint4/` and
`.issue-11-evidence/issue163-native-migration-checkpoint5/`, indexed in the canonical
program ledger. Scoped verdicts do not replace all-seven final review.

C2 full frontend now passes3,833 tests with zero failures/pending; full TypeScript,
lint and production build pass. A legacy filter-feedback harness needed the actual
information namespace; its exact compensation assertions remain. Scoped architecture
assessment passes for D244 source ownership/persistence/focus. The first integrated
native batch passes four core information cases and retains eight notice geometry
failures. A bounded animation-settling correction plus the true8px clearance boundary
then passes all eight notice cases under unchanged limits, with source/proof identity
and positive closure. This includes both themes,320x320/360, full errors, real expiry
and actual100/200 browser zoom. Current notice focused40 controls pass. The3,833
report precedes only that final one-line spacing correction; final qualification
remains required. C6/C7 receipts are indexed in the canonical program ledger.

The next integrated layout batch passes eight cases and retains three failures.
Both compact minimization cases lack the existing locked chemistry prefix in the
root-owned focused services; the coordinator now restores the exact release-recipe
prefix and records authority/lock pins for a fresh attempt. The collapsed Expand
44px assertion was added during migration; the original44px requirement applies to
the expanded header actions. Preserve Collapse44, the existing pointer policy and
17%/3% saved bounds, and verify full native edge-hit/focus/activation coverage.
Source/proof identity and positive closure pass for the failed attempt. The fresh
compact run reaches actual minimization preview, then exposes disclosure reset on
reopening; both themes fail the unchanged1px reading oracle. The corrected rail
oracle finds true edge clipping at841px. A local fixed target now passes35 focused
controls/type/lint; native verification remains. D245/D246 record the bounded rail
and same-qualified disclosure/session designs. The integrated matrix coordinator
passes106 synthetic controls, with actual current-candidate extraction/execution
pending. C8/C9 receipts preserve these attempts in the canonical ledger. These
corrections and their fresh native outcomes remain separate from final qualification.

The resumed disclosure correction restores the current visible landmark even when
an optional disclosure is absent. It reapplies the saved disclosure choice before
measuring late content and yields to deliberate input. Sixteen new lifecycle
regressions pass as part of the 121 focused checks. Native Chromium passes 10 of 11
layout cases. Both compact cases reach real minimization preview and pass the
unchanged 1px reading oracle. The remaining trusted Expand edge click exposed the
resize divider's hit slop. The local foreground layer correction then passes all
four desktop access cases, all eleven mobile layout cases, and both additional
Chromium touch and real divider drag cases. Source and both proof records remain
unchanged with positive closure. The reboot refusal remains preserved separately.

The 0.41.0 preparation agrees across all five version sources and checks
dependency resolution, all seventeen migrations and head 0017. The native
inventory lists 804 registrations. It preserves all 770 released registrations
and their static expectations, timeouts and annotations. The 34 new registrations
include the six integrated parent cases. The complete ordinary run verifies
runtime exclusions.
The first integrated matrix binds 1,424 selected files. Both 1STP runners, the
30,000-atom mobile runner and both repeated-SDF runners complete four chains and
twelve queries each. The qualification captures trusted query publication, full
row oracles and positive process closure. The 43-step release recipe and
four-phase browser driver pass source-only checks and actual v0.40.0 predecessor
binding. Clean-candidate execution remains pending.

The 30,000-atom desktop measurement timed out under its unchanged 240-second
limit. One chain completed with exact results and positive owned-process closure.
Before app navigation, one coordinate validation line produced 60,000 traced
assertion steps over 121.327 seconds. D249 records a bounded correction to its
observation cost, with every coordinate checked within the same timed case.
Existing results and source pins are retained. Both original repeated-SDF arms
pass. The first batched desktop navigation attempt reaches three complete chains
before the unchanged deadline and still fails. D250 removes repeated whole-page
control lookup and already-active mode clicks from setup without changing the
actual interaction and measurement requirements. The resulting desktop rerun still fails at the fourth chain's small-distance
publication wait. Its three full chains, fourth carbon query, unchanged source
and positive closure remain recorded. D251 reuses already observed browser
milestones and combines the completed result/cache reads. Both fallback waits
retain their original bounds. The new snapshot binds 1,431 files. Desktop
30,000-atom navigation passes all twelve queries in 239.329 seconds within the
240-second case limit. Both navigation, both 1STP and both repeated-SDF arms
pass on this snapshot. The complete audit covers 72 queries with full row
evidence, original case limits and positive process closure in all six arms.

All six focused parent case/runner pairs now pass. The standalone journey keeps
real preview and history synchronized with both the information pane and filters.
The complex case chooses a specific repeated occurrence, preserves another
source and verifies retained measurements, contacts, inspection and editing.
The A/B/C race retains genuine earlier responses across three distinct artifacts.
It verifies the corrected C source, its four added hydrogens and explicitly
unavailable formula, depiction and profile both before and after releasing older
responses. Focused passes do not replace the complete exact-commit native gate.

The release qualification coordinator now records and reaps interrupted step
processes, including detached reader workers. Synthetic interruption checks
verify cleanup and refusal to act on preexisting children. The packager seals
73 explicit reader and fixture results with the browser proof bodies. Synthetic
archive and refusal cases pass. The clean-candidate gate will verify these paths
against the actual outputs.

The first clean-candidate gate completed frozen setup, the migration cycle,
Python lint and type checks. Its archive round-trip tests still expected
0.40.0 from the current exporter. A focused case reproduced the mismatch, and the
interrupted gate recorded positive process closure. The test now checks the
0.41.0 exporter and includes 0.40.0 in the legacy restore matrix. All 55 cases
in the corrected archive round-trip suite pass. The corrected candidate requires
a fresh gate from a clean commit.

The ordinary worker qualification requires CPython 3.12.3 and its exact
multiprocessing tracker source. After correcting interpreter selection, all
5,616 Python tests and 3,848 frontend tests passed, along with production build,
browser inventory and both isolated browser profiling phases. The first
ordinary Chromium run stopped on the hidden-target Move explanation and recorded
positive process closure. D253 restores the actionable selection guidance at
the retained viewer control. All eleven movement cases pass on each runner with
positive closure. On the corrected runtime, all six arms pass with 72 exact
queries and positive process closure. The desktop navigation case completes in
236.871 seconds within its 240-second case limit. The matrix uses the pinned
release interpreter. The qualification package can bind each arm's native
report and a public terminal summary to the recorded source and closure.

The next ordinary Chromium run passes the Move case and reaches the held
response journey. Its empty project shows the import prompt. The test now checks
that project's identity and empty information state before editing the original
source during the visit and releasing the held response after returning. The
failed window could not seal while an older property owner was active. The gate
recorded positive outer process closure. The corrected lifecycle suite passes
all twelve cases in each browser, including the held response in both themes.

The next exact candidate passes all three desktop parent journeys and reaches
269 passing ordinary cases. The real-zoom case observes a mounted Expand control
after keyboard Collapse but loses focus to the document. D254 binds the
desktop focus handoff to direct activation and the current project visit.
Focused verification covers collapse and reopen, divider focus and the
existing reading position. That run exposed a centered dialog animation
moving Selection tools out of bounds during opening, plus test setup that
expected a viewer command in an empty workspace and missed the explicit
edit-recovery entry point. Verification now covers the viewport-anchored
entrance and both the empty and populated breakpoint cases.

The real zoom diagnostic verifies a 430.5 CSS-pixel viewport at 200% zoom.
The information pane reaches that visible edge, so the containment check
uses the visual viewport. Compact dismissal now resolves the current launcher
if a responsive transition replaced the original button. The final focused
run passes ten desktop cases and eight mobile cases with positive process
closure. Desktop coverage includes real 100% and 200% zoom, both responsive
breakpoints, and keyboard entry into edit recovery.

The later ordinary-suite sweep covers 59 registered cases on each runner.
Desktop initially passes 52, skips four and exposes three failures. The
release journey now mutates the selected residue in Edit and verifies the
warning and undo/redo. The 1STP styling case expands the selected residue
with Selection tools. Both pass their focused rerun. The remaining desktop
trace shows a tall Style selection palette covering the Selection tools
launcher. D255 adds toolbar clearance. The next eight desktop cases pass,
including real browser zoom and clearing a selection while styling stays
open. The mobile sweep passes 45, skips 13 and finds one keyboard case that
tries to focus the drawer's external scrim. Pressing Escape from the last
focused control inside the drawer verifies dismissal and focus return. The
four focused mobile cases pass with three expected skips. All diagnostic
runs record positive process closure. Scoped lint and web type-check pass.

The next source-bound desktop navigation run reaches its last trusted query.
The browser records the publication and paint, but the 240-second case
deadline leaves the final row and preservation checks incomplete. D256
reads the complete visible Properties rows alongside the existing post-paint
snapshot and reuses the observed Replace state. The next observation version
passes all six arms and 72 queries. It records 206.733 seconds for desktop
30,000-atom navigation within the unchanged 240-second deadline.

The following exact gate passes 5,616 Python and 3,848 web tests, the
production build, both cold profile phases and 394 desktop browser tests
with nine expected skips. Mobile stops early at the compact bond focus case.
D257 adds measured Edit header clearance. The focused mobile cases verify
the original two-theme 320px hit test and an unobscured torsion preview.
All ten mobile and all fourteen desktop cases pass, including real zoom.

The diagnostic mobile sweep observes all 401 registrations. It records 329
passes, 66 expected skips, one native picking failure and five setup
failures that require the release runner's Python module paths or owned
worker trace. All three integrated mobile journeys pass. The picking case
keeps the original exact bond-deletion checks and locates a pixel for the
intended oxygen in the settled native scene. The six direct-modeling cases
pass on each runner after the correction. The complete release gate still
qualifies the performance cases with the required worker configuration.

The next measured source passes all six arms and 72 queries. Its clean
gate passes 5,616 Python cases and stops at the frontend token check. The
editor now declares its existing zero-height default in the stylesheet.
All 3,848 frontend tests pass after the declaration. The exact matrix and
release gate are repeated for the updated stylesheet.

## Known limitations

The release retains saved-selection data, command history and the underlying
APIs after the agreed removal of saved-selection controls and the standalone
numerical transform panel. Unsupported chemistry and insufficient geometry
remain explicit limitations for editing. Selection timings characterize the
qualification host. Strict-host results require separate qualification.

The interaction diagram, protein superposition interface and existing-project
metadata editing remain tracked in #153, #164 and #165. Jobs retains its existing
location.

## Blockers

None for the verified v0.41.0 release.

## Next action

Track the terminal issue records and owned-branch cleanup in the linked
GitHub issues. [#163](https://github.com/ManuelSe/Neistra/issues/163) ·
[#11](https://github.com/ManuelSe/Neistra/issues/11)

### #290 · Protocol review with retained plans

Pinned FEP 5d61251b and OpenFE 1.13.0 passed two Chromium editor cases
and both plan publications. The API rejected unissued network uploads,
checked the locked selection and digest, and reviewed repeat overrides.
The absolute settings probe rejected wrong dimensions and inconsistent
schedules. Six synthetic complete, failed and incomplete tables passed
in the 28-case table suite. See #330 and #331 for pins and limitations.
No sampling, convergence or published package claim. Continue #345
active-job qualification while the independent release takes precedence.

### #345 · Active installed upgrade

Verified overlapping v1 and v2 workers on the same API and page. The
pinned job retained its original bytes and defaults through the switch.
A stale review failed and rollback preserved the completed v2 download.
The test fixture extends only the v1 wait. See #345 for digests.

### #330 · Restore typed repeat evidence

Fixed silent loss of table columns with descriptive role clauses. All
100 table, representative and receipt checks passed, including two
restores per protocol fixture and persistent warnings for omitted columns.

### #330 · Producer review boundary

Reject malformed review envelopes before confirmation. Legacy flat
summaries may echo matching effective settings only. Block confirmation
when unsafe rows would be omitted. Editor, settings, review and run
checks passed 57 cases. Release qualification remains open.

### #345 · Molecular update in the installed test

Added an ordered molecular role and linked manifest to the test update.
One Chromium navigation verified source IDs despite duplicate labels,
copy import, one undo, downloads, live worker overlap and rollback. The
isolated backend run at 15b0ddc2 passed 6,995 cases. Both skipped
micromamba cases passed in the 15-case rerun with its executable present.
Subsequent focused evidence is recorded under #330 and #345. No release yet.

### #290 · Sequence integration in the installed-tool workspace

Integrated #350 through the panel checkpoint ca802ae1. Preserve the
alignment history endpoint, fitted sequence context and installed run
navigation. Lint and types passed, as did 4,209 web tests, the production
build and 400 focused backend checks. No changes to pick tolerances or
alignment semantics. Verify installed workflows before release preparation.

### Published Host API qualification for #290

The upstream delivery closed all 25 children. Verified PyPI wheel hashes,
installed the six packages below with the editor fixture on Linux x86-64
Python 3.12, and checked dependency metadata. Discovery returned 16
declarations plus the fixture. The scoped editor and partial alignment
probes passed. The protocol supports local batches. Standalone scheduler
and pipeline capabilities do not provide the missing Host lifecycle.
The published-package browser and wider producer checks remain open.

```text
Package Version Tag-commit Wheel-SHA256
caddforge-core 0.27.0 5cb1e672b5e8944c1379784dc66314a1f1210a7a b18885be76bdb980f9f521accae7f6f675dfd25ee6d1548edcfaeaae89cbad4e
caddforge-datascience 0.6.0 239c77c64dddc46924d5cc1fd3b8dbddf143e517 b28cf82f5373e753796b0ac8b1ebc6423c560e848a8c1fb9323a9662f1954aba
caddforge-descriptors 0.15.0 48c907d296b0796b56723e1d04c6753f098d41d4 d5c881514ea06fa1a056c5fc7c32a486ae36d353f748e007b7b62999e0596cd3
caddforge-gui 0.12.0 4e94dad348a64cce92938ff92c3bb450ae26b247 647d9264a9417c7143600d583d503cb74b4236a3d4ffdae42b811f92e88d61ca
caddforge-ml 0.6.0 5c113c7bc15ab5c73b2beb832d380e127f0755e4 8563db79c08fdf77005c89db9405e9263f7ad3b42b31166cda002b4a8c11c1a6
caddforge-qm 0.4.0 00a7f7e7c76f32d1f8fce59b6fc967251e4b8a14 8e2134537fc12a01d5a638229115d83adc9c5fb0df35ae8c0bf2f5c4f029ac09
```

Published Core passed the live upgrade and rollback with one API process.
Published selective installs passed two management and five workflow
browser cases. See [#296](plans/issue-296-qualification.md) for the
partial engine and planning evidence, missing dependencies and the
metadata warning. Complete integrated release qualification remains open.
