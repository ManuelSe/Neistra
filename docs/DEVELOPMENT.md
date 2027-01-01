# Development And Troubleshooting

The current Alembic head is 0021. Read the
[upgrade instructions](#upgrading-to-trajectory-storage-0021) before
opening an existing database. Earlier upgrade sections are historical.

### Trajectory settings and recovered graphs (0.53.0)

A direct loopback standalone launch enables local storage administration.
The development frontend uses a same-origin proxy and requires the private
key from `trajectories/settings.key` under the API data directory. A local
settings request creates the key. Keep that directory private and outside
publicly served paths. Do not expose the development server to the network.
Settings and access grants never travel in a project archive.

Database head 0021 and archive schema 7 remain unchanged. New PDB imports
can carry reviewed adjacency and versioned evidence in the normalized frame.
Use the current reader for those projects. The 0.52.0 reader rejects managed
archives when recovered bonds differ from the raw topology. Linked archives
can open offline there but relinking fails in that case. Never open an
upgraded live store with an older binary. It could display or extract raw
topology without the reviewed graph. Roll back with the complete database
and data directory saved together before upgrade.

### Upgrading to trajectory storage (0021)

Stop all processes that use the store. Back up the database and the data
directory together, including artifacts, trajectory copies and private
access grants. Keep linked originals separately. Apply the current migration
before starting the API or worker. The project table changes from
`project_documents_v6` to `project_documents_v7`. An older binary cannot
write the upgraded project table. Downgrade to 0020 is refused if the store
retains trajectory entries, history, checkpoint references or presentation
settings. Deleting the visible entry alone can leave those references.
For rollback, restore the complete pre-upgrade backup with its original
application version.

Archive schema 7 wraps the normal project ZIP, an ordered recording
manifest and streamed managed sources. Local grants stay on the source
machine. Import assigns new identities. Older readers must refuse these
archives. Both .neistra.zip and .molweave.zip are filename conventions.
The extension never changes the required reader. See
[storage and recovery](FORMAT_MATRIX.md#trajectory-storage-and-recovery).

The private JavaScript packages are `neistra` and `@neistra/web`. Workspace
commands below are unchanged. Python modules, environment variables and data
paths intentionally retain their compatibility names; see [BRANDING](BRANDING.md).
If a custom external script uses a package-name filter, update it to
the web name, for example `corepack pnpm --filter @neistra/web build`.
Run root scripts from the repository root without a package filter.

All commands run from the repository root. Python commands must use the
project-local `.venv`; do not install project packages into the system Python.

## Clean Setup

Required versions are Python 3.12, Node.js 22, Corepack, and Git. Create the
environment and install exactly the locked dependency graph:

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install uv
.venv/bin/uv sync --frozen
corepack prepare pnpm@10.15.1 --activate
corepack pnpm install --frozen-lockfile
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright install chromium
.venv/bin/uv run alembic upgrade head
```

`uv sync --frozen` installs the locked PDBFixer Git commit and scientific
packages. Network access is required only for initial dependency/browser
installation. The default managed state is `.neistra/`; it contains SQLite,
artifacts, job work directories, and worker state and is ignored by Git.

## Local Processes

The normal development startup applies pending database migrations, starts the
API, standalone job worker, and Vite client, waits for the API and web client to
be ready, and supervises their shutdown:

```bash
corepack pnpm dev
```

Open `http://127.0.0.1:5173`. Press Ctrl+C in the startup terminal to stop all
three services. Vite reloads frontend changes; the API deliberately retains the
tested non-reloading startup behavior and must be restarted after Python
changes.

For process-level troubleshooting, run the migration and three long-running
commands manually in separate terminals:

```bash
.venv/bin/uv run alembic upgrade head
```

```bash
PYTHONPATH=apps/api/src:packages/neistra_core/src:packages/neistra_demo_plugin/src \
  .venv/bin/uvicorn neistra_api.main:app --host 127.0.0.1 --port 8000
```

```bash
PYTHONPATH=apps/api/src:packages/neistra_core/src:packages/neistra_demo_plugin/src \
  .venv/bin/python -m neistra_api.worker
```

```bash
corepack pnpm --dir apps/web dev
```

Verify the API independently with:

```bash
curl --fail http://127.0.0.1:8000/api/v1/health
curl --fail http://127.0.0.1:8000/api/v1/jobs/definitions
```

The worker is required only for executing queued jobs. The project, import,
editing, export, and API workflows remain usable when it is stopped; queued
jobs stay queued.

### Structure editing execution

Model/selection editing captures an immutable input, runs scientific computation
in a spawned child and publishes through a fresh atomic project transaction.
Each API process admits one active edit and one bounded preview waiter. A busy
request returns `429 editing_busy` with `Retry-After: 1`; only previews may use
bounded automatic retry. Never automatically replay an Apply request.

| Setting | Default | Scope |
| --- | --- | --- |
| `NEISTRA_EDIT_PREVIEW_TIMEOUT_SECONDS` | 30 | Child computation deadline, including startup |
| `NEISTRA_EDIT_COMPUTE_TIMEOUT_SECONDS` | 300 | Apply child computation deadline, including startup |
| `NEISTRA_EDIT_WORKER_MAX_RSS_BYTES` | 4294967296 | Sampled child process-tree resident-memory budget |
| `NEISTRA_EDIT_CLEANUP_GRACE_SECONDS` | 2 | Graceful termination before kill/reap |

Settings require positive values and accept the established same-suffix legacy
aliases. The RSS budget does not qualify parent/aggregate memory or arbitrary-size
responsiveness. Large edits can briefly delay unrelated API scheduling during
parsing/publication; moving work into a thread does not guarantee an unstalled
event loop. Preserve the shared synchronous lock/check/commit boundary unless all
project writers receive a separately verified reservation contract.

Apply callers may send `X-Neistra-Edit-Attempt: <UUID>` and inspect
`GET /api/v1/projects/{project_id}/edit-attempts/{attempt_id}` after a lost response.
The process-local registry retains small identities/outcomes, with 128 records,
one fingerprint slot, no fingerprint queue and a one-hour completed-record TTL;
active/finishing records cannot expire or be evicted. Reusing a retained token
never executes it again. Missing/restarted/expired/different-process evidence means
unknown, not unapplied. This is ephemeral recovery, without a durable job or schema
migration. Failed filesystem cleanup can leave private staging residue while a
confirmed saved receipt remains saved; do not infer rollback from an HTTP error.

### Structure editor release qualification (0.32.0 candidate)

The issue #147 final gate adds actual preceding v0.31.0 retention for new fragment,
cut-preserving mutation and per-conformer torsion states. Run
`tests/support/structure_editing_reader_qualification.py run` with explicit current/
preceding roots, the verified tagged-source receipt, the owned venv Python and a
fresh external workspace. The current source must declare 0.32.0 consistently;
without a diagnostic flag the tool fails closed on another version. It runs three
separate actual-source processes, preserves raw command/history/allocator/original
proof, exercises both archive suffixes and refusal controls, and records module
paths/hashes. The old writer reexports current-authored new-state seeds; it does
not author new fragment operations. Rich/connectivity/opaque-job checks remain
separate required families. Run both candidate and exact merged-master gates before
publication. The feature plan and generated recipe retain exact command vectors.

## Validation

The complete release gate is:

```bash
.venv/bin/uv sync --frozen
corepack pnpm install --frozen-lockfile
.venv/bin/uv run alembic upgrade head
.venv/bin/uv run ruff check .
.venv/bin/uv run mypy apps/api packages/neistra_core packages/neistra_demo_plugin
.venv/bin/uv run pytest
corepack pnpm --dir apps/web lint
corepack pnpm --dir apps/web typecheck
corepack pnpm --dir apps/web test
corepack pnpm test:dev
corepack pnpm --dir apps/web build
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright test
```

These commands run portable correctness checks on battery or AC. All real
minimization, rendering and performance workflows still execute; strict elapsed-
time targets are additional reference-host qualification with
`NEISTRA_PERFORMANCE=1` (or `pnpm e2e:performance` for browsers). Invalid profile
values fail. Production deadlines, resource limits, chemistry and state checks
remain mandatory. See [performance qualification](PERFORMANCE.md) and D-148.

Playwright owns `.neistra-e2e/` and starts API port 8010, worker health port
8011, and Vite port 5173. Focus one workflow with, for example:

```bash
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright test \
  tests/e2e/release-journey.spec.ts --project=chromium
```

When those resources are already occupied by an intentionally running local
stack, focused evidence can use isolated values without changing repository or
CI defaults:

```bash
NEISTRA_E2E_API_PORT=8110 \
NEISTRA_E2E_WORKER_PORT=8111 \
NEISTRA_E2E_WEB_PORT=5273 \
NEISTRA_E2E_DATA_DIR=.neistra-e2e-isolated \
PLAYWRIGHT_BROWSERS_PATH=.playwright \
  corepack pnpm exec playwright test tests/e2e/polar-hydrogen-visibility.spec.ts
```

The data directory must be disposable and dedicated to that run. Record any
override with the evidence so it is not mistaken for the documented default
release environment. The configuration rejects invalid ports and data paths
containing spaces, shell metacharacters, parent traversal, or the filesystem
root before constructing any service command.

Use `.venv/bin/uv run pytest tests/scientific` for the chemistry/file-format
suite and `corepack pnpm --dir apps/web test -- jobs` for a focused component
run. Do not add `NEISTRA_ENABLE_TEST_ROUTES=1` to normal startup.

## Surface selection and hydrogen visibility compatibility (issue #145)

The [approved contract](plans/issue-145-surface-selection-hydrogen-toggle.md)
delivers stable 0.31.0 from 0.30.0. Surface activation becomes manager-only and
hydrogen styling includes existing graph-attached H. Original molecular state,
camera ownership and authoritative appearance fields remain; no migration,
dependency or wire-schema change is introduced. Head stays 0015 and portable
schemas remain unchanged. The client resolves and guards an explicit H operand;
heavy-only direct API requests retain their existing no-H refusal.

Use matching app components and back up the complete managed store before an
upgrade. Rollback to the actual qualified 0.30.0 reader needs no schema conversion
and restores its older interface behavior. The clean final-version candidate
passes actual tagged 0.30.0 producer/readers in both directions and both archive
suffixes, including deep retention and corruption controls. Exact merged-master
qualification also passes on released commit cc54cd32.

The feature evidence directory retains the explicit 33-step recipe/runner with
clean-start/source/log audits, unchanged 75-exclusion policy and actual tagged
0.30.0 producer/reader processes in both directions and archive suffixes. Run
complete fresh final-version candidate and exact merged-master gates before
publication; both pass for released 0.31.0. D-148's portable/strict separation and production resource/deadline
policies remain. Captured targets, large-scene measured limits and screenshots
are recorded in the feature plan; no performance speedup is promised.

## Authoritative minimization qualification (issue #137)

Use the [approved plan](plans/issue-137-authoritative-minimization.md) and
[retained evidence](assets/authoritative-minimization/README.md). Current normalized
connectivity must survive import/edit/viewer/calculation/publication exactly;
existing sparse projects are never silently repaired. Exercise actual native
quick and prepared engines, fixed/inactive rows, supplied chemistry, independent
force oracles, ambiguous publication responses, capability recovery, explicit
recapture and accessible controls. Preserve the performance policy above.

The committed `release-recipe.py.txt` and `qualification.py.txt` under the evidence
directory generate/run a fresh explicit candidate or exact-master recipe. Commit
the recipe and all source/tool changes before starting qualification. The runner
requires a clean start, records exact commands/environment and before/after
source identities, retains lossless hashed logs and stops on failure/source drift.
Use a new label and disposable paths for each attempt; failed attempts never
count as passing evidence. The complete gate includes frozen installs, disposable
upgrade/downgrade/upgrade, backend/frontend/static/build/supervisor/browser checks,
version/dependency/schema/license audits and legacy CLI checks.

Qualify actual tagged v0.28.1 source separately from current source using locked
dependencies, implementation-specific cwd/PYTHONPATH and asserted module paths and
versions in both producer and reader. The existing rich rebranding harness covers
scenes, surfaces, history and archive remapping. The current-connectivity harness
adds inferred and deleted edges/exclusions, original bytes, exact job/result and
model-artifact retention, save/Undo/Redo/allocation floors, and both archive
suffixes. A current reader must refuse Apply of a real completed unapplied 1.0.2
job without writing while preserving inspection/downloads. Old readers retain
new data but are not claimed to implement corrected behavior; never run new
queued jobs under old code. Repeat the complete gate and actual readers on the
exact merged master commit before tagging. No new migration is required from
0.28.1; retain the existing 0014 downgrade guards and back up the complete store.

## Viewer warning inspection qualification (issue #98)

The warning counter and details surface use existing current visible-entry
records; they add no API, migration, chemistry or persistent state. The
[approved contract](plans/issue-98-viewer-warning-details.md) and
[evidence index](assets/viewer-warning-details/README.md) define qualification.

```bash
corepack pnpm --dir apps/web exec vitest run \
  src/test/viewer-warning-details.test.tsx \
  src/test/structure-loading.test.tsx \
  src/test/interactive-transform-controls.test.tsx
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright test \
  tests/e2e/viewer-warning-details.spec.ts \
  tests/e2e/viewer-warning-details-zoom.spec.ts
```

Use dedicated stores/ports as above. Native checks retain real import warnings,
unchanged originals/projections/history, active movement, keyboard/touch layout,
long-list scrolling and actual extension-driven browser zoom. The deterministic
500-record fixture qualifies presentation only. Desktop zoom has one explicit
mobile-emulation exclusion; ordinary native feature cases run in both layouts.
Complete release gates and actual preceding readers remain separate requirements.

For the 0.28.1 correction, no database or archive conversion is needed from 0.28.0.
Both archive suffixes retain identical schema semantics. Back up the complete
managed store before deployment changes; matching preceding components provide
rollback without a schema downgrade. Actual tagged 0.28.0/final 0.28.1 readers,
migration round trip and complete clean candidate/exact-master gates must pass
before publication. Application version metadata identifies the producer; it does
not replace the retained structural schema boundary.

## Detached presentation qualification (issue #97)

The lightweight presentation entry uses local canvas capture and a same-origin
owner bridge; it does not start another renderer, project query client or job
session. Keep source visibility/resolution limits explicit and preserve D-151.
No database, API, scientific-model or dependency change is required. The
[approved contract](plans/issue-97-detached-presentation-viewer.md) and
[evidence index](assets/detached-presentation/README.md) record checkpoint status.

Focused native workflow and ordinary headed desktop commands:

```bash
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright test \
  tests/e2e/detached-presentation.spec.ts \
  tests/e2e/detached-presentation-workflows.spec.ts \
  tests/e2e/detached-presentation-resources.spec.ts \
  tests/e2e/detached-presentation-zoom.spec.ts --project=chromium
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright test \
  tests/e2e/detached-presentation-workflows.spec.ts --project=chromium \
  --headed --grep 'maps the leader pointer'
```

Use dedicated data/ports as above, the locked native toolchain for minimization,
and an available desktop display for the headed invocation. The user explicitly
removes separate physical-monitor testing; ordinary movement/maximization/
fullscreen and unequal viewports satisfy that amended requirement. Tests retain
real WebGL/media frames, scientific invariants, initial failures and exact actual
browser zoom; mocks alone cannot qualify capture. Full release gates and actual
preceding-reader compatibility remain independent requirements.

## Technical rebranding qualification (0.27.0)

The [issue99 contract](plans/issue-99-compatible-technical-rebranding.md) and D-150
cover namespace aliases, canonical configuration, in-place store discovery and
archive naming. Defaults are resolved by shared Python settings; setup commands
must not force a fresh root over a legacy store. Use explicit isolated settings
for qualification and explicit legacy data/database settings for old binaries.
New-name and legacy-named exports share identical bytes; old HTTP readers require
the legacy filename. Schemas/head/dependencies and scientific algorithms remain.

The reproducible24-step candidate/master recipe and runner are retained under
[technical rebranding evidence](assets/technical-rebranding/). It includes the
complete gate above, fresh upgrade/downgrade/re-upgrade, schema/version/dependency/
name audits, legacy CLI and actual taggedv0.26.2/current producer/readers in both
directions. The additional reader wrapper executes each checkout's actual API/core
and existing rich history/selection/surface/job helpers and verifies HTTP suffix
behavior. The clean candidate passes all24 steps with actual final-version readers; exact
merged-master qualification remains independently required. D-148 portable policy remains binding.

## Application-owned viewer compatibility (0.26.2)

Issue #96 changes viewer composition, transient loading/resource lifecycle and
invalidation of native double-click history after physical camera changes.
Projection jitter
keeps the camera/selection semantics intact.
Orientation axes remain enabled by explicit user guidance. Native screenshot/
settings UI is removed; application-owned image export is #128. The complete Mol*
notice ships at `/licenses/molstar.txt`; no native viewer branding is required by
this application interface. See [third-party notices](THIRD_PARTY_NOTICES.md) and
the [approved feature contract](plans/issue-96-application-owned-viewer.md).

No dependency, database migration, persisted-schema, HTTP/job/plugin or scientific
model change: head 0014, project/viewer/archive 2 and normalized/selection/component 1
remain. Upgrade normally from compatible 0.26.x; matching older app components
can read retained projects/archives without schema downgrade or data stripping.
Back up the complete managed store before deployment changes. Application version
metadata records provenance, not structural compatibility. Complete candidate
and exact merged-master gates and actual tagged v0.26.0/final 0.26.2 reader processes
in both directions are mandatory before publication. Keep D-148's portable and
strict reference timing profiles distinct. Qualification status lives in the plan.

Qualification is complete on both clean candidate and exact merged master
`e1cae49a9655a4a48a72c25f36bbd45db0273423`; see [release receipts](assets/application-owned-viewer/c4-publication.json)
and [reader/gate summary](assets/application-owned-viewer/c4-merged1-summary.json).
Stable v0.26.2 is published. Later documentation receipts preserve those runtime/
test/version/lock bytes and never retarget the annotated tag. Archives retain
current state; Undo history remains in the complete managed store.

## Workspace protein sequence compatibility (0.26.0)

Issue #95 changes frontend navigation and application version metadata. The
[sequence guide](SEQUENCE_VIEWER.md) and [approved contract](plans/issue-95-workspace-sequence-viewer.md)
record behavior and qualification status. No migration or schema changes are
introduced: head 0014, project/viewer/archive2 and normalized/selection/component1.
Use current clients for the docked interface; older clients retain existing
molecular/project/archive contracts and ignore the extra browser presentation
preference. Scroll/focus and anchors remain transient. Back up complete managed
data before changing deployments; no schema downgrade is needed.

Final candidate and exact merged master must pass the complete release gate,
locked native toolchain and unchanged budgets, followed by actual detached tagged
v0.25.0↔final 0.26.0 producer/reader processes. Reuse
`tests.support.selection_reader_qualification` with separate disposable stores,
explicit module roots and `--implementation-root`, `--expected-version`,
`--data-dir`, and `--evidence` arguments. The issue #95 release recipe preserves the
existing 20 steps and also hashes supervisor scripts. No runtime installation,
model update or user-managed-data repair is part of this feature. The clean
[candidate gate](assets/workspace-sequence-viewer/c3-candidate4-gate.json) passes all
20 steps and both actual-reader directions; [exact merged master](assets/workspace-sequence-viewer/c4-merged1-gate.json)
repeats them before stable v0.26.0 publication. [Publication receipts](assets/workspace-sequence-viewer/c4-publication.json)
verify the exact annotated tag, public evidence and issue reply.

## Protein residue navigation compatibility (0.25.0)

Issue #94 changes frontend browsing/selection and release metadata only. No new
migration or schema is introduced: head0014, project/viewer/archive2 and
normalized/selection/component1 remain. Expansion and residue-range starts are
session state; reopening a named selection/scene restores references without an
anchor. Matching0.24.1 clients/APIs retain the qualified persisted data and archives;
older interfaces do not gain new gesture-authoring behavior. Back up the complete
managed directory before changing deployments. No schema downgrade is needed.

Final compatibility qualification uses actual detached tagged0.24.1 modules and
final0.25.0 modules in separate processes/stores, with explicit PYTHONPATH and
`tests.support.selection_reader_qualification produce` then `read` in both
directions. Supply `--implementation-root`, `--expected-version`, `--data-dir`,
and `--evidence` for each process; metadata-only fixture assertions do not replace
actual-reader execution. Candidate and exact-master results belong in the feature
plan before claiming release compatibility.

## Configuration

Renamed settings use `NEISTRA_*`; each accepts the same-suffix `MOLWEAVE_*`
alias. The already established `NEISTRA_PERFORMANCE` policy remains unchanged.
An explicitly present canonical value wins, including invalid values which
fail validation instead of falling back. Conflicts log setting names without
values. Limits and boolean flags keep their production meaning; flags use0/1.
This includes API/worker settings, supervisor/E2E ports and native toolchain/cache/
resource settings. The supervisor leaves data/database discovery to the shared
Python resolver used by API, worker and Alembic.

With no explicit paths, an existing `.molweave` or `.neistra` root is reused in
place; competing roots require `NEISTRA_DATA_DIR`. Fresh installations use
`.neistra/neistra.db`. Existing `molweave.db` files are recognized in selected
roots. Competing database filenames require `NEISTRA_DATABASE_URL`; unreadable,
broken-link, invalid or nonempty database-less stores fail without creating a
replacement. Explicit database URLs may intentionally select another location.
No store is automatically moved, merged, copied or renamed. Stop services before
manual relocation and preserve the entire database/artifact root together.
Rollback to an older release uses its `MOLWEAVE_DATA_DIR` and
`MOLWEAVE_DATABASE_URL` settings to point to a new-name store explicitly.


`NEISTRA_DATA_DIR` changes the managed root. `NEISTRA_DATABASE_URL` can
replace the default SQLite URL. `NEISTRA_API_PORT` and `NEISTRA_WEB_PORT`
change the single-command supervisor ports from their defaults of 8000 and
5173; the Vite proxy follows the selected API port unless `VITE_API_TARGET` is
set explicitly. Import/archive byte limits, atom warning/hard limits, worker
polling, plugin allowlist/targets, and optional worker health port are defined
in `apps/api/src/neistra_api/settings.py`. API and worker must use the same data
directory and plugin configuration.

## Troubleshooting

### Migration or database errors

Stop API and worker, confirm both use the same `NEISTRA_DATA_DIR`, then rerun
`.venv/bin/uv run alembic upgrade head`. For a
disposable development reset only, remove `.neistra/` and migrate again. Do
not remove a state directory containing projects that must be retained.

### API unavailable in the browser

Check `/api/v1/health`, inspect the Uvicorn terminal, and confirm port 8000 is
free. Vite proxies `/api` and `/ws` to `http://127.0.0.1:8000` by default; set
`VITE_API_TARGET` when using another API address.

### Single-command startup exits

Read the final prefixed service error. The supervisor exits if migration fails,
if a configured port is already occupied, or if any child process stops. Run
the manual commands above when a service needs to be diagnosed independently.
Missing-environment and missing-dependency errors include the exact one-time
setup command to run.

### Jobs remain queued

Start the worker with the same `PYTHONPATH`, data directory, and plugin
allowlist as the API. `/api/v1/jobs/definitions` confirms API discovery. A
registry mismatch fails the claim explicitly instead of running unknown code.

### WebGL unavailable or blank viewer

Enable browser hardware acceleration and WebGL, update the graphics driver,
and reload. Stored molecular data is independent from Mol*. Headless tests use
Chromium SwiftShader flags from `playwright.config.ts`; a nonblank canvas is
asserted by pixel reads.

### Native scientific package installation fails

Confirm Python is exactly 3.12 and rerun the frozen sync on a supported
platform. The lock expects binary-compatible NumPy, SciPy, RDKit, OpenMM,
Gemmi, and the pinned PDBFixer source. Do not silently substitute dependency
versions; those are scientific changes requiring fixture review.

### Playwright cannot bind ports or find Chromium

Stop existing processes on 5173, 8010, and 8011, install the pinned browser with
the command above, and rerun. If pnpm's default store is unavailable, use the
same explicit `--store-dir` on install and subsequent pnpm commands.

### Import or export is rejected

Read the structured error and warnings in the UI/API. Filename extension,
UTF-8 validity, request/file limits, atom limits, malformed chemistry, and
known export losses are enforced. Lossy export requires explicit
acknowledgement; the immutable original remains downloadable.

### Selection appearance migration (0.6.0)

Back up the managed data directory, stop API and worker, then run the normal
`alembic upgrade head` command before starting 0.6.0. Migration 0010 adds empty
appearance collections to live, checkpoint, scene and retained command settings.
It does not rewrite normalized molecular artifacts or uploaded originals.
Supported older projects and archives remain readable; an older application is
not guaranteed to read new appearance data.

Downgrade to 0009 is allowed only when every retained appearance collection is
empty. Undo history or a named/checkpoint scene may retain non-default data after
resetting current display. The migration refuses such a downgrade before writing
changes. Use a pre-upgrade backup to roll back without discarding retained state;
do not manually delete history to bypass the guard.


## Compact selection styling (0.6.1)

This release changes presentation and transient palette state only. Upgrading from
0.6.0 requires no new migration; Alembic head remains 0010. Keep the documented
upgrade command for earlier databases. Application/API/archive version metadata
advances together to 0.6.1; schema major 1 and appearance wire formats are unchanged.
The issue #34 plan records focused and complete release gates and compatibility
checks, including archive application versions 0.5.0 and 0.6.0.

## Selection surface migration (0.7.0)

Back up the managed data directory before upgrading. Migration 0011 adds a null
surface-membership default throughout live entries, checkpoints, scenes and
retained command actions. Run `.venv/bin/uv run alembic upgrade head` against the
intended application data directory. Existing originals and normalized artifacts
are unchanged; older projects/archives remain readable by the new application.

Downgrade to 0010 is allowed only when **every retained surface value is null**.
A removed surface can remain in undo history, checkpoints or scenes, so removal
alone is not a safe downgrade procedure. Refusal leaves stored state unchanged.
After using the feature, restoring the pre-upgrade backup is the reliable rollback;
do not edit SQLite JSON or silently discard history. Older applications are not
guaranteed to preserve newly exported surface settings. Frontend geometry is not
persisted and is rebuilt from stable memberships and current molecular artifacts.


## Atomic-detail visibility migration (0.8.0)

Migration 0012 adds `selection_hidden_atoms: []` to all retained viewer-settings
paths, including nested checkpoint scenes and forward/inverse commands. Upgrade
with the existing `alembic upgrade head` command against the intended data directory,
after retaining a pre-upgrade backup. Original uploads and normalized artifacts
are unchanged; schema majors remain 1.

Downgrade to 0011 is allowed only when **every retained hidden mask is empty**.
Showing all currently hidden atoms is insufficient if history/scenes/checkpoints
can restore a nonempty mask. Refusal prevalidates all locations before writing.
Restore the pre-upgrade backup when needed; do not strip history or edit database
JSON to evade the check. New readers accept older archives with absent masks;
older readers are unsupported for new visibility-bearing archives. Migration tests
cover upgrade, safe downgrade/re-upgrade, every refusal path and metadata invariance.

## Pocket-definition migration (0.9.0)

Migration 0013 adds nullable saved pocket definitions throughout live and retained
viewer state. Upgrade existing databases with `uv run alembic upgrade head` after
backing up the database and artifact directory. A lossless downgrade to 0012 requires
**every** live/checkpoint/scene/forward/inverse pocket field to be null. The migration
checks all locations before modifying any and refuses otherwise. Removing the
visible pocket is insufficient while history retains it; restore a pre-upgrade
backup rather than stripping references. Prior archives load with null pockets;
new pocket-bearing archives require a compatible reader. See PROJECT_SCHEMA and
D-069 for the unchanged current-snapshot archive boundary.

## Structure membership compatibility (0.10.0)

No new migration is introduced; Alembic head remains 0013. The revisioned membership
endpoint is additive. Existing nullable entry group IDs, EntryGroup records and
`entries.group` history actions retain their shape. Current project/normalized/API/
archive schema majors remain 1. Empty groups and membership round-trip through
archives with IDs remapped; archive history remains database-local.

Reverting this feature's controls/endpoint to 0.9.0 needs no data stripping or
schema downgrade. The preceding service understands the retained grouping actions.
Earlier pre-0.9 readers retain their existing pocket/visibility limitations;
organization compatibility does not waive those scientific-state constraints.
Grouping preserves uploaded and normalized bytes and entry modified-date sort keys.
D-072 preserves membership timestamps; D-073 keeps derived dirty flags on response
copies, avoiding ORM writes through reads and checkpoint saves. See GROUPS.md and the issue #9 feature plan for scope,
interaction semantics, evidence and release blockers.

## Viewer toolbar compatibility (0.12.0)

Toolbar access and temporary navigation introduce no API, persisted draft,
scientific transform, history, archive or database changes. Head remains 0013;
contract majors remain 1. Existing atomic selection transforms are reused.
Use the actual v0.11.0 checkout as the preceding reader; repeat qualification
with final v0.12.0 producer metadata before publication. The executable helper
checks exact coordinates/original hashes, retained multi-entry undo/redo,
save/reexport, archive import (history intentionally omitted) and unchanged jobs.

```bash
git worktree add --detach /tmp/neistra-reader-011 v0.11.0
MOLWEAVE_DATA_DIR=/tmp/neistra-toolbar-reader .venv/bin/uv run alembic upgrade head
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src \
  .venv/bin/python -m tests.support.transform_reader_qualification produce \
  --data-dir /tmp/neistra-toolbar-reader --evidence /tmp/neistra-toolbar-producer.json
PYTHONPATH=/tmp/neistra-reader-011/apps/api/src:/tmp/neistra-reader-011/packages/molweave_core/src:/tmp/neistra-reader-011/packages/molweave_demo_plugin/src \
  .venv/bin/python -m tests.support.transform_reader_qualification read \
  --data-dir /tmp/neistra-toolbar-reader --expected-reader 0.11.0 \
  --evidence /tmp/neistra-toolbar-reader.json
git worktree remove /tmp/neistra-reader-011
```

Use fresh disposable directories, never a user's project. Rollback to the
qualified v0.11.0 requires no schema downgrade or data stripping. Historical
qualifications below do not certify readers predating their supported schemas.
Detailed results: [issue #46 plan](plans/issue-46-viewer-transform-toolbar.md).

## Interactive movement compatibility (0.11.0)

The typed selection-transform endpoint is additive. No database migration or
persisted draft is introduced; head remains 0013 and project, normalized, API and
archive majors remain 1. Committed multi-entry movement reuses existing
`coordinates.transform` / `entry.coordinates` forward and inverse actions and
immutable normalized artifacts. Original uploads and submitted job inputs remain
unchanged. Archives capture applied current state, with remapped IDs and no
portable undo history. Format-specific molecular exports retain their existing
precision/loss reporting; previews are never exported.

The previous-release reader qualification uses the actual `v0.10.0` API/core/plugin
checkout in a separate process, with the unchanged pinned scientific dependencies.
It opens the candidate's SQLite/artifact directory, checks exact coordinates and
original hashes, undoes/redoes the retained multi-entry command, saves/re-exports,
and imports the candidate archive. Existing completed jobs remain unchanged.
`tests/support/transform_reader_qualification.py` produces executable evidence;
see the [feature plan](plans/issue-4-interactive-selection-transform.md) for runs
and the version of each producer. Qualification must be repeated after updating
the candidate producer version.

Example from the repository root, using fresh qualification data and a detached
previous-release worktree (never a user's project):

```bash
git worktree add --detach /tmp/neistra-reader-010 v0.10.0
MOLWEAVE_DATA_DIR=/tmp/neistra-movement-reader .venv/bin/uv run alembic upgrade head
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src \
  .venv/bin/python -m tests.support.transform_reader_qualification produce \
  --data-dir /tmp/neistra-movement-reader --evidence /tmp/neistra-producer.json
PYTHONPATH=/tmp/neistra-reader-010/apps/api/src:/tmp/neistra-reader-010/packages/molweave_core/src:/tmp/neistra-reader-010/packages/molweave_demo_plugin/src \
  .venv/bin/python -m tests.support.transform_reader_qualification read \
  --data-dir /tmp/neistra-movement-reader --expected-reader 0.10.0 \
  --evidence /tmp/neistra-reader.json
git worktree remove /tmp/neistra-reader-010
```

Reverting movement controls/endpoint to the qualified 0.10.0 reader requires no
schema downgrade or data stripping. Readers predating pocket/visibility support
retain their existing limitations; this check does not waive them. Restore a
pre-upgrade backup when downgrading those earlier schema features rather than
stripping retained history or scientific settings.


## Compact transformation correction compatibility (0.12.1)

This patch changes presentation and transient focus restoration, including an
existing group-action return-focus race. No scientific algorithm, API, archive or
database change; head remains0013 and schema majors 1. All five version sources
advance together without dependency updates. Run the complete release gate above
on the clean candidate and exact merged master before tagging.

Qualify the actual tagged v0.12.0 reader with the existing two-process helper, using
a fresh disposable data directory and a detached reference checkout. Replace the
prior example's reader path/tag with `/tmp/neistra-reader-012` /`v0.12.0` and use
`--expected-reader 0.12.0`. The 0.12.1 producer must be final before qualification.
Check exact coordinates/originals, retained batch undo/redo, save/reexport, archive
import without portable history and unchanged completed jobs. Rollback to that
qualified 0.12.0 needs no data stripping or schema downgrade; earlier migration
restrictions still apply. See the [correction plan](plans/issue-46-compact-transform-controls.md).

## Molecular interaction qualification

Contract: [issue #49 plan](plans/issue-49-molecular-interactions.md). Focused core/API
checks include `tests/unit/test_interactions.py`, `tests/scientific/test_interactions.py`
and `tests/integration/test_interactions.py`; frontend ownership tests are
`src/test/interactions.test.ts`. Browser specs `interactions.spec.ts` and
`interactions-lifecycle.spec.ts` inspect actual batched native geometry, H-bond pixels,
cache/request behavior, immutable artifacts and project/scene/preview lifecycles.
The existing `rebranding-zoom.spec.ts` supplies real browser zoom qualification.

When an existing development server occupies default ports, set
`MOLWEAVE_E2E_WEB_PORT=5183`, `MOLWEAVE_E2E_API_PORT=8020`,
`MOLWEAVE_E2E_WORKER_PORT=8021` and a disposable absolute
`MOLWEAVE_E2E_DATA_DIR` alongside the documented Playwright command. Run timing
without a profiler or concurrent build. Keep diagnostic failures separate from
passing evidence. Final0.13.0 candidate and exact mergedbf29b9a have passed the
complete release gate and actual tagged0.12.1 reader qualification; [recorded
evidence](assets/molecular-interactions/c5-merged-gate.json). Future releases must
repeat those gates against their final producer. No migration or
state stripping is needed for rollback to qualified v0.12.1; transient choices reset.

## Interaction correction compatibility (0.13.1)

Issue#55 repairs native buffers/current group counts and marker/toolbar presentation,
with independently qualified existing chemistry. It adds no API, database, archive
or normalized-state field. Head remains0013 and schema majors1; dependencies are
unchanged. All five versions advance together to0.13.1. Run the complete release
gate on the clean candidate and exact merged master.

Use the existing two-process `tests.support.transform_reader_qualification` helper
with final0.13.1 producer metadata and an actual detached `v0.13.0` checkout at
`/tmp/neistra-issue55-reader-013`, passing `--expected-reader 0.13.0`. Dedicated
fresh data verifies exact coordinates/originals, retained Undo/Redo, save/re-export,
archive import without portable history and unchanged completed jobs. Qualified
rollback needs no downgrade/data stripping, but restores the old rendering defect.
Earlier migration guards still apply. [Contract](plans/issue-55-interaction-corrections.md).
Restart services and reload the workspace on upgrade/rollback to reset transient
interaction caches. Rollback restores both the native renderer defect and the
old contradictory-acid assignment limitation. Persisted compatibility is unchanged.

## Notification timeout compatibility (0.13.2)

Routine application notices expire after ten seconds; errors, warning-bearing
summaries, and action-required movement guidance remain visible. Focused notices
wait for keyboard focus departure. Existing detailed warning/status displays retain
their lifecycles. No new migration or persisted preference is introduced; head 0013
and project/normalized/archive majors 1 remain. Update all five version sources
without dependency upgrades and run the complete candidate and exact merged gates.

Use `tests.support.transform_reader_qualification` with final 0.13.2 producer
metadata and an actual detached v0.13.1 checkout (`--expected-reader 0.13.1`),
with fresh disposable data. Check exact originals/coordinates, retained Undo/Redo,
save/re-export, current-state archive import, and completed jobs. Existing exhaustive
archive tests also cover preceding producer provenance. Qualified rollback needs
no downgrade/data stripping; reload the frontend to restore the old notice lifetime.
The [approved plan](plans/issue-56-viewer-notification-timeout.md) and its evidence
log govern release blockers and verification.


## Upgrading exact ligand designation (0016)

Stop API and worker processes, back up the complete managed directory (database
and all artifacts), then run `.venv/bin/uv run alembic upgrade head` using the
matching application environment. Deploy the matching client and API together.
Migration 0016 renames the root project table to `project_documents_v3`, introduces
entry-owned designation and bounded depiction-cache tables, and upgrades checkpoint
and retained entry snapshots. It preserves uploaded bytes and existing command
positions/redo branches. Project and archive schemas advance to 3; viewer remains
2 and normalized/selection/component schemas remain 1.

This is an explicit serialization boundary: actual 0.35 code cannot safely author
schema-3 state. Do not run it against the upgraded live store. Schema-1/2 archives
remain validated import inputs to the new application; schema-3 exports require a
schema-3 reader. Archives are current-state snapshots and omit portable Undo history.

`alembic downgrade 0015` validates every retained live/checkpoint/history designation
before mutation. It refuses any nondefault intent, including Clear and automatic
assessment, or any retained ligand command. Clearing a choice does not restore the
untouched unresolved default. Use the complete pre-upgrade backup for rollback when
the guard refuses; do not delete designation fields or history. Default-only
roundtrip is supported. Further downgrade retains earlier surface/camera guards.

Opening a migrated project may perform one bounded revision-locked recognition of
unresolved legacy entries. This records an assessed baseline while preserving
existing user history/redo; manual Use/Clear remains undoable. After recognition,
the store may no longer satisfy default-only downgrade conditions. Depictions are
derived disposable drawings; their absence or failure does not erase exact intent.

## Upgrading the shared camera preference (0015)

Stop the API and worker and back up the complete managed directory before
`.venv/bin/uv run alembic upgrade head`. Migration 0015 creates one installation
presentation table; no project, checkpoint, history, scene, artifact or uploaded
file is rewritten. Deploy the matching client and API together for the new
workspace presentation endpoint. Project/viewer/archive schemas remain 2 and
normalized/selection/component schemas remain 1.

From 0015, `alembic downgrade 0014` drops only the automatic camera preference.
Project/history/artifact data is preserved. Restore the complete backup if that
preference must also be retained. Browser recovery data is origin-local and is not
a substitute for a managed-store backup. Older 0014 downgrade guards remain
unchanged when reverting further. Upgrading again starts with no server preference;
validated browser recovery may require explicit confirmation against that new base.

The remembered view is global across entries and projects, excluded from archives,
and does not advance molecular revisions or history. **Fit all visible**, **Focus**,
projection and named scenes are explicit camera actions; imported or newly shown
molecules preserve the current view. A pristine installation fits once only after
its first real geometry is drawable. On failure, use the independent view recovery
row; **Retry** reconciles first, while **Save current view** explicitly replaces a
conflicting saved view. Both network and browser storage must work for full
interruption recovery. If a stored pose cannot render in the current viewport,
adjust the view or use Fit; the viewer remains usable.

## Upgrading independent surfaces (0014)

Stop API and worker processes before upgrading. Back up the complete managed data
directory, including SQLite and artifacts, before `alembic upgrade head`. Migration
0014 converts live settings, saved checkpoints/scenes, and retained forward/inverse
history to project/viewer schema 2 without rewriting molecular files. Keep client
and API deployments together: `/api/v1` remains, but schema-1 viewer writes and
obsolete singleton surface endpoints are no longer writable contracts.

Schema-1 archives remain importable after strict validation and conversion. New
exports use manifest schema 2 and require an upgraded reader. Keep pre-upgrade
archives/backups when older readers must remain usable. Downgrade prevalidates all
retained snapshots and refuses any surface objects or empty ordinary representation
sets; removing live objects does not erase historical ones. Restore the complete
pre-upgrade backup to roll back safely. Do not delete history or edit database JSON
to bypass refusal. Actual tagged v0.13.2 producer/reader qualification is recorded
in the issue #57 feature plan before release.


## Compact navigation compatibility (0.15.0)

This minor release adds compact entries and independent virtual component browsing.
Restart services and reload the workspace on upgrade/rollback to reset transient
browsing state. No new migration is needed from0.14.0: head0014, project/viewer/
archive2 and normalized/selection1 remain. Only split/collapse preferences persist;
older clients ignore additive browser preferences. Molecular state and originals
are unchanged. Rollback to qualified0.14.0 needs no downgrade/data stripping and
restores its previous browser layout. Earlier0014 downgrade guards remain in force.

Run the complete candidate and exact merged-master release gates above. With fresh
disposable data, run `tests.support.navigation_reader_qualification produce` from
the final0.15.0 checkout, then `read --expected-reader 0.14.0 --reader-root <tagged-tree>`
with actual detached v0.14.0 API/core/plugin paths first on PYTHONPATH. The harness
asserts the implementation paths, original bytes/coordinates, retained Undo/Redo,
completed jobs, exact scenes/three surfaces, save/reexport, archive history omission
and cross-entry pocket seed remapping. Provenance-string archive tests are
additional coverage, not evidence of an actual old reader.

See [approved contract](plans/issue-59-compact-project-navigation.md),
[user guidance](PROJECT_NAVIGATION.md), [accessibility](ACCESSIBILITY.md) and
[performance](PERFORMANCE.md) for qualified layouts, keyboard semantics and limits.


## Selection editing compatibility (0.16.0)

Upgrade client and API together to use the additive selection-edit endpoint and
compact controls. No new migration is required: head0014 and project/viewer/archive
schemas2, normalized/selection1 remain unchanged. Preserve a full managed-data
backup (database, artifacts and worker state) before changing application versions.

Edits use ordinary immutable artifacts, monotonic IDs and existing generic
molecular-history actions. Originals and completed jobs remain unchanged. The
actual taggedv0.15.0 reader passes both final0.16.0 candidate and exact released
master qualification; see [release evidence](assets/molecular-editing/c5-merged-gate.json).
Runtime rollback to that qualified reader removes the new controls/route but retains edited structures and
old generic Undo/Redo/archive operations, without a schema downgrade or stripping
history. Existing0014 downgrade guards still apply for earlier schema readers.
Do not run incompatible client/server versions concurrently against one data store.

Scientific eligibility, initial H preparation, fixed geometry/stereo limits and
explicit retry after an artifact read failure are documented in
[MOLECULAR_EDITING](MOLECULAR_EDITING.md). A successful edit is already stored even
if subsequent rendering/refetch fails; retry the read rather than repeating the
mutation blindly. Release evidence and publication state live in the
[feature plan](plans/issue-69-compact-molecular-editor.md).

## Direct molecular modeling compatibility (issue #74)

Direct normalized-record editing adds no migration: Alembic head0014,
project/viewer/archive2 and normalized/selection1 remain. Existing helper HTTP
semantics persist; new direct endpoints and version1 `neistra_modeling` metadata
are additive. Generated entries have nullable original/source fields; empty entries
remain editable and archiveable. Native archives retain unknown chemistry and
explicit native bond exclusions. Chemical exports may require loss acknowledgement
or refuse an unrepresentable draft; never alter canonical state to force export.

Run `tests.support.modeling_reader_qualification produce` with candidate API/core/
plugin paths and fresh migrated data, then `read --expected-reader 0.16.0
--reader-root <detached-v0.16.0-checkout>` with that checkout's paths on PYTHONPATH.
The harness verifies implementation module locations and actual producer versions.
It qualifies rich existing jobs/scenes/surfaces/originals, direct generic Undo/Redo,
unknowns/exclusions, generated empty archives/re-export and multiconformer/alternate
sites. It separately asserts expected old aromatic-renderer/helper refusals.
Repeat with the final version on both clean candidate and exact merged master.
Back up complete managed data before rollback; data retention does not certify
old rendering, the new UI or helper eligibility. No automatic stripping/repair.

D-104 additionally qualifies monotonic IDs after undoing and redoing entry creation.
Retained generic entry.create snapshots carry higher allocator floors in the same
transaction; current direct/legacy editors consult bounded historical evidence.
The old reader retains these produced floors, but its future authoring does not
implement the new propagation. Continue modeling with the current client/server.
Previously reused historical identities cannot be retroactively disentangled.

## Geometry-aware hydrogen compatibility (issue #77)

Client/API upgrade together for the additive completion/count actions. No new
migration: head0014, project/viewer/archive2, normalized/selection1. Back up the
complete managed directory before changing versions. Source uploads, existing H,
retained coordinates and generic history remain authoritative; no persistent
count/geometry constraints or preview data are introduced. Old runtimes retain
data/history but do not implement the new actions; use the current version for
continued building. Existing guarded schema downgrades remain binding.

Actual preceding-reader qualification (fresh disposable paths only):
```bash
git worktree add --detach /tmp/neistra-issue77-reader-017 v0.17.0
MOLWEAVE_DATA_DIR=/tmp/neistra-hydrogen-reader .venv/bin/uv run alembic upgrade head
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src \
  .venv/bin/python -m tests.support.hydrogen_reader_qualification produce \
  --data-dir /tmp/neistra-hydrogen-reader --evidence /tmp/neistra-hydrogen-producer.json
PYTHONPATH=/tmp/neistra-issue77-reader-017/apps/api/src:/tmp/neistra-issue77-reader-017/packages/molweave_core/src:/tmp/neistra-issue77-reader-017/packages/molweave_demo_plugin/src \
  .venv/bin/python -m tests.support.hydrogen_reader_qualification read \
  --data-dir /tmp/neistra-hydrogen-reader --reader-root /tmp/neistra-issue77-reader-017 \
  --expected-reader 0.17.0 --evidence /tmp/neistra-hydrogen-reader.json
```

The harness asserts implementation paths/version and compares original bytes,
current annotations/inferences, every conformer, native archive/re-export, counters
and generic Undo/Redo, alongside existing rich jobs/scenes/surfaces/references.
Repeat with the final producer version on the clean candidate and exact merged
master, in addition to the complete release gate above and `git diff --check`.
Native chemical exports retain their existing representability/loss boundaries.


## Bond-H reconciliation compatibility (issue #81)

Stable minor0.19 adds reconcile_if_possible to direct bond model edits and optional
preview/report fields. Omitted API policy stays preserve and complete_if_possible
is additive. The Bonds UI defaults to immediate reconciliation with explicit
Preserve H and optional preview. Client/API must match to use the new policy.
No new migration: head0014; project/viewer/archive2; normalized/selection1.
Native artifacts retain narrow version1 protection annotations, warnings and
inferences. Full isotope/radical authoring/export remains #83; chemical files warn
about unsupported protection facts. Back up the complete managed directory before
changing runtimes. Old authoring does not enforce reconciliation/protection;
retention is qualified separately from equivalent UI or chemistry behavior.

Actual preceding-reader qualification uses fresh disposable data only:

```bash
git worktree add --detach /tmp/neistra-issue81-reader-018 v0.18.0
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src MOLWEAVE_DATA_DIR=/tmp/neistra-issue81-reader-data .venv/bin/alembic upgrade head
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src .venv/bin/python -m tests.support.reconciliation_reader_qualification produce --data-dir /tmp/neistra-issue81-reader-data --evidence /tmp/neistra-issue81-producer.json
PYTHONPATH=/tmp/neistra-issue81-reader-018/apps/api/src:/tmp/neistra-issue81-reader-018/packages/molweave_core/src:/tmp/neistra-issue81-reader-018/packages/molweave_demo_plugin/src .venv/bin/python -m tests.support.reconciliation_reader_qualification read --data-dir /tmp/neistra-issue81-reader-data --reader-root /tmp/neistra-issue81-reader-018 --expected-reader 0.18.0 --evidence /tmp/neistra-issue81-reader.json
```

The harness verifies real module paths and checks independent/nonfirst conformers,
new H/removals/movements, protected isotope facts, generic Undo/Redo, counters,
original bytes, save and archive re-export alongside rich existing project state.
Repeat with final producer versions on clean candidate and exact merged master.
Existing schema downgrade guards remain; never strip retained state to force a
reader to accept it. Remove the detached qualification worktree after delivery.

## Interactive minimization preparation cache (issue89 C3)

The optional worker cache is `MOLWEAVE_DATA_DIR/cache/minimization`, bounded to2GiB
of native files/manifests and128 entries by default. Set
`MOLWEAVE_MINIMIZATION_CACHE=0` for cold qualification without altering existing
entries; set `MOLWEAVE_MINIMIZATION_CACHE_BYTES` for its byte budget. Clear/move the
cache only with workers idle. Cache misses/corruption never change the pinned model
or skip preflight. Jobs copy verified native files; archives exclude runtime cache.

`tests/integration/test_minimization_cache.py` primes a compatible prepared1STP model,
then measures three cold-bypass/warm-hit pairs with native program calls and setup
timings. Its2x median preparation criterion does not claim reuse after organic input
geometry changes. `tests/scientific/test_minimization_cache.py` checks actual native
forces, geometry/protonation/settings invalidation, receptor reuse and corruption.
`MOLWEAVE_MINIMIZATION_EVIDENCE_DIR` retains paired timing JSON outside test tempdirs.
Time to live-visible coordinates remains C4/C5/C6 qualification, not this cache test.

## Selection minimization qualification and compatibility (0.20.0)

This0.20 section records the historical qualification procedure. Reproduce it
from the matching tagged source/harness. The current harness and0.21 procedure
are in the issue89 section below.

The native model needs the separately [locked AmberTools installation](../tools/README.md)
for both API and worker. Default plugin registration is additive; explicit operator
allowlists/targets must include it. Startup/draft editing work without that optional
installation. Release gates require the exact prefix and no skipped native
minimization cases; export `MOLWEAVE_AMBERTOOLS_PREFIX` before the complete gate above.
Tests set bounded native thread pools; use `OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1`
for reproducible qualification. Jobs also enforce these child-process bounds.

C5 scientific/worker qualification includes all70 supported protein graph states,
26 native internal-state models with numerical force checks, honest charge/model/
singular/chemistry failures, prepared1STP and an18,208-atom assembly. Performance
uses fresh calculation processes and generated parameters with ordinary OS cache,
not a cold machine or installation/download timing. The20ms RSS sum includes the
API/test/coordinator process and live descendants; it excludes the browser/OS.
Targets are setup120s, optimization60s, aggregate2GiB and real-SQM cancellation5s.
Native UI timing starts at the trusted UI event and ends after queue/geometry and
one frame. Automation/JSON transfer is recorded separately. Existing500ms preview/
cancel and750ms longest-task assertions and movement profiles remain unchanged.

The [fixture procedure](../tests/fixtures/minimization/README.md) explicitly models
missing terminal residues/H on the full159-residue1STP chain, preserves901 observed
heavy rows and discloses generated L-stereo repair. Neutral CCD biotin is an
explicit benchmark microstate, not physiological protonation or anionic coverage.
Raw1STP stays unprepared/unchanged; minimization performs none of that preparation.
Covalent adducts/crosslinks and unqualified native resonance forms still refuse.

No new database/structural schema, action kind or migration: Alembic0014,
project/viewer/archive2 and normalized/selection1 remain. Actual tagged v0.19.0
reader qualification uses separate processes and disposable data:

```bash
git worktree add --detach /tmp/neistra-min-reader-019 v0.19.0
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src MOLWEAVE_DATA_DIR=/tmp/neistra-min-reader-data .venv/bin/alembic upgrade head
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src .venv/bin/python -m tests.support.minimization_reader_qualification produce --data-dir /tmp/neistra-min-reader-data --evidence /tmp/neistra-min-producer.json
PYTHONPATH=/tmp/neistra-min-reader-019/apps/api/src:/tmp/neistra-min-reader-019/packages/molweave_core/src:/tmp/neistra-min-reader-019/packages/molweave_demo_plugin/src .venv/bin/python -m tests.support.minimization_reader_qualification read --data-dir /tmp/neistra-min-reader-data --reader-root /tmp/neistra-min-reader-019 --expected-reader 0.19.0 --evidence /tmp/neistra-min-reader.json
```

The harness asserts actual module paths/version, successful artifact downloads,
size/SHA256 and exact canonical/provenance/report/model content, nonfirst active/
inactive conformers, generic multi-entry Undo/Redo, original bytes, allocation
floors, save, archive import and old-reader re-export. C5's development producer is
still0.19.0 metadata; repeat with final0.20.0 producer on the clean candidate and
exact merged master. Version strings alone are not reader evidence.

The older runtime retains data but does not author the new operation; keep matching
current client/API for minimization and its validation. Imported archived proposals
are historical; archive Undo remains nonportable. Use a complete managed-directory
backup for rollback, retain native annotations/artifacts, and respect existing schema
downgrade guards. Remove the detached qualification worktree after delivery.

Issue #89's current compatibility harness targets actual tagged v0.20.0. With a
fresh migrated disposable directory and locked native environment, run the current
producer and actual older reader separately (replace DATA/EVIDENCE with task paths):

```bash
git worktree add --detach /tmp/neistra-issue89-reader-020 v0.20.0
MOLWEAVE_DATA_DIR=/tmp/neistra89-reader .venv/bin/uv run alembic upgrade head
PYTHONPATH=apps/api/src:packages/molweave_core/src:packages/molweave_demo_plugin/src .venv/bin/python -m tests.support.minimization_reader_qualification produce --data-dir /tmp/neistra89-reader --evidence /tmp/neistra89-producer.json
PYTHONPATH=/tmp/neistra-issue89-reader-020/apps/api/src:/tmp/neistra-issue89-reader-020/packages/molweave_core/src:/tmp/neistra-issue89-reader-020/packages/molweave_demo_plugin/src .venv/bin/python -m tests.support.minimization_reader_qualification read --data-dir /tmp/neistra89-reader --reader-root /tmp/neistra-issue89-reader-020 --expected-reader 0.20.0 --evidence /tmp/neistra89-reader.json
```

It qualifies generic retention/history/archives of automatic schema2 captures,
active/inactive conformers, multi-entry results, acknowledged nonconvergence and
calculation-local legacy identity evidence. Older specialized minimization authoring
is outside this compatibility promise. Archives retain historical results, not
portable Undo or fresh Apply eligibility. No new migration is needed beyond0014.
`tests/scientific/test_minimization_fixed_cost.py` profiles reference fixed-only cost;
it does not change production evaluation. See [OpenFF assessment](OPENFF_FEASIBILITY.md).

## Selection gesture qualification (issue #90)

The [approved plan](plans/issue-90-selection-gestures.md) and
[user guide](SELECTION_GESTURES.md) define canonical whole-operand toggle and
protein range boundaries. Anchors belong to the transient application store,
not Mol* or durable schemas. `selection_reader_qualification.py` produces/reads
rich disposable fixtures under explicitly selected actual API/core/plugin roots;
assert module provenance and application version in each process. Run both the
final current producer/tagged0.21 reader and tagged producer/current reader.
Native trusted-input tests prove gesture authoring separately from wire retention.
Run the complete candidate and exact merged-master gates above, with locked native
tools/thread limits, and retain raw logs, source identities and timing evidence.

## Picking-mode hover qualification (issue #91)

The [approved plan](plans/issue-91-selection-mode-hover.md), D-124/D-125 and
[selection guide](SELECTION_GESTURES.md) define shared target membership and
viewer-local transient marks. The locked Mol*5.11.0 package patch completes
pending native readbacks for synchronous clicks; it does not upgrade a dependency
or change molecular geometry. Frozen pnpm install validates its hash; see
[patch maintenance](../patches/README.md). Preserve original surface click timing,
exact native markers and existing performance thresholds when upgrading Mol*.

No migration or durable hover state is added in0.22.1: Alembic0014, project/
viewer/archive2 and normalized/selection1 remain. The existing selection reader
harness must run actual tagged v0.22.0 and final0.22.1 implementations in separate
processes, both producer/reader directions, with fresh task-specific data and
expected version/module-root assertions. See the plan and retained qualification
orchestrator for exact commands. Version strings alone are insufficient evidence.

Run complete clean-candidate and exact-merged-master release gates with locked
AmberTools and bounded threads before tagging. Reload/restart the previous
qualified client/API for rollback; no conversion, schema downgrade or data
stripping is needed, and its earlier hover behavior returns. Keep ordinary full
managed-data backups and do not alter archived canonical selections or originals.


## Automatic hydrogen editing compatibility (issue #92)

The [approved plan](plans/issue-92-automatic-hydrogen-editing.md) retains Alembic0014,
project/viewer/archive2 and normalized/selection1. There is no new migration or
source rewrite. Keep complete managed-data backups; existing downgrade guards
remain binding. Automatic policy and `hydrogens.add_one` require matching current
client/API. Existing omitted/preserve and optional HTTP policies keep their meaning.

`tests.support.automatic_hydrogen_reader_qualification` runs producer/read phases
in separate processes, asserting real API/core module roots and versions. Use a
read-only detached actual v0.23.0 worktree, fresh migrated task data, explicit
PYTHONPATHs and locked dependencies. Current→old qualification includes six new
edit/appearance cases; old→current retains a rich three-entry project with prior
editing history, scenes, saved selections, measurements, jobs and three surfaces.
It checks every canonical conformer, originals, monotonic counters, exact generic
Undo/Redo and native archive import/re-export. Archives retain current state and
omit portable Undo history. Historical archives with unknown identity are retained
without inventing +H eligibility. The complete final-version candidate and exact
merged-master release gates remain mandatory, with no native scientific skips or
relaxed performance budgets. Evidence and exact commands are linked in the plan.


## Compact molecular toolbar qualification (issue #93)

Version0.24.1 changes frontend launch/presentation ownership only. Minimize opens
setup; Ctrl+M starts quick work without opening the panel. Use explicit Jobs
inspection for retained reports. Keep matching client/API and the existing full
managed-directory backup/rollback procedure. There is no new migration beyond0014
or schema change (project/viewer/archive2, normalized/selection1).

The feature plan and `docs/assets/compact-modeling-toolbar/` retain exact frozen
candidate/merged recipes and source/log evidence. Full release qualification uses
locked AmberTools, one native thread and disposable data/ports. The release evidence
runner records source identities, exact argv/environment, lossless logs and power
samples without changing host settings. Choose unused evidence labels and fresh
qualification paths; do not overwrite a prior attempt or point a gate at user data.

The existing automatic-H reader harness runs actual tagged v0.24.0 API/core/plugin
modules and final0.24.1 modules in separate processes, both producer/reader directions.
Pass `--reader-root`, `--expected-reader`, `--data-dir` and `--evidence` under the
selected implementation's explicit PYTHONPATH. Both releases support the retained
operations, so neither producer needs `--legacy`. Verify modules/versions, originals,
conformers, generic Undo/Redo, appearance/scenes/surfaces/jobs, identity counters and
native archive re-export. The release gate must repeat on exact merged master.
Command acceptance replaces the intentionally absent progress-panel observation as
a separately named metric, never as a historical feedback-speedup comparison.


Issue #94 is released as [v0.25.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.25.0).
The complete clean candidate and exact master `2adeaac973a6047ee537fd8c639f3b3e18d216b0`
pass the full release gate and actual tagged 0.24.1 ↔ final 0.25.0 reader processes
both ways. See [verification](VERIFICATION.md) and the
[publication audit](assets/protein-residue-hierarchy/c4-publication.json). No new
migration or schema/API/job/plugin/dependency/scientific-model change is introduced.
Originals, history, selections/scenes/surfaces/jobs and archive remapping retain
compatibility; portable archives keep current state rather than Undo history.
Navigation expansion and shared range anchors remain transient. Use matching
client/API versions for rollback with retained managed data; head 0014 remains.
The documentation publication audit corrects a report's previous-release baseline
reference with recorded executed-source provenance; application/test bytes and
the qualified runtime tag remain unchanged.

### Issue #97 release and rollback qualification

Version 0.28.0 adds transient local presentation only. Head0014 and all durable
schemas remain unchanged. Stop services and back up the entire managed store
before deployment; use the documented upgrade command. No new migration is added.
The actual tagged 0.27.0 reader and final 0.28.0 producer must pass in both
directions, using separate processes and explicit implementation roots, including
both filename styles. Rollback uses matching preceding client/server and explicit
legacy data/database settings when necessary. Capture sessions end rather than
migrate. Reproducible recipes and lossless gate logs live in
[the presentation evidence directory](assets/detached-presentation/README.md).

Issue #97 is released as [v0.28.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.28.0) from exact qualified runtime
`f02ca386e97a200bbc39299c1f464cd4783a7b39`. Both complete gates and actual tagged 0.27.0 readers
pass; [exact-master receipts](assets/detached-presentation/c5-merged1-summary.json)
record source/log identity. Publication documentation retains the same runtime/test
bytes and cannot retarget the published tag. The issue close-out holds final
integration/branch-cleanup receipts.

## Upgrading ligand assignments (0019)

Stop writers and back up the database and artifact store together. Upgrade
API, worker and client together. Migration 0019 preserves existing single
designations and prevents older writers from opening the project table.
Downgrade checks live content, checkpoints and both directions of history.
If any retained state needs the newer reader, keep the newer runtime or
restore the complete pre-upgrade backup. Clearing a visible role cannot
remove its retained history. Never relabel a schema 5 manifest for an
older reader.

## Adding workspace windows

Start with [the route inventory](plans/issue-362-window-inventory.md).
Record launchers, compact variants, modal behavior, ownership, focus return,
unsaved work, and before and after evidence. Extend the closest workflow test.

- Use [Modal](../apps/web/src/components/Modal.tsx) for blocking workflows.
  Put the safe first action first in the body. Choose `kind="prompt"` for a
  short decision or input. Give nested dialogs a stable return target.
- For an existing focus scope or nonmodal tool, render
  [WindowFrame](../apps/web/src/components/WindowFrame.tsx) directly inside
  its dialog content or `data-floating-panel` host. Supply a stable name,
  title, kind, task actions and body. Preserve the semantic dialog title,
  modal flag and owner callbacks. Avoid file names and other user data in
  preference keys. Pass an explicit close callback outside a dialog context.
  Use a null close label only where the workflow requires an explicit choice.
- Keep draft, pick and job state with the owner. A layout operation cannot
  submit, apply, cancel or clear it. Keep a live operation reachable while
  dismissal is disabled. Check loss of capture, Escape, return focus and
  concurrent tools. Keep recovery and scientific warnings accessible.
- Render DockHeading for an existing dock or drawer. Keep splitters, tabs,
  collapse, reading position and keyboard behavior with the dock. Use normal
  menu and tooltip primitives for short-lived anchored interactions.
- The [adoption test](../apps/web/src/test/window-adoption.test.ts) checks
  source structure, including common dialog aliases, and the current docks.
  The compact shell delegates to the same three docks as desktop. The check
  cannot prove runtime reachability, detect every dynamically constructed
  role or determine intent from arbitrary CSS. Review rendered routes in both
  themes, with touch, keyboard, 320 CSS pixels and real browser zoom.
