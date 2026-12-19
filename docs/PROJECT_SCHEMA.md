# Project Schema

Project reads retain schema 3. Migration `0020` moves the project writer
boundary from `project_documents_v5` to `project_documents_v6`. Archives
use the lowest supported lossless export schema among 3, 4, 5 and 6.
Schema 6 protects chemistry decisions, retained evidence, hydrogen removal
intent and attached ligand state, including reachable history. Older
readers reject it. Back up the entire data directory before upgrading.
Downgrade refuses incompatible or unverifiable state. Restore a matching
backup with the earlier application when rollback is necessary.

Neistra separates the relational working model, checkpoint snapshots, immutable
artifacts, and browser preferences. The API and database are authoritative;
browser layout state is not project state.

## Current schema and derived properties

Migration `0016` established project/checkpoint/archive schema 3 and the physical
`project_documents_v3` project boundary for durable exact ligand designation. The
current API `ProjectRead.schema_version` is 3. Normalized molecular schema
1 remains unchanged. See the local appearance extension below for viewer settings.
Older supported archives are validated and migrated explicitly; unknown versions
are rejected rather than guessed. The schema 2 sections below describe retained
historical contracts, not the current project discriminator.

`LigandDesignationV1` carries schema 1, status (`unresolved`, `selection_required`,
`not_applicable`, `cleared`, `resolved`, `stale`), assessed source artifact, exact
instance UUID, sorted unique canonical atom IDs, automatic/manual origin, selection
time and resolver/assessment/reason metadata. Assigned/stale intent requires its
source, instance, membership and provenance; unassigned states carry no active
reference. Stale intent requires a recovery reason. Clear is explicit retained
intent, not a request to pick another automatic candidate.

For #206, live entries, checkpoints and command snapshots retain this
single value when lossless. Otherwise the same field holds a
`LigandAssignmentsV2` collection. All members refer to the same current
artifact. Resolved memberships are disjoint. Stale members retain historical
IDs for review only. The active ID must identify a resolved member if any
exist. Pending growth groups belong to one resolved owner each and cannot
overlap any resolved molecule. Manual boundary markers belong to explicit
manual choices. Archive schema 5 carries these fields. Import regenerates
instance IDs and remaps active and pending references together. An older
reader can reject schema 5 safely.

Entries with pending growth require a separate content-addressed archive
receipt binding the captured groups, ownership and current molecular content.
Import rejects inconsistent or missing receipts. Records are regenerated on
re-export after remapping. Checksums cannot authenticate the original author.
Archive schema 5 also preserves `pocket-v2` in live settings and named scenes.
The 0019 downgrade scan covers both features across retained command states.

Migration 0016 adds defaults across live entries, checkpoint snapshots and retained
forward/inverse command states, then moves the physical project table boundary to
`project_documents_v3`. Older readers must not silently discard designation fields.
The actual v0.35 reader qualifies safe refusal without mutation; schema 1/2 archive
imports migrate forward under current code. Guarded downgrade refuses any retained
nondefault designation or designation command that would lose intent, including
Clear. Keep complete pre-upgrade backups and matching client/server versions.
Original uploads and canonical molecular data remain immutable.


The #159 development extension uses Alembic `0017` over `0016` without advancing
project/archive/viewer schema. It adds `jobs.purpose` (default `user`) and these
installation-owned, regenerable tables:

| Table | Ownership and purpose |
| --- | --- |
| `ligand_property_preferences` | One revisioned installation-wide category selection. |
| `ligand_property_content` | Bounded immutable report-envelope references, coverage and use timestamps. |
| `ligand_property_proofs` | Sealed scientific-content lookup associations for conservative source fingerprints. |
| `ligand_property_bindings` | Current entry/source binding with a distinct incarnation, not historical report authority. |
| `ligand_property_consumers` | Server-issued sequenced, expiring demand leases and failures. |
| `ligand_property_executions` | Exact private job captures, process ownership facts and reaping state. |

A private execution requires a matching positive job/execution association; a
plugin name, purpose label or imported parameter alone grants no publication or
cleanup authority. Properly associated automatic jobs are excluded from ordinary
job projections and current archives. They do not add entry job links/generated
results, molecular commands, project dirty state or Undo history. Current input
verification and immutable originals remain authoritative.

Archives retain the canonical molecular inputs and durable ligand choice, not
installation preferences, transient consumers, current cache bindings or live
private execution ownership. Import/remapping reconstructs derived results through
fresh strict source proof. Captured historical report/job IDs cannot become current
values or executable private work. Existing ordinary user job/output retention and
the archive's existing omission of portable Undo history are unchanged.

Back up the complete managed store before upgrading and deploy matching client/server
versions. Downgrade from 0017 refuses any nondefault property categories or unreaped
private execution before dropping tables. Restore/save all default categories and
stop/reap property work first. A permitted downgrade removes regenerable property
tables and positively associated private jobs; ordinary jobs remain outside that
cleanup. Exact released 0.36 reader/writer qualification is still pending and must
distinguish Alembic unknown-revision refusal from schema 3 API/archive compatibility.
See [Live ligand properties](LIGAND_PROPERTIES.md#persistence-and-version-changes).

## Historical schema-2 versioning

The checkpoint payload is `ProjectStateV2` and contains
`"schema_version": 2`. The API exposes the same version on complete project
responses. Alembic migration `0014` upgrades every retained viewer snapshot and checkpoint
root. Migration `0002` originally introduced the project discriminator.

Migration notes for 0002–0013 below describe their historical schema-1 changes;
the historical schema-2 contract is under 0014; current 0016/0017 behavior is
described above.

Any incompatible change requires a new schema number and a migration. Readers
must reject unknown newer versions rather than guessing. The portable
`ProjectManifestV2` archive defined in `docs/PLAN.md` is delivered in M8 and is a
separate, documented transport schema.

## ProjectStateV2

```text
ProjectStateV2
  schema_version: 2
  name: string
  description: string | null
  entries: StructureEntryV1[] sorted by stable ID
  groups: EntryGroupV1[] sorted by stable ID
  saved_selections: SavedSelectionV1[] sorted by stable ID
  measurements: MeasurementV1[] sorted by stable ID
  scenes: SceneV1[] sorted by stable ID
```

The snapshot intentionally excludes working revision, checkpoint revision,
timestamps that change as a consequence of commands, command history, and UI
preferences. Dirty state is a deterministic comparison of the current
project-state payload with the saved checkpoint.

## StructureEntryV1

Issue #92 direct additions extend existing live selection-representation/color
memberships from explicit attachment ancestry in the same molecular history
command, coalesced with deleted-reference pruning. The private ancestry map is not
a persisted schema field. Element tokens remain dynamic element colors; new
unattached atoms use entry defaults. Polymer eligibility remains enforced. Named
scenes retain snapshot membership and visibility/H/surface/selection ownership is
unchanged. This uses existing viewer fields and generic entry.update actions;
schema2 and migration0014 remain unchanged.

```text
id: UUIDv7 string
group_id: UUIDv7 string | null
name: string
description: string | null
structure_type: protein | ligand | complex | solvent | unknown
original_filename: string | null
source_format: pdb | mmcif | sdf | mol | mol2 | xyz | smiles | null
normalized_data: {"schema_version": 1, "storage": "artifact"}
atom_count: integer
bond_count: integer
residue_count: integer
conformer_count: integer
warnings: MolecularWarning[]
viewer_settings: ViewerSettingsV2
visible: boolean
locked: boolean
user_metadata: JSON object
job_links: string[]
generated_results: string[]
original_artifact_id: string | null
current_artifact_id: string | null
created_at: ISO-8601 timestamp
```

Validated M2 import populates `original_artifact_id` and
`current_artifact_id`. The first references byte-identical input; the second
references serialized `NormalizedStructureV1`. Originals are never overwritten.
Every M5 coordinate command publishes another immutable normalized artifact and
switches only `current_artifact_id`; undo restores the exact prior artifact ID.
Project API responses expose summaries, not `normalized_data`; full molecular
data is read lazily through the structure endpoint. See
`docs/NORMALIZED_SCHEMA.md`.

## EntryGroupV1

```text
id: UUIDv7 string
parent_id: UUIDv7 string | null
name: string
created_at: ISO-8601 timestamp
```

### Group organization and history

Group membership uses existing `StructureEntryV1.group_id`; no ordering field or
new schema is introduced. Empty groups persist after moves, ungrouping and deletion
of their final entry. One revisioned membership command stores complete inverse
memberships using the existing `entries.group` action vocabulary. Exact no-ops do
not consume revision/history or discard redo. Entry timestamps are preserved so
organization cannot perturb the Modified sort key. Dirty state continues to derive
from checkpoint comparison. API entries/groups use stable ID ties when names match.

Archives preserve current groups and membership, remapping IDs as before; no
portable command history is added. Named scenes remain visual-state snapshots.
The existing derived browser sort has no persistent manual position contract.

## SavedSelectionV1


```text
id: UUIDv7 string
name: string, unique per project ignoring case
atom_references: AtomReference[] in canonical order
granularity: atom | residue | chain | structure
warnings: MolecularWarning[]
created_at: ISO-8601 timestamp
```

An `AtomReference` contains a stable structure-entry ID and a positive
normalized atom ID. Named selections are immutable reference sets from the
user's perspective and participate in checkpoint state, undo, and redo. An edit
that removes referenced molecular objects reconciles references and records a
warning in the same command; undo restores both references and warning state.

Migration `0004` adds the relational named-selection table and upgrades
existing checkpoint payloads with an empty `saved_selections` list. This is an
additive migration, so the schema version remains 1.
Complete project API responses also include the relational `modified_at`
timestamp for each saved selection; checkpoint payloads omit derived update
timestamps.

## ViewerSettingsV2

```text
schema_version: 2
surface_objects: SurfaceObject[] (0–16)
representations:
  - id: unique string within the entry
    style: cartoon | backbone | line | stick | ball-and-stick |
      thick-stick | space-filling
    color_by: element | chain | residue | secondary-structure | structure |
      custom
    custom_color: six-digit CSS hex color
    opacity: number in [0, 1]
selection_representations:
  - style: line | stick | thick-stick | ball-and-stick | space-filling |
      backbone | cartoon
    atom_ids: sorted unique positive normalized atom IDs
components:
  hydrogens: boolean
  nonpolar_hydrogens: boolean
  solvent: boolean
  ions: boolean
  ligands: boolean
  protein: boolean
labels:
  atoms: boolean
  residues: boolean
  chains: boolean
  structure: boolean
```

Ordinary representations may be empty (0–12). Surface objects are a separate
collection (0–16); removing the last display does not invent a fallback. These settings are
application-owned project state; Mol* consumes them but is not their persistence
format. Selection representations contain at most one record per style. Atom
IDs are disjoint within the atomic channel and within the polymer channel, but
the same atom may have one assignment in each channel. An applied style
replaces the selected membership only within its channel; reset removes the
selected IDs from both channels and restores entry-level inheritance.

Polymer assignments are valid only for exact complete residues classified as
supported protein, DNA, or RNA and containing their required trace atom.
Assignments use current entry-local normalized atom IDs; they never persist
Mol* loci, source array positions, component labels, or coordinates. Atom
deletion prunes live and scene assignments atomically, while undo restores the
prior records. Named scenes store the same typed viewer settings, so applying a
scene restores styles with its camera and transient selection.

Viewer settings version 3 stores hidden polymer residue IDs and optional
channel color and opacity assignments. Atomic assignments use canonical atom IDs.
Polymer assignments use canonical residue IDs and require complete supported
residues at edit time. Channel state follows live entries, named scenes,
checkpoints and retained undo/redo. It is independent of molecular coordinates
and the renderer’s internal selections.

Archive schema 4 carries version 3 settings in entries and scenes. Export uses
schema 3 when the project is fully representable in that schema. Both archive
suffixes preserve the same data. Earlier readers can refuse schema 4.
Migration `0018` prevents earlier runtimes from writing the upgraded project
store. Downgrade is guarded when any live, checkpoint, scene or retained history
record uses the new settings.

`components.hydrogens` is the master display switch. When it is `true`,
`components.nonpolar_hydrogens=false` selects the polar-only presentation;
when the master switch is `false`, no hydrogen is displayed and the dependent
preference is retained for later re-enabling. Both fields default to `true` in
legacy payloads. They filter presentation only and do not add, remove, infer,
or modify normalized atoms or bonds.

Alembic migration `0008` adds an empty `selection_representations` list to live
entry JSON, checkpoint entry JSON, and scene entry-state JSON. Legacy project
and archive payloads that omit the additive field default to an empty list.
Downgrade is permitted only while all such lists are empty; otherwise it stops
with an explicit instruction to reset selection styles, preventing silent data
loss. Project schema version 1, archive schema version 1, and normalized schema
version 1 are unchanged.

Alembic migration `0009` adds `nonpolar_hydrogens: true` to live entry JSON,
checkpoint entry JSON, and scene entry-state JSON. Project and archive payloads
that omit the additive field retain all-hydrogen behavior through the model
default. Downgrade is permitted only while every stored value is `true`; if a
polar-only preference exists, it stops with an explicit instruction to re-enable
non-polar hydrogens first rather than silently discard user state. Project
schema version 1, archive schema version 1, normalized schema version 1, and
the `/api/v1` major remain unchanged.

## MeasurementV1

```text
id: UUIDv7 string
name: string
kind: distance | angle | dihedral
atom_references: ordered AtomReference[]
visible: boolean
warnings: MolecularWarning[]
created_at: ISO-8601 timestamp
```

Distance, angle, and dihedral measurements require two, three, and four distinct
atom references respectively. Coordinates and displayed values are derived
from the current normalized structures rather than stored in the measurement.

## SceneV1

```text
id: UUIDv7 string
name: string, unique per project ignoring case
camera:
  mode: perspective | orthographic
  position: [x, y, z]
  target: [x, y, z]
  up: [x, y, z]
  radius: positive number
entry_states:
  - entry_id: UUIDv7 string
    visible: boolean
    viewer_settings: ViewerSettingsV2
selection: SelectionV1
created_at: ISO-8601 timestamp
```

Named scenes store typed application state, never opaque Mol* snapshots.
Applying a scene changes durable entry visibility and viewer settings through
one revisioned command. Camera and current selection are restored by the client
from the same scene response.

Migration `0005` adds viewer settings, measurements, and scenes and upgrades
existing checkpoint payloads with deterministic viewer defaults and empty
measurement/scene lists. It is additive, so the schema version remains 1.
Entry deletion removes dependent measurements and prunes deleted entry and atom
references from scenes atomically; undo restores the complete prior state.

## Command Records

Each reversible mutation stores:

- Stable command ID, project ID, and ordered position.
- Machine-readable command type and human-readable description.
- Complete forward and inverse action arrays.
- Affected entry IDs and a selection snapshot.
- Applied/undone state and creation timestamp.

Coordinate actions additionally store the before/after normalized artifact ID
and a sorted active-coordinate span for the affected stable atom IDs. The span
lets undo, redo, and connected viewers update one entry without embedding the
complete normalized structure in SQLite. Artifact bytes remain authoritative.

The history is limited to 200 commands. Issuing a command after undo discards
the redo branch. Undo and redo are themselves revision-checked operations and
increment the working revision.

Complete project mutation responses expose `structure_patches` as a transient
transport field. It is excluded from `ProjectStateV2`, checkpoints, dirty-state
comparison, and ordinary project reads.

Ligand-capable structure entries also persist an exact ordered `atom_ids`
summary plus monotonic `next_atom_id` and `next_bond_id` allocators. Atom count
is not an identity range once deletions create gaps. Allocators are deliberately
outside reversible molecular snapshots and never rewind, so an identity issued
by a successful command is not reused after undo or history branching.

Molecular edit actions store complete before/after normalized artifact
references and entry summaries. Their mutation, undo, and redo responses expose
an affected-entry `topology_patches` transport field. The client refetches that
artifact and replaces only its disposable Mol* structure; the patch is not
checkpoint state. Migration `0006` initializes exact atom IDs and allocators in
current entries and retained checkpoint payloads.

## Artifact Records

Artifact bytes live under the configured managed root. The relational record
contains stable ID, SHA-256, size, media type, safe display filename, managed
relative path, and creation time. Publication uses a temporary file, `fsync`,
and atomic replacement. Absolute paths and paths escaping the root are rejected.
Content hashes deduplicate bytes while entry records retain the safe original
display filename and source format.

## Job Records

Jobs are relational operational state, not part of `ProjectStateV2` and not
project edit commands. A job stores its stable ID, parent project, plugin/job
identity and implementation version, canonical parameters, lifecycle state,
progress/message, timestamps, values, warnings, structured error, worker ID,
cancellation flag, and immutable provenance document.

Each input stores the submitted entry identity and role plus the exact artifact
ID, SHA-256, size, media type, and filename. Later project edits cannot change
that snapshot. Each result stores a role, immutable artifact reference, media
type, plugin metadata, importability, and IDs of entries created from it.
Ordered events store state, progress, stdout, stderr, and cancellation messages.

Result import creates an artifact-backed `StructureEntryV1` with
`source_format: null`; the normalized internal media type is not presented as a
molecular file format. `job_links`, `generated_results`, and metadata link the
job, result, implementation, parameters, inputs, and immutable hashes. Import
is one normal undoable command.

## ProjectManifestV2 Archive

A portable project is a ZIP archive with safe relative member names:

```text
manifest.json
artifacts/<sha256>
```

`manifest.json` is strict JSON with:

```text
schema_version: 2
application_version: semantic-version producer provenance
source_project_id: UUID string
source_revision: non-negative integer
source_checkpoint_revision: non-negative integer
name: non-empty string
description: string or null
created_at: ISO-8601 timestamp
modified_at: ISO-8601 timestamp
entries[]: strict current entry snapshots with normalized data and artifact paths
groups[]: strict group snapshots
saved_selections[]: strict canonical atom-reference snapshots
measurements[]: strict typed measurement snapshots
scenes[]: strict camera, entry-state, and selection snapshots
jobs[]: strict terminal or normalized-incomplete job snapshots
files[]:
  path: artifacts/<sha256>
  sha256: 64 lowercase hex characters
  size: non-negative integer
  media_type: non-empty string
  filename: safe display basename
```

Both archive filename suffixes share the identical schema and contents. Current
UI uses `.neistra.zip`; `.molweave.zip` remains available for older readers and
is the default for existing API requests. No schema migration accompanies naming.

`schema_version` selects the structural archive contract. The separately
validated `application_version` records which application release produced the
archive and is not an exact-version import gate. Schema-1 archives from older
releases validate and convert into the current structural contract. New schema-2
archives require an upgraded reader. Malformed semantic versions, mixed surface
authorities and unknown archive schema versions are rejected.

The archive includes every original/current artifact referenced by an entry
and every immutable job input/result artifact required for provenance. Export
uses deterministic JSON, deterministic member ordering, fixed ZIP timestamps,
and checksums. Import validates schema, member allowlist, uniqueness, paths,
declared/actual size, SHA-256, total/member/compression-ratio limits, normalized
documents, referential integrity, and job provenance before one atomic project
creation.

All project, entry, group, selection, measurement, scene, artifact, job, input,
result, and event IDs are remapped on import. The imported project starts as a
clean revision-zero checkpoint while retaining source ID/revision provenance.
Command history and browser/Mol* state are intentionally absent. Queued or
running source jobs become failed records with `archive_incomplete_job` because
executable process state is neither portable nor resumable.

## Browser Preferences

The `molweave-workspace-v1` browser key contains only:

- Theme.
- Active-project pointer.
- Horizontal and vertical panel sizes.
- Collapsed state for the structure, inspector, and history panels.

It never contains molecular entries, artifacts, checkpoints, or command history.
The unsaved current selection and current camera are transient session state and
are cleared when the active project changes or the page reloads unless the user
restores them from a named scene.

## Selection colors (issue #29)

`ViewerSettings.selection_colors` defaults to `[]`. Each record contains
`color: "#rrggbb" | "element"` and positive, sorted, unique, nonempty `atom_ids`. Colors are
unique and atom memberships disjoint within this property. Representation
assignments remain independent. `element` explicitly restores native element
coloring even under a non-element entry theme; absence inherits the entry theme.
Carbon-only actions store custom color on selected C and element on other selected
atoms. No collection or migration change is needed. History, checkpoint, duplication, scene and
archive state preserve the same records; topology deletion prunes references
reversibly. Alembic 0010 upgrades every documented retained viewer-settings path,
including checkpointed scenes and forward/inverse actions, and refuses a lossy
downgrade. Older archives missing the field remain valid with empty defaults.

`selection_nonpolar_hydrogens` defaults to `[]` and contains at most two records
`{"show": false, "atom_ids": [2, 4]}`. Boolean modes are unique, memberships are
positive/sorted/disjoint, and the dedicated command targets explicit selected H.
Preferences survive scenes, archives, history and coordinate edits; deletion
prunes stable IDs transactionally. Master hydrogen visibility remains an upper
bound. Migration 0010 defaults both appearance collections in every retained
settings location and refuses downgrade while either has non-default data.

## Independent surface objects (migration 0014)

Each `SurfaceObject` contains a stable entry-local `id`, nonblank name (120 characters),
strict requested `visible`, discriminated `source`, and complete `appearance`.
IDs are canonical UUID strings: server UUIDv7 for new objects and deterministic
UUIDv5 for migrated ones. Malformed entry/scene archive IDs fail before import.
Explicit ViewerSettingsV2/SceneEntryStateV2 validators remain available for retained
migration and archive contracts when current application aliases advance.
Source kinds are `entry`; `fragment` with fixed `molecular-v1` and captured
canonical `atom_ids`; or `pocket` with fixed `pocket-v1`, canonical cross-entry
`seed_atom_references`, and radius 2–12 Å in 0.5 Å steps. No mesh, coordinates,
renderer reference, runtime status or active-object identity is persisted.

Appearance has existing `color_by` themes, six-digit `custom_color`, finite
`opacity` in [0,1], `mode: solid | mesh`, and strict `inherit_atom_colors`.
New defaults are element/#3b82f6/0.45/solid/false. Migration preserves legacy
appearance and atom-color inheritance. Choosing an independent surface theme
cannot recolor atoms or neighboring surfaces. Entry surfaces follow current
content; captured fragment atoms and pocket seeds never grow implicitly.

Migration 0014 replaces legacy entry-surface representations and singleton
`selection_surface`/`selection_pocket_surface` with objects in every documented
live, checkpoint, nested-scene, named-scene, and forward/inverse action path.
UUIDv5 derives from entry ID plus legacy representation/channel identity, remaining
stable across snapshots with different captured membership. Unrelated metadata,
molecular artifacts/warnings, revision positions and timestamps remain exact.
History retains complete before/after state. Removing the final captured atom or
seed removes its object reversibly; partial deletion prunes only affected sources.

Project/viewer payloads and archive manifests are now schema 2; normalized molecular
schema and selection schema remain 1. No new tables or molecular formats are added.
Schema-1 archives validate before conversion; schema-2 exports require a new reader.
Mixed legacy/current settings and unknown schema versions fail validation. Migration
and downgrade prevalidate all retained paths before writing. Downgrade refuses any
objects or empty ordinary representation sets, even when retained only in history.
Restore a complete pre-upgrade database/artifact backup for rollback.

## Selection atom-detail visibility (issue #38)

`ViewerSettingsV2.selection_hidden_atoms: number[]` defaults to `[]`. Values must
be strict positive integers, sorted and unique; booleans, coercions, null and
duplicate/unsorted IDs are rejected. This independent atomic-detail mask preserves
representation assignments and does not change polymer/surface inputs or molecular
state. The `selection.atom_visibility` command records complete forward/inverse
entry settings and captured selection; unchanged actions do not create history.

Scene/checkpoint/restart/duplication paths retain the mask. Topology deletion
prunes live and scene IDs with exact undo; newly allocated IDs are never hidden
implicitly. Archive validation rejects missing atom references. Archive history
remains omitted, as before; database history is preserved and migrated.

Migration 0012 adds empty defaults at live entries, checkpoints and nested scenes,
scenes and every documented forward/inverse action settings location. It traverses
only those paths, never arbitrary metadata. Downgrade prevalidates all locations
and refuses any nonempty retained mask before any writes. API/project/archive/
normalized schema majors remain 1; new readers default absent masks in supported
older archives. Older readers are unsupported for new visibility-bearing archives.
See DEVELOPMENT for backup/rollback and the feature plan for exact verification.

### Historical pocket migration

Migration 0013 introduced the nullable singleton pocket setting. Migration 0014
converts it to an independently identified pocket object, preserving the fixed
profile, seed intent, radius, history and self-reference remapping. D-066 and
other historical singleton restrictions are superseded by D-091; their scientific
geometry and immutable-artifact boundaries remain applicable.

## Generated and empty molecular entries (issue #74)

Project schema2 is unchanged. A generated entry has nullable original_artifact_id,
original_filename and source_format; generated source provenance belongs to its
normalized artifact. Counts and atom_ids may be empty without deleting the entry.
Monotonic atom/bond allocators remain above historical allocations after Undo and
branching. `model.create` uses existing entry.create/delete actions, and direct
`model.*` commands use existing immutable artifact/reference actions. Retained
history restores exact molecular state and pruned selections/measurements/scenes/
representations/surfaces. Archives omit history as before, preserve native draft
artifacts and original bytes, and remap project entry references normally. No new
migration or top-level schema version is required. The actual v0.16.0 reader's
verified data retention has documented renderer/helper limits; see DEVELOPMENT.

D-104 retains allocator floors in existing generic entry.create action snapshots
when a molecular write or recreation/deletion commits. Floors are read from live
rows and known retained identity-bearing actions before editing. Allocation metadata
intentionally does not undo, including across entry Undo/Redo and history branching;
molecular artifacts and all other history state remain exact. Preview/refusal only
reads the floor. No additional command, migration, field or schema is introduced.
