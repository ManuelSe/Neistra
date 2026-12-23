# Issue 242 — Molecular dynamics trajectory viewer

Authorized within agreed scope; not individually reviewed.
The owner requested planning and delivery of [ManuelSe/Neistra #242](https://github.com/ManuelSe/Neistra/issues/242)
and its required children through verified release, replies and cleanup.
Use docs/plans/issue-242-trajectories.md in isolated worktree issue-242-trajectories
on feat/issue-242-trajectories from master abab403569d6beade06e2dfc37c482c509b98048.
All issues below were open without comments at intake. The native hierarchy
also contains optional #256 and #257. Their descriptions and parent explicitly
defer synchronized playback and movie export. Analysis belongs to #243.
No native blockers or nested requirements appeared. The acyclic order below
uses the prerequisites written in each issue.

## Delivery ledger

Each linked contract is essential. C0 covers the plans, progress and D-301 only.
Validate local links and git diff --cached --check, commit and verify remote SHA.
Keep one integrated release so the reader, migration, application and installer
agree on the first durable trajectory format. Each checkpoint requires its own
focused checks, reviewed diff, commit and evidence before dependent work.

| Checkpoint | Contract | Requires | Stage |
| --- | --- | --- | --- |
| C1 [#244](https://github.com/ManuelSe/Neistra/issues/244) | [trajectory-benchmarks](issue-244-trajectory-benchmarks.md) | None | Measured locally, D-302 |
| C2 [#245](https://github.com/ManuelSe/Neistra/issues/245) | [trajectory-readers](issue-245-trajectory-readers.md) | #244 | Reader verified locally |
| C3 [#246](https://github.com/ManuelSe/Neistra/issues/246) | [trajectory-sources](issue-246-trajectory-sources.md) | #245 | Sources verified locally |
| C4 [#247](https://github.com/ManuelSe/Neistra/issues/247) | [trajectory-streaming](issue-247-trajectory-streaming.md) | #245, #246 | Streaming verified locally |
| C5 [#248](https://github.com/ManuelSe/Neistra/issues/248) | [trajectory-rendering](issue-248-trajectory-rendering.md) | #244, #247 | Presentation verified locally |
| C6 [#249](https://github.com/ManuelSe/Neistra/issues/249) | [trajectory-import](issue-249-trajectory-import.md) | #246, #247, #248 | Pairing verified locally |
| C7 [#250](https://github.com/ManuelSe/Neistra/issues/250) | [trajectory-player](issue-250-trajectory-player.md) | #249 | Playback verified locally |
| C8 [#251](https://github.com/ManuelSe/Neistra/issues/251) | [trajectory-transforms](issue-251-trajectory-transforms.md) | #249 | Transforms verified locally |
| C9 [#252](https://github.com/ManuelSe/Neistra/issues/252) | [trajectory-averaging](issue-252-trajectory-averaging.md) | #250, #251 | Locally verified |
| C10 [#253](https://github.com/ManuelSe/Neistra/issues/253) | [trajectory-workspace](issue-253-trajectory-workspace.md) | #250, #251 | Locally verified |
| C11 [#254](https://github.com/ManuelSe/Neistra/issues/254) | [trajectory-snapshots](issue-254-trajectory-snapshots.md) | #250, #251, #252 | Locally verified |
| C12 [#255](https://github.com/ManuelSe/Neistra/issues/255) | [trajectory-qualification](issue-255-trajectory-qualification.md) | #252, #253, #254 | Locally verified |

## Primary workflow and decisions

Start with a static reference, a solvated PDB/XTC pair and a PRMTOP/DCD
pair. Import Trajectory or drop files, correct ambiguous pairs, review atom
order warnings, counts and storage, then import with progress and cancellation.
Start paused on frame 1 with identifiable protein and ligand, hidden counts
and Show all. Keep the shared camera under D-154. Opening another player's
entry pauses the previous view without clearing the pocket or reference.
Restore last settled frame, range, display choices and validated selection
IDs per trajectory on reopen. Missing sources remain recoverable.

Dock one collapsible player below the canvas. Keep play, presented frame,
entry, averaging status and blocking warnings reachable. Use icons and
tooltips, scoped shortcuts and a settings popover. Distinguish requested and
presented samples during buffering. Pause during direct navigation. Inspect
a pocket, step, fit and average, pause, access recorded coordinates and
extract a separate editable entry. Test narrow panels at 320 CSS pixels,
841px layout boundary, both themes, 200% zoom, keyboard focus return,
touch, open Measurements and sequence, and no per-frame announcements.

Follow D-301. Preserve Å and ps with provenance and immutable particle
indices. Make whole before imaging or chronological unwrapping with replay
anchors, fit to fixed IDs by proper rotation, center the geometric centroid
and only then average contiguous samples. Reject unresolved mappings and
discontinuities. Preserve exact decoded samples for default extraction.
No new scientific inference from equal counts, missing time or playback rate.

Owner confirmed local Ryzen 7 8845HS with GPU-verified Radeon 780M Chromium,
reproducible generated large data and independently checked small fixtures.
Measure predecoded rendering first. Document misses and adopted thresholds
before choosing production readers or rendering. Record power and load.
Keep portable SwiftShader checks separate from hardware measurements.

Owner chose external links with explicit relinking on archive import and
streamed managed originals. Show external dependencies before export.
Add bounded trajectory archive handling with integrity checks, space checks,
cancellation and staged restore. Preserve ordinary archive limits. Plan
migration 0021 and archive schema 7 for trajectory-bearing state subject to
base recheck. Preserve lowest lossless output elsewhere. Refuse older writers
and lossy downgrade including reachable history. Back up database and artifacts
together and restore as a pair. Test D-300 launcher maintenance with large stores.

## Verification and publication

Run child commands as added. At milestone boundaries use frozen uv and pnpm
installs, Ruff, mypy, pytest, corepack pnpm test:dev, lint, typecheck, test,
build and e2e. Record exact results and limitations in child plans and progress.
C13 prepares an additive minor release after v0.51.0 (annotated d872c692
targeting f4ea8efa). Recheck collisions and compatibility before
`chore(release): prepare v0.52.0`. Update pyproject.toml, uv.lock,
apps/web/package.json, apps/api/src/neistra_api/main.py and archive_service.py,
release notes, deployment, format and scientific limitations.

Run the full DEVELOPMENT and VERIFICATION gate on clean final candidate and
again on exact merged master. Include migration roundtrip, actual v0.51.0
bilateral reader processes, intentional incompatibility checks, both archive
suffixes, standalone upgrade, native science, D-148 portable cold campaigns,
desktop and mobile inventory, existing exclusions and resource bounds.
Require full-diff self-review and all seven independent specialist agent
assessments on the same final candidate before application push. Reassess
changes, including rendered UI and the primary task. No strict timing claim
from portable checks.

Open “feat(trajectory): import, inspect and extract simulation frames” against
master with outcomes, deferrals, compatibility, evidence and references without
closing keywords. Resolve reviews, checks and findings before merge commit.
Verify ancestry and exact merged gate before annotated tag and release.
Publish setup, recovery, limits and evidence. Verify application ZIP, qualification
ZIP, checksum, package manifest and public update. Verify replies and close
children then parent, integrate receipts separately and clean only owned resources.

## Checkpoint history

The following notes record status at each checkpoint. See the
[release verification](#release-verification) for the final results.

C0 intake at abab4035. Headed Chromium 140.0.7339.16 reported ANGLE AMD Radeon
780M via WebGL2. This establishes browser availability only. All children share
the branch above. Candidate, review, PR, merge, tag, assets, closeout and cleanup
remain pending. C0 commit 38cdd336 verified remotely. C1 measured rendering before I/O,
then both codecs and integrated transfer. See #244 for misses. C1 commit 112b9cd8. C2 validated all four pairs. C2 commit 24430790. C3 exercised relinking and portable archives. C3 commit 252cfc43. C4 verified binary seeks and cache recovery. C4 commit 3d205d28. C5 retained full styles. C5 commit 73c83118. C6 paired independent entries. C6 commit c7c202a2. C7 verified playback. C7 commit 57765930. C8 verified display transforms. C8 commit fd83620e. C9 verified temporal averaging and live readouts. C9 commit 933b3d22. C10 verified workspace inspection. C10 commit 72606c42. C11 verified joined recordings and extraction. C11 commit 7fcc7fe3. C12 measured installed playback and recovery. C12 commit eec22249. C13 prepares v0.52.0. Full checks and reviews pending. Application changes remain local until the review gate.

### C14 — Review corrections

C13 commit 2cec6a68 was superseded during the Python gate after initial
specialist review. See D-313. Tests now cover spatial queries across
moving samples, Properties, minimization inputs, selection synchronization,
disconnected restore, keyboard import, active and inactive relinks and
delayed time jumps. The focused checks passed 67 backend and 238 frontend
cases, Ruff, mypy, TypeScript, ESLint and both Chromium profiles for the
extended import journey. Repeat specialist assessments and restart the
complete release gate on the corrected candidate.

### C15 — Qualify project history

All seven specialist agents passed 78bd3676. The full gate stopped at
Python with 6,231 passes and 65 failures from the prior project-service
digest. D-314 records the reviewed transition. The 172 focused fixture,
provenance and release recipe tests passed, including every original
and rejection of the previous service digest. Reconfirm all reviews
and run a fresh gate before publication.

### C16 — Preserve Project Browser row reuse

The complete frontend suite reproduced 1,000 unchanged row presentations
per matching filter prefix on e0e49006. The gate was interrupted before
publication. Stable callbacks and row-specific player state restored zero
presentations on all four prefixes. The original assertion and all 4,053
frontend tests passed, along with TypeScript and ESLint. Run the complete
fresh gate and all seven assessments on this commit.

### C17 — Verify movement controls after the panel opens

The first full run on 14cb5f7b lost its supervisor during an external
restart. The next passed 6,296 Python and 4,053 frontend tests, then
reported low contrast during the movement panel entry transition.
Check visibility and full opacity before the unchanged accessibility
audit. Both themes passed three times on each Chromium profile.
No application styles, accessibility thresholds or exclusions changed.

### C18 — Check keyboard focus on the resized toolbar

The desktop suite on 225fb225 passed movement contrast and stopped at
the measurement keyboard journey. The trace showed viewport resize
before the toolbar finished switching. Assert the layout-specific
launcher count and keyboard focus before pressing Enter. Keep actual
zoom, acquisition, accessibility and focus recovery assertions. The
journey passed three times per profile in both themes at 100% and 200%.

### C19 — Load the native viewer probes before exercising them

The desktop run on 802d99a3 passed zoom and reached the trajectory
identity case. The browser trace recorded a second navigation during
module loading. Import the identity and surface harnesses at page
startup and require readiness before evaluating each probe once.
Keep page error and molecular assertions intact. All eight trajectory
cases passed with a fresh dependency cache across both profiles.

### C20 — Verify the active toolbar before keyboard recovery

The desktop run on 71bb167a passed the trajectory cases, then failed
the viewer shortcut focus check. The trace showed focus starting 13 ms
after the viewport changed from 720 to 1280 pixels. Wait for the
responsive workspace to match the restored viewport and verify initial
focus before collapsing. Keep both shortcut recovery assertions.
All 12 focused desktop and mobile cases passed over three runs.

### C21 — Optional point playback

The user authorized an explicitly marked faster display during playback
after the full-style measurements missed the proposed rates. Extend
C5 and C6 with a session choice in playback settings. Retain full styles
by default. Limit point rendering to the active recording. Preserve
visibility, coordinates, timing, measurements, picks and camera. Restore
the latest full styles on pause, manual navigation, error, completion
and teardown. Measure throughput and restoration separately. Verify
the control in both browser profiles and rerun release qualification.

C21 passed 61 trajectory unit tests, eight desktop and mobile cases,
type checking, focused lint, production build and 24 accelerated
comparisons. [Measurements](../PERFORMANCE.md#optional-point-playback)
include switch times and the remaining 100,100-atom miss. See D-315.

### C22 — Keep keyboard focus and recover interrupted restoration

UI and UX review reproduced lost keyboard focus on Pause during the
return to full styles. Keep the control focusable but unavailable until
the restored draw completes. Architecture review identified a stale
preview risk if both departure cleanup attempts failed. Keep retry
ownership separate from the rendering choice. Recover full styles on
the next visit and ignore late cleanup from retired players.

The 61 focused tests, type checking, focused lint and build passed.
All eight browser cases passed across desktop and mobile, including
keyboard resume without refocusing and two injected cleanup failures.

### C23 — Make the inactive recording restore check deterministic

PR #286 merged at 4f7bee13 after all candidate checks and reviews
passed. Exact merge qualification stopped in the desktop browser run.
The trace showed that a draw advanced the second recording from index
1 to 2 before pause settled. The server saved index 2 and successfully
served index 2 after reload. The test waited for index 1.

Use fix/issue-242-trajectory-resume from the verified merge. After
exercising play and pause, press End, assert the last displayed frame
and independently check the persisted index. Require the same exact
response after reload. Keep timeouts, assertions on other behavior,
test inventory and exclusions unchanged. No application changes.
Withhold v0.52.0 through review and qualification of the correction
and its exact merge.
The affected test passed three times per profile, six passes in total.

## Release verification

[Issue #242 closeout](https://github.com/ManuelSe/Neistra/issues/242#issuecomment-8010819808) and the twelve required child replies were verified. All thirteen issues closed with
[v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0).
[PR #286](https://github.com/ManuelSe/Neistra/pull/286) delivered the viewer.
[PR #287](https://github.com/ManuelSe/Neistra/pull/287) corrected the
inactive restore test after the first merged run. Both received GitHub
Codex review without findings. Annotated tag object
`5a509be9d9f13401f32f019ef7b8266dc2465035` resolves to exact qualified
merge `0431eb175c28c78b9d168d600eb3c57fbe8b5d84`.

Corrected candidate aa85df43 and its merge passed all 43 steps. Each
had 6,296 Python and 4,061 frontend passes. Desktop Chromium passed
421 and mobile passed 362, preserving the 75 existing exclusions.
Both portable cold campaigns passed. The gate included migration
roundtrip, predecessor readers and refusal checks, archive compatibility,
native science, build, lint and types. Strict host timing remains
unqualified.

All seven specialist agents passed the integrated correction.
Scientific theory and implementation reviewed the display basis and
particle mapping. Architecture checked restoration ownership. Performance
checked the measured limitations. UI and UX verified keyboard recovery
after pause. Modeling reference checked the navigation workflow.
These assessments supplement the full diff and remote reviews.

The installed upgrade rehearsal covered injected failure rollback.
Public pinned and latest discovery agreed. Fresh installation passed
four HTTPS browser journeys. Updating an installed v0.51.0 store through
the public channel and retrieving five originals offline passed on Linux.
All four downloads matched GitHub digests and all 229 qualification
members verified.

| Download | SHA-256 |
| --- | --- |
| [neistra-v0.52.0-application.zip](https://github.com/ManuelSe/Neistra/releases/download/v0.52.0/neistra-v0.52.0-application.zip) | `13f956579b61217b7c3b70ae5dba30d50b09518388d9cee04d6e58e1d0b0627f` |
| [neistra-v0.52.0-qualification-packages.json](https://github.com/ManuelSe/Neistra/releases/download/v0.52.0/neistra-v0.52.0-qualification-packages.json) | `dd7a19f121e01d9c0304448d6a5b26b9fae3018bd2b394f080d96fd8be07b7a2` |
| [neistra-v0.52.0-qualification.zip](https://github.com/ManuelSe/Neistra/releases/download/v0.52.0/neistra-v0.52.0-qualification.zip) | `42915ec953de209dac25684c6f46ea8eb574c5af234ccddf09ef311cb1186f9c` |
| [neistra-v0.52.0-qualification.zip.sha256](https://github.com/ManuelSe/Neistra/releases/download/v0.52.0/neistra-v0.52.0-qualification.zip.sha256) | `29f7b09a74ca4693aa14469f6c0e9eb6d5b8508e281ca9d1790290dc3b48a092` |

See [measured rates](../PERFORMANCE.md#optional-point-playback) and
[scientific limits](../SCIENTIFIC_LIMITATIONS.md#simulation-trajectories).
Larger scenes missed proposed rates. Native Windows and macOS remain
unverified. Optional #256 and #257 and separate analysis #243 remain open.
