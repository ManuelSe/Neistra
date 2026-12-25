# Neistra HTTP API

## Chemical sites

`POST /api/v1/projects/{project_id}/entries/{entry_id}/chemistry` is a
read-only inspection. Send `expected_revision`, `expected_artifact_id`
and `atom_ids` with one or two current IDs, or an empty array with the
active `instance_id` (up to 1,024 atoms). The response echoes identity
and sorted membership, with `total` and up to 200 prioritized `sites`.
Each site identifies real endpoints, field, value, origin, reason,
override and editability. Discard stale responses. For model edits,
`atom.charge.set` and `bond.set` support explicit values, explicit null
and reset (null with `automatic: true`).


Status: Neistra HTTP interface; server metadata identifies itself as `Neistra API`.

The local FastAPI application exposes a versioned API under `/api/v1` and
generates OpenAPI at `/api/v1/openapi.json`. Swagger UI is available at
`/api/docs`.

## Workspace inclusion

An entry with `visible: false` remains a project row. Workspace reads and
commands require included entries for all molecular inputs, even fixed
context and captured surface seeds. A direct excluded target receives 422.
Refresh after a 409 before issuing another command. Hiding a representation
or hydrogen within an included entry preserves molecular eligibility.

File management, All and Selected exports and project-wide descriptor
filtering remain available. Visible export uses included entries only.
Ligand property read and demand bodies default to `scope: "workspace"`.
Only project filters send `scope: "project_filter"`, with no active entry.
Scope travels with transient demand and leaves descriptor identities intact.
Stop clients and workers and let existing leases expire before rolling back
to an older property worker. For workspace artifact reads supply both
`project_id` and `entry_id` so the server checks current membership.

## Conventions

- JSON request and response bodies use `snake_case`.
- Every persisted mutation except initial project creation includes
  `expected_revision`.
- A successful project command increments `revision`; a complete no-op preserves it.
- A stale project mutation returns HTTP 409 with
  `{"detail":{"code":"revision_conflict","message":"..."}}`.
- Molecular parse and format errors use HTTP 422 with file, operation, and
  optional record index. Upload/atom hard limits use HTTP 413.
- Project responses declare `schema_version: 2`; normalized structures and selections remain schema 1.
- Mutation, undo, and redo responses may include transient coordinate
  `structure_patches` or affected-entry `topology_patches`; ordinary project
  reads return empty patch lists.
- Save advances the checkpoint to the working revision without creating a
  reversible edit command.

## Workspace presentation

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/workspace/presentation` | Read the installation's shared camera preference. |
| `PUT` | `/api/v1/workspace/presentation` | Save a complete camera using its independent expected revision. |

`WorkspacePresentationV1` contains `schema_version: 1`, `revision`, `camera` and
`updated_at`. A missing preference returns revision 0 and null camera/timestamp.
PUT accepts `{expected_revision, camera}`; camera is non-null and contains mode,
three-element position/target/up vectors, positive radius and vertical FOV in
**radians**. Zoom derives from distance, FOV and viewport; radius controls focus/
clipping rather than an independent zoom scalar. The API checks finite native view-basis and projection-height arithmetic; the
client additionally validates projection in the actual viewport and reports
rendering refusal without disabling navigation.
Unknown camera/request fields are rejected.

The preference is one singleton across entries and projects, independent from
project commands, revisions, dirty state, timestamps, checkpoints, history and
Redo. Identical writes at the current expected revision preserve both revision
and timestamp. Stale writes, including stale identical poses, return HTTP 409
with code `presentation_revision_conflict`. Atomic comparison and update prevent
concurrent windows from silently replacing each other's acknowledged state.

This preference is excluded from projects, portable named scenes and archives.
Their existing schema 2 and legacy scene camera fields remain unchanged. The
browser supplies bounded local interruption recovery, with explicit **Save current
view** when its dirty recovery base differs from the server; API clients must
perform their own conflict reconciliation.

## Archive filename compatibility

Archive export accepts optional `filename_style: "legacy" | "neistra"`.
Omission preserves `.molweave.zip` for existing API clients. Current UI explicitly
requests `neistra`, producing `.neistra.zip`; its Compatibility disclosure offers
legacy naming for older releases. Import accepts both suffixes case-insensitively.
Naming does not change content, media types or schema2. Older compatible readers
can import current content with a legacy filename; unknown schemas remain rejected.
The archive artifact metadata and Content-Disposition use the selected suffix.

## Project Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Verify API and database access. |
| `GET` | `/api/v1/projects` | List project summaries, newest first. |
| `POST` | `/api/v1/projects` | Create a clean project. |
| `GET` | `/api/v1/projects/{project_id}` | Read project metadata, molecular summaries, and history. |
| `PATCH` | `/api/v1/projects/{project_id}` | Update project name and description. |
| `POST` | `/api/v1/projects/{project_id}/save` | Save the current working state as the checkpoint. |
| `POST` | `/api/v1/projects/{project_id}/history/undo` | Apply the latest inverse command. |
| `POST` | `/api/v1/projects/{project_id}/history/redo` | Reapply the next command. |
| `POST` | `/api/v1/projects/{project_id}/selection-atom-visibility` | Hide or show canonical selected atom detail as one reversible multi-entry command. |
| `POST` | `/api/v1/projects/{project_id}/surfaces` | Atomically create entry-owned surface objects. |
| `PATCH` / `DELETE` | `/api/v1/projects/{project_id}/entries/{entry_id}/surfaces/{surface_id}` | Update or remove one surface object. |
| `POST` | `/api/v1/projects/{project_id}/selection-representations` | Apply or reset a representation for a canonical selection as one reversible multi-entry command. |

## Entry and Group Endpoints

| Method | Path | Purpose |
|---|---|---|
| `PATCH` | `/api/v1/projects/{project_id}/entries/{entry_id}` | Rename and update entry description/metadata. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/duplicate` | Duplicate an entry with a stable new ID. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/visibility` | Show or hide an entry. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/lock` | Lock or unlock an entry. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/isolate` | Make only one entry visible. |
| `PUT` | `/api/v1/projects/{project_id}/entries/{entry_id}/viewer-settings` | Replace validated representations, components, and labels. |
| `DELETE` | `/api/v1/projects/{project_id}/entries/{entry_id}` | Delete an entry reversibly. |
| `POST` | `/api/v1/projects/{project_id}/groups` | Create a group containing specified entries. |
| `POST` | `/api/v1/projects/{project_id}/group-membership` | Move an entry batch to an existing group or Ungrouped as one reversible command. |
| `POST` | `/api/v1/projects/{project_id}/selections` | Save a canonical named selection as a reversible command. |
| `DELETE` | `/api/v1/projects/{project_id}/selections/{selection_id}` | Delete a named selection reversibly. |
| `POST` | `/api/v1/projects/{project_id}/measurements` | Create a distance, angle, or dihedral measurement. |
| `PATCH` | `/api/v1/projects/{project_id}/measurements/{measurement_id}` | Rename or show/hide a measurement. |
| `DELETE` | `/api/v1/projects/{project_id}/measurements/{measurement_id}` | Delete a measurement reversibly. |
| `POST` | `/api/v1/projects/{project_id}/scenes` | Save camera, visibility, viewer settings, and selection. |
| `POST` | `/api/v1/projects/{project_id}/scenes/{scene_id}/apply` | Apply scene entry state as one command. |
| `DELETE` | `/api/v1/projects/{project_id}/scenes/{scene_id}` | Delete a named scene reversibly. |

### Group membership

`group-membership` accepts `expected_revision`, a nonempty unique `entry_ids` list,
and `group_id` (an existing same-project group ID, or `null` for Ungrouped).
An optional canonical `selection` captures history context; group creation also
accepts this optional field without changing existing callers. The entire batch,
destination and selection references are validated before writes. Foreign or
missing references reject with structured 422 errors; stale revisions return 409,
including stale requests that otherwise would do nothing.

Only entries changing membership appear in the forward/inverse `entries.group`
actions. An exact no-op returns the current ProjectRead without changing revision,
history, timestamps or the redo branch. Empty groups remain available after moving
or deleting their final member. Locked entries may be reorganized. Membership edits
preserve molecular artifacts, entry timestamps, viewer settings and job provenance;
they emit no molecular patches. Project and affected-entry dirty state are derived
from the existing checkpoint comparison. No new migration or schema is needed.

## Molecular Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/formats` | Discover import/export capabilities and extensions. |
| `POST` | `/api/v1/projects/{project_id}/imports` | Validate and atomically import multipart structure files. |
| `POST` | `/api/v1/imports/{operation_id}/cancel` | Cancel parsing before artifact/project commit. |
| `GET` | `/api/v1/projects/{project_id}/entries/{entry_id}/structure` | Lazily read normalized data, its derived component hierarchy, and a viewer projection. |
| `GET` | `/api/v1/projects/{project_id}/entries/{entry_id}/original` | Download immutable original bytes. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/exports` | Generate one format adapter output. |
| `GET` | `/api/v1/artifacts/{artifact_id}` | Download an immutable generated or original artifact. |
| `POST` | `/api/v1/projects/{project_id}/contacts` | Find sorted nonbonded close contacts with a spatial index. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/transform` | Translate or rotate a whole entry or selected atoms. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/ligand-edits` | Apply one validated ligand graph, hydrogen, rotation, or cleanup command. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/protein-edits` | Apply one validated protein hierarchy, mutation, or hydrogen command. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/model-edits` | Apply a captured direct model action, including qualified ligand torsion. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/model-edits/preview` | Compute a disposable placement/rotation proposal without publication. |
| `POST` | `/api/v1/projects/{project_id}/entries/{entry_id}/selection-edits` | Apply one captured selection edit. |
| `GET` | `/api/v1/projects/{project_id}/edit-attempts/{attempt_id}` | Read bounded process-local Apply outcome evidence without replay. |
| `POST` | `/api/v1/projects/{project_id}/superpositions` | Superpose one protein entry onto another and report RMSD. |

## Job Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/jobs/definitions` | Read allowlisted definitions, role declarations, and parameter JSON schemas. |
| `POST` | `/api/v1/projects/{project_id}/jobs` | Validate and enqueue immutable input snapshots. The browser sends `expected_revision`. A mismatch returns 409 before job creation. Older clients that omit this field capture current included inputs at admission. |
| `GET` | `/api/v1/projects/{project_id}/jobs` | List durable project jobs, newest first. |
| `GET` | `/api/v1/jobs/{job_id}` | Read state, provenance, inputs, errors, values, and results. |
| `POST` | `/api/v1/jobs/{job_id}/cancel` | Cancel queued work or request running-child cancellation. |
| `GET` | `/api/v1/jobs/{job_id}/events` | Poll ordered events after optional `after_sequence`. |
| `POST` | `/api/v1/jobs/{job_id}/results/{result_id}/import` | Import a normalized result through one undoable command. |
| WebSocket | `/ws/jobs?project_id=...&after_event_id=...` | Stream durable project events from a global cursor. |

Submission does not increment the project revision because operational job
state is not an edit command. It snapshots each input's current artifact ID,
SHA-256, size, entry identity, role, and structure type in the queued
transaction. The HTTP process never executes a plugin. A separate worker claims
jobs and records ordered state, progress, log, and result events. Result import
does increment project revision and is undoable.

The demonstration request is:

```json
{
  "job_type": "molweave.demo.structure_statistics",
  "parameters": {
    "step_count": 5,
    "delay_ms": 100,
    "fail_at_step": null,
    "translation": [0.0, 0.0, 0.0]
  },
  "inputs": [{"role": "structure", "entry_id": "entry-id"}]
}
```

The worker validates result roles/media types, safe filenames, artifact
count/bytes, and importable normalized structures before publication. See
`docs/PLUGIN_GUIDE.md` for the public plugin contract.

### Quick minimization result provenance

The existing quick endpoints are `GET /api/v1/quick-minimization-capabilities`,
`POST /api/v1/projects/{project_id}/quick-minimizations`, and that project's
`quick-minimizations/{job_id}/proposal`, `/live` and `/apply` routes. Proposal/live
are reads; Apply posts the current `expected_revision` and `proposal_sha256`.
Submission resolves the requested mask and optional attached hydrogens against
current captured sources. It does not mutate the project. Apply publishes only
eligible mapped coordinates as one reversible command. Current connectivity is
authoritative; original files cannot authorize missing current bonds.

New jobs that construct a field add `result_values.effective_field`; the identical
object appears in the model ZIP's `local-model.json`. This is separate from the
unchanged strict quick report/proposal schema1:

```json
{
  "schema_version": 1,
  "model": "quick-local-v1",
  "components": [{
    "component_id": "entry-id:3",
    "entry_id": "entry-id",
    "atom_ids": [3, 7, 19],
    "method": "MMFF94",
    "coverage": "complete",
    "omissions": []
  }],
  "omissions": []
}
```

Membership contains sorted unique positive canonical IDs, disjoint per entry;
helpers/caps have no canonical membership. Component ID is `entry_id:min_atom_id`.
Methods are `MMFF94`, `UFF`, `geometry_repair` or `fixed_geometry` (no native field
installed for that fixed component). They identify actual final base treatment,
including fallback, rather than initial parameter availability. Native components
can additionally participate in approximate steric context.

Coverage is `complete` or `approximate` within the disclosed local objective.
Only MMFF94 may be complete; physical completeness is never claimed. Omissions
are unique keys from `uff_electrostatics`, `unsupported_site_electrostatics`,
`coordination`, `unsupported_physical_terms`, `fixed_only_native_terms` and
`current_connectivity`. Unsupported-site omissions do not deny native-native MMFF
electrostatics. Sparse-connectivity attribution comes from affected modeled
residue diagnostics, not disconnected membership alone. Fixed-only omitted
constants preserve moving forces and do not alone make their coverage approximate.
Overall omissions are the component union. Rebuilding replaces this provenance.

Jobs blocked before field construction and historical jobs may omit the object.
Consumers must validate version, structure and membership before displaying it;
unknown/malformed metadata is distinct from missing historical metadata. No
database, normalized, project or archive schema changes are required. Historical
results remain readable; Apply independently enforces corrected implementation
1.0.4/current-graph provenance and all existing scientific/source guards.

Import is `multipart/form-data` with one or more `files`, required
`expected_revision`, optional booleans `generate_3d` and `infer_bonds`, and an
optional `operation_id`. The complete batch is parsed and checked before one
reversible project command publishes any entry. An SDF or SMILES file may
produce multiple entries.

Export accepts:

```json
{"format": "xyz", "acknowledge_losses": false}
```

If known blocking losses exist, the first request returns HTTP 409 with
`export_loss_acknowledgement_required` and structured warnings. Repeating with
explicit acknowledgement generates an immutable artifact.

When `NEISTRA_ENABLE_TEST_ROUTES=1`, the test harness exposes a fixture-only
seed endpoint under `/api/v1/testing`; normal startup never registers it.

## Lazy Structure And Component Contract

The structure endpoint returns the immutable `artifact_id` that produced its
normalized document, derived `ComponentHierarchyV1` and disposable viewer payload.
Artifact-keyed clients pass `?expected_artifact_id=<artifact-id>` and validate both
response `entry_id` and `artifact_id` before caching. If the entry no longer points
to that artifact when the request is captured, the server returns 409
`structure_artifact_conflict` without reading a different artifact. Refresh the
target; do not cache another current structure under the requested identity.

Once captured, a read stays bound to that immutable artifact even if the entry's
current pointer changes before the response is produced. Legacy callers may omit
the condition to capture the current artifact, and still receive its explicit ID:

```json
{
  "entry_id": "entry-id",
  "artifact_id": "normalized-artifact-id",
  "structure": {"schema_version": 1, "atoms": [], "residues": []},
  "hierarchy": {
    "schema_version": 1,
    "components": [
      {
        "id": "cmp-opaque-stable-id",
        "category": "ligand",
        "display_label": "BTN 300 · chain A",
        "chain_ids": [1],
        "residue_ids": [122],
        "atom_ids": [],
        "classification_source": "source",
        "classification_status": "assigned",
        "warnings": []
      }
    ],
    "warnings": []
  },
  "viewer": {"format": "mmcif", "data": "..."}
}
```

Categories are `protein`, `dna`, `rna`, `other_polymer`, `ligand`, `water`,
`solvent`, `ion`, `other_heterogen`, and `unclassified`. Membership is expressed
through chain/residue IDs; `atom_ids` is used only when an atom lacks usable
hierarchy. Consumers derive exact atom unions from the returned normalized
document without duplicating category atom arrays. Classification source is
`source`, `fallback`, or `ambiguous`; status is `assigned` or `ambiguous`.

Coordinate-only client continuity seeds carry their new artifact identity and an
explicit provisional marker. They require the full immutable refresh before
chemistry controls or provenance can treat their warnings/hierarchy as complete;
that marker is transient client state, not part of this response or archive data.
Deploy matching client/server versions for the required response identity.

The projection is read-only. Neistra exposes no component rename,
reclassification, individual-style, individual-visibility or subset-export endpoint.
Exact ligand designation has its own entry-owned command below; projection reads do
not designate a ligand. `/api/v1` remains the transport prefix. Current project/archive
schema is 3, viewer schema is 2 and Alembic head is 0016.

## Exact ligand designation

Each `EntryRead.ligand_designation` is a typed `LigandDesignationV1`: status
`unresolved | selection_required | not_applicable | cleared | resolved | stale`,
assessed source artifact, durable instance UUID, complete canonical atom membership,
automatic/manual origin and assessment provenance. Candidate keys identify current
inventory choices; they are separate from durable instance UUIDs. Navigation, atom
selection, camera and visibility never author this field.

`ligand_assignments` lists all assigned instances in order. The designation
is their active projection or a single unassigned state. Only a resolved
active member supplies properties. The candidate endpoint accepts an
optional exact `component_id` filter and returns `assigned_candidates`
for resolved labels across pages. An empty filtered page does not imply
that an assignment has disappeared.

Use the designation route with `expected_revision`, `expected_artifact_id`
and one of the following actions.

| Action | Additional fields | Effect |
| --- | --- | --- |
| `assign` | `candidate_key`, `expected_input_hash` | Append and activate |
| `activate` | `instance_id` | Switch to a resolved role |
| `change` | `instance_id`, `candidate_key`, `expected_input_hash` | Replace the chosen role in place |
| `remove` | `instance_id` | Drop that role, fall back if active, clear if last |

The older Use and Clear forms remain available on entries with at most
one role. Ambiguous writes fail without changing project state.

| Route under `/api/v1` | Contract |
| --- | --- |
| `GET /projects/{project}/entries/{entry}/ligand-candidates` | Current-source-qualified bounded inventory page (`offset`, `limit`, maximum 48; UI pages use 12, `view=all\|likely`, default `all`), exact location/membership, qualified composition or unavailable reasons, provenance and warnings. |
| `PUT /projects/{project}/entries/{entry}/ligand-designation` | Revision-locked Use or Clear: `expected_revision`, `expected_artifact_id`, and either `candidate_key` with `expected_input_hash`, or `clear: true`. Ordinary reversible project command. |
| `POST /projects/{project}/ligand-designations/resolve` | Revision-locked controlled legacy assessment of distinct `entry_ids` (maximum 200). Preserves existing command/redo positions and completes only untouched unresolved migrated defaults. |
| `GET /projects/{project}/entries/{entry}/ligand-candidates/{candidate}/depiction` | Current-source-qualified disposable 2D result: `ready`, `unavailable` or `busy`, with reason and qualified composition/provenance. Ready output references a verified immutable SVG artifact. |

Exactly one fully qualified eligible candidate with no unresolved potentially eligible
boundary permits automatic designation. Multiple candidates require explicit choice.
The `likely` view filters confidently identified polymers, water and monoatomic ions
before pagination. Both views return the current designation independently of the
page. The full view allows supported water or ion choices with exact membership
through an explicit manual designation. A supported separate residue can retain
its identity across an external attachment. A standalone interpretation
may omit coordination or cap a supported attachment. Remaining uncertainty
can prevent formula, charge or mass independently. A drawing can omit confirmed external coordination when
the complete internal graph qualifies, with `current_graph_without_coordination`
provenance. A matched CCD reference has `wwpdb_ccd_reference:<component>`
provenance. Drawings supply an independent `depiction_input_hash`.
Composition requires separate qualification. Known element identities can
qualify heavy-site counts independently; unknown is null and known zero remains zero.
Missing or ambiguous designated membership becomes stale with recovery guidance,
without silently choosing another instance. Clear persists and suppresses reassignment.

A qualified prepared PDB phosphate compound can instead expose
`prepared_current:<component>` or
`prepared_fragment:<component>:<missing-heavy-count>` as drawing provenance.
Its composition refers to the current interpreted atoms. Property provenance
lists `prepared_current` or `prepared_fragment`, `prepared_component_<code>`,
the policy identifier and, for fragments, `prepared_missing_heavy_<count>`.
The reference column remains empty for these models.

Each candidate also exposes derived `occurrence_count` (positive integer or null),
`occurrence_basis` and `occurrence_reason`. A known count has exactly one basis and
no reason: `qualified_representation_v1` counts matching strictly qualified graph
representations across the complete current entry; `verified_source_entity_v1`
counts complete instances of one verified original source entity. Source identity
does not assert current chemical equality. An unavailable count has no basis and an
explicit reason, never zero or a guessed one. Page size, instance ordinals, other
entries and symmetry expansion do not contribute to a total. Unknown potential
matches prevent exact chemical totals; independently verified source totals may
remain available. Counts never change designation eligibility or persisted state.

Counting shares the two drawing work slots, with single-flight same-input admission
and no queue. A miss can return `occurrence_work_busy`; an admitted counting batch
uses a cooperative two-second budget. Input limits are 1,024 potential instances,
8,192 candidate sites and 1,024 sites per candidate. The process-local immutable
summary cache retains at most 64 entries, 256 KiB per entry and 8 MiB of encoded
key/value bytes; these are not Python-heap or process-memory limits. Cache hits
still verify current normalized and original inputs. Busy/time refusals are not
retained. One page-level Retry counts action refetches metadata without changing
the exact choice, drawings, canonical selection or project revision. These limits
do not bound existing whole-original preparation or interrupt a library call.

Candidate pages and drawings are read-only to molecular content; choosing a ligand
does not prepare it. Cache bindings include exact source and implementation policy;
coordinate-only reuse requires matching qualified chemical input. Drawing admission
retains at most 1,024 content records / 128 MiB, 4,096 source bindings, 512 KiB per
SVG, and 1,024 admitted layout atoms. Capacity returns an explicit unavailable/busy
result rather than inventing a drawing. Originals remain immutable. See
[scientific limits](SCIENTIFIC_LIMITATIONS.md#exact-ligand-designation-and-disposable-depictions-158)
and [migration/rollback](DEVELOPMENT.md#upgrading-exact-ligand-designation-0016).

## Selection Contract

Molecular selection uses `SelectionV1`:

```json
{
  "schema_version": 1,
  "atoms": [
    {"structure_id": "019fb497-841f-7239-b6a0-618ef7cdac34", "atom_id": 1}
  ],
  "granularity": "atom",
  "source": "inspector"
}
```

`atoms` is a unique, lexicographically ordered set of stable
`(structure_id, atom_id)` references. Granularity is `atom`, `residue`, `chain`,
or `structure`; source is `viewer`, `project`, `sequence`, `inspector`, or
`saved`. Granularity and source describe the latest operation and do not create
alternate molecular identities.

Saving accepts:

```json
{
  "expected_revision": 4,
  "name": "Active site",
  "selection": {
    "schema_version": 1,
    "atoms": [{"structure_id": "entry-id", "atom_id": 42}],
    "granularity": "residue",
    "source": "inspector"
  }
}
```

The response is the revised complete project. Saved names are unique within a
project using case-insensitive comparison. Entry deletion removes invalid
references in the same reversible command and adds an
`invalid_selection_references_removed` warning to the saved selection.

### Selection representation action

The project-level action accepts the same canonical `SelectionV1` and applies
atomically across every referenced entry:

```json
{
  "expected_revision": 8,
  "selection": {
    "schema_version": 1,
    "atoms": [
      {"structure_id": "entry-id", "atom_id": 42},
      {"structure_id": "entry-id", "atom_id": 43}
    ],
    "granularity": "residue",
    "source": "project"
  },
  "action": "apply",
  "style": "thick-stick"
}
```

`action` is `apply` or `reset`. Apply requires one of `line`, `stick`,
`thick-stick`, `ball-and-stick`, `space-filling`, `backbone`, or `cartoon`;
reset requires `style` to be absent. Reset accepts optional `channel` with values
`atomic`, `polymer`, or `all` (the backward-compatible default). Apply derives
its channel from the style and rejects an explicit non-`all` reset scope.
An empty selection, stale/unknown atom
reference, duplicate or noncanonical reference, or incompatible polymer target
returns a validation/operation error without changing any entry. Backbone and
Cartoon require exact complete supported protein, DNA, or RNA residues with
their required trace atoms in every selected entry; partial or mixed-invalid
multi-entry requests fail as a whole.

A successful changed action returns the revised complete project and increments
the project revision exactly once. Complete no-ops return the unchanged project,
preserving dirty state, history and Redo. Atomic styles replace selected atoms only among
the five atomic styles; polymer styles replace them only between Backbone and
Cartoon. Reset removes selected atoms from its requested channel(s); atomic/all
resets also show the target's atom detail. Polymer-only resets preserve atomic
assignments and atomic hiding. The existing
entry viewer-settings endpoint may preserve but cannot mutate
`selection_representations`; callers must use this project-level action so
validation, atomicity, history, and topology reconciliation cannot be bypassed.

## Viewer, Measurement, And Scene Contracts

Viewer settings use `schema_version: 2` or `3` on writes. Version 3 stores local
polymer visibility and per-channel color and opacity overrides. Retain these
fields on whole-entry settings writes. Use
`POST /api/v1/projects/{project_id}/selection-channel-appearance` to change them.
Supply `expected_revision`, a canonical `selection`, and `channel` (`atomic`
or `polymer`). Supply `visibility` (`hide` or `show`), an `appearance` object,
or `reset: true` by itself. `appearance.color` accepts a `color_by` theme and
`custom_color` when the theme is `custom`. `appearance.opacity` accepts a number
from 0 to 1. Set either field to `null` to inherit, or omit it to keep its current
value. Polymer actions require complete supported residues. A change uses one
revision and one undo entry across all targeted entries. A no-op preserves both.

Ordinary representations
may be empty and must have unique IDs.
Supported entry-level styles are `cartoon`, `backbone`, `line`, `stick`,
`thick-stick`, `ball-and-stick`, and `space-filling`. Whole-entry surfaces
are independent objects in `surface_objects`. Color schemes are `element`,
`chain`, `residue`, `secondary-structure`, `structure`, and `custom`; opacity
is in `[0, 1]`. Component and label visibility use explicit booleans.
Selection representation records contain a style and canonical entry-local atom
IDs. Their atomic/polymer geometry uses element coloring and full opacity before
independent selection appearance overrides. Selection surface membership is a
separate contract documented below; it does not replace these channels.

Component visibility includes `hydrogens` and `nonpolar_hydrogens`, both
defaulting to `true` for additive compatibility. `hydrogens=false` is
authoritative and hides all explicit hydrogens while preserving the dependent
value. Otherwise `nonpolar_hydrogens=false` requests the polar-only mode. That
mode renders only explicit hydrogens with projected bond connectivity to N, O,
S, F, Cl, Br, or I. This is a viewer contract, not an atom-edit, hydrogen
inference, protonation, or hydrogen-bond-analysis API. Existing clients that
omit the field retain the prior all-hydrogen behavior; `/api/v1` is unchanged.

Measurements persist a name, kind, ordered atom references, visibility, and
warnings. Distance requires two distinct atoms, angle three, and dihedral four.
Display values are recalculated from authoritative coordinates.

Scenes persist a typed camera (`mode`, `position`, `target`, `up`, `radius`),
entry visibility/settings, and `SelectionV1`. Mol* snapshots are never
accepted. Applying a scene revises the project; the client then restores its
camera and transient selection.

Contact requests contain `entry_id`, `cutoff`, and `minimum_distance`. Results
contain two canonical atom references and a distance in angstroms. Explicitly
bonded pairs are excluded.

## Coordinate Command Contracts

### Atomic selection transform

`POST /api/v1/projects/{project_id}/selection-transform` accepts the entire
canonical selection, including atoms in multiple entries:

```json
{
  "expected_revision": 7,
  "selection": {"schema_version": 1, "atoms": [
    {"structure_id": "entry-a", "atom_id": 2},
    {"structure_id": "entry-b", "atom_id": 7}
  ]},
  "rotation_matrix": [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  "translation": [1.5, 0, 0]
}
```

This is an affine world-space transform `x′ = R x + translation`, in angstroms.
The interactive client converts its captured centroid and movement to this offset;
the server does not infer a pivot or extract a target from the inspector's entry.
Require finite orthonormal rotation and determinant +1 (absolute tolerance `1e-10`,
no relative tolerance), rejecting scale, shear and reflection without repair.
Selection references are nonempty, unique and canonically ordered. Validate the
whole batch against current project/artifact/lock state before publication.

One transform applies to requested stable IDs in every conformer and records one
`coordinates.transform` command using existing `entry.coordinates` actions. Return
ProjectRead with affected-entry coordinate patches. Original uploads and unselected
coordinates remain unchanged. Stale revision rejects with 409. Invalid references,
locks or matrix inputs reject without partial publication/project changes.

Movement no greater than `1e-9` angstrom on any coordinate in any conformer is a
no-op: return the unchanged project without artifacts, history, revision/timestamp
changes or redo truncation. This endpoint is additive; the numerical endpoint
below retains its existing identity-transform rejection and Euler convention.
The transform endpoint itself requires no additional migration; see the current
project/viewer/archive schema-2 boundary for independent surfaces.

### Numerical transform and superposition

A transform request uses angstrom translations, degree rotations, a canonical
selection snapshot, and one explicit pivot policy:

```json
{
  "expected_revision": 7,
  "entry_id": "moving-entry-id",
  "scope": "selection",
  "selection": {
    "schema_version": 1,
    "atoms": [{"structure_id": "moving-entry-id", "atom_id": 42}],
    "granularity": "atom",
    "source": "inspector"
  },
  "translation": [1.5, 0.0, 0.0],
  "rotation_degrees": [0.0, 0.0, 30.0],
  "pivot_mode": "custom",
  "pivot": [4.2, -1.0, 8.5]
}
```

`scope` is `structure` or `selection`. `pivot_mode` is
`structure_centroid`, `selection_centroid`, or `custom`; only the last accepts
an explicit pivot. Rotations compose X, then Y, then Z. The same rigid matrix
is applied to the requested stable atom IDs in every conformer.

Protein superposition accepts distinct moving and reference entry IDs,
`mode: "backbone" | "selection"`, and a selection. Backbone mode matches
unambiguous `N`, `CA`, `C`, and `O` hierarchy identities. Selection mode
partitions the canonical atom set by entry and matches the complete protein
identity rather than click order. A successful response contains the revised
project and:

```json
{
  "moving_entry_id": "moving-entry-id",
  "reference_entry_id": "reference-entry-id",
  "mode": "backbone",
  "atom_count": 128,
  "rmsd": 0.7421
}
```

Coordinate commands reject locked entries, identity/no-op transforms, invalid
or empty selected scopes, non-finite values, fewer than three correspondences,
unequal or ambiguous identities, underdetermined geometry, and
reflection-only fits. The reference entry is never changed.

Each returned coordinate patch contains `entry_id`, the new authoritative
`artifact_id`, sorted stable `atom_ids`, and matching active-conformer
coordinates. Patches are response hints for incremental viewers, not stored
project state. Reloading always reconstructs the same coordinates from the
entry's current immutable normalized artifact.

## Ligand Edit Contract

Ligand edits use a discriminated `operation` field and always include
`expected_revision`. Supported operations are `atom.add`, `atom.delete`,
`atom.element`, `atom.charge`, `bond.add`, `bond.delete`, `bond.order`,
`hydrogen.add`, `hydrogen.remove`, `bond.rotate`, and
`coordinates.cleanup`. Atom deletion accepts stable `atom_ids`; bond rotation
accepts one `bond_id`, an exact movable-side atom-ID set, and a degree angle.
Cleanup accepts `force_field: "auto" | "mmff" | "uff"`, a bounded iteration
count, and an optional local atom-ID set.

A successful response contains the revised project, structured molecular
warnings, and a report listing created, deleted, and changed stable IDs. Cleanup
also reports the actual `MMFF` or `UFF` method and convergence. Every response
includes an affected-entry topology patch so the client refetches and replaces
only that viewer projection.

Invalid valence, unsupported elements or bond orders, unavailable explicitly
requested force-field parameters, locked entries, ring/terminal/incorrect-side
bond rotation, and stale revisions fail without publishing an artifact or
advancing the project revision. Stable per-entry atom and bond allocators do not
rewind through undo, redo, or a discarded history branch.

## Selection-driven molecular edits (issue #69)

`POST /api/v1/projects/{project_id}/entries/{entry_id}/selection-edits` is additive;
existing low-level ligand/protein contracts retain their behavior. Send
`expected_revision`, `expected_artifact_id`, a canonical `SelectionV1`, and an
`action` discriminated by `operation`:

- `atom.element`: `element` in C/N/O/S/F/Cl/Br/I, one selected atom. A supported
  terminal H is replaced with a new heavy-atom identity.
- `atom.charge`: `delta` equal to -1 or 1, one selected heavy atom; result must
  remain within -1/0/+1 and pass chemistry validation.
- `atom.delete`: selected heavy atoms within one eligible component.
- `hydrogens.prepare`: complete valence H on the selected eligible component.
- C2 adds `fragment.replace` with `fragment` equal to `methyl`, `ethyl`,
  `hydroxyl`, `amino`, `carboxylic_acid` or `phenyl`, targeting one terminal H.
- C2 adds `bond.create`, `bond.delete`, and `bond.order` (integer `order`1/2/3),
  targeting exactly two selected heavy endpoints. No bond ID is accepted.
- C3 adds `residue.mutate` with `target_name` from the existing 20 standard
  amino-acid names, targeting exactly one complete polymer residue in a protein
  or complex. The service delegates to the existing constrained protein template
  editor; it does not apply small-molecule saturation/protonation to the protein.

The result contains `project`, structured `warnings`, a created/deleted/changed
identity `report`, `replacements` mapping consumed H IDs to new heavy IDs, and
transient `selection_after: SelectionV1`. The latter preserves surviving operand
IDs/maps replacements, or selects the complete new residue after mutation.
Clients apply it only if the captured project/revision/selection still owns the
response. It is not project/checkpoint/archive state or a new selection schema.
Automatic local hydrogen changes form part of the same artifact/history command.
The complete operand selection is retained in the history snapshot. Existing
affected-entry topology patches and deleted-reference reconciliation apply.

The backend verifies one unlocked entry, a current revision/artifact, a connected
prepared closed ligand component and the documented chemistry/geometry limits
before publication. This supports eligible components inside complexes without
sanitizing or changing the surrounding protein. Unknown charges/orders, invalid
valence/geometry, ambiguous boundary/alternate/stereo chemistry, empty/mixed
selection and unsupported operations reject atomically with existing structured
API errors. Aromatic changes, ambiguous E/Z order edits and unsupported generated
geometry reject; local saturation is part of bond/fragment commands. Partial,
mixed or ambiguous residue selection rejects without choosing a default target.
See [editing guidance](MOLECULAR_EDITING.md).

## Protein Edit Contract

Protein edits use a discriminated `operation` field and always include
`expected_revision`. Supported operations delete atoms, residues, chains,
waters, or common ions; rename a chain; renumber a chain from a positive start
using a positive step; mutate one residue to one of the 20 standard amino
acids; and add or remove hydrogens. Hydrogen addition accepts an optional
residue scope and a pH in `[0, 14]`.

Chain rename preserves normalized chain identity while changing its authored
and display labels. Chain renumbering changes authored residue numbers, clears
insertion codes, and preserves normalized residue identity. Standard amino-acid
mutation preserves `N`, `CA`, `C`, and `O` coordinates and rebuilds side-chain
atoms from the pinned PDBFixer/OpenMM template data.

A successful response contains the revised project, structured warnings, and a
report listing created, deleted, and changed stable atom and bond IDs. It also
contains an affected-entry topology patch so the client replaces that viewer
projection and reconciles transient and saved selection references.

Template operations require an unambiguous single-model polymer hierarchy.
Alternate conformers, duplicate atom names within the target residue, missing
required backbone atoms, unsupported target residues, locked entries, and stale
revisions fail without publishing an artifact or advancing the project
revision. Stable per-entry atom and bond allocators do not rewind through undo,
redo, or a discarded history branch.

Atom and residue movement uses the existing `transform` endpoint with an exact
canonical atom selection. This is an unconstrained Cartesian edit. The protein
editor surfaces missing-template, unsupported-residue, terminal, alternate
conformer, severe-clash, and questionable-hydrogen warnings, but it is not a
complete structure-preparation, protonation, rotamer, or force-field workflow.

## Errors

Domain failures use stable codes:

| HTTP | Code | Meaning |
|---|---|---|
| 404 | `project_not_found` | The project ID is unknown. |
| 404 | `entry_not_found` | The entry ID is unknown in the project. |
| 409 | `revision_conflict` | `expected_revision` is stale. |
| 409 | `history_unavailable` | The requested undo or redo does not exist. |
| 404 | `job_not_found` / `job_result_not_found` | The job or result ID is unknown. |
| 409 | `job_conflict` | The requested lifecycle transition is invalid. |
| 409 | `export_loss_acknowledgement_required` | Output would discard blocking information. |
| 413 | `structure_file_too_large` | One file exceeds the configured byte limit. |
| 413 | `aggregate_upload_too_large` | The multipart request exceeds the aggregate limit. |
| 413 | `atom_hard_limit_exceeded` | A parsed entry exceeds the atom hard limit. |
| 422 | `unsupported_format` | No adapter owns the extension or requested format. |
| 422 | `parse_failed` / `no_atoms` | The named file cannot become a molecular structure. |
| 422 | `invalid_project_operation` | The command violates a project invariant. |
| 422 | `invalid_job_operation` | Parameters, roles, inputs, or results violate the definition. |
| 499 | `import_cancelled` | Preparation was cancelled before commit. |

FastAPI/Pydantic validation failures retain FastAPI's structured HTTP 422 body.

## Selection appearance (issue #29)

`POST /api/v1/projects/{project_id}/selection-appearance` accepts
`expected_revision`, canonical `selection`, `property: "color"`, and
`action: "set" | "reset"`. Set requires a six-digit `color` such as `#ff00ff`;
reset omits it. Color set accepts optional `color_mode: "all" | "carbon"`;
omission means all selected atoms. Carbon mode colors selected C and explicitly
restores native element colors on other selected atoms, including a no-C selection.
It does not change atoms outside the selection. Mode is invalid on reset/hydrogen
requests. The public input color remains a hex value, never `"element"`.
One successful action updates all selected entries atomically
and is undoable. Invalid references/parameters return 422 and stale revisions
return 409. Entry viewer-setting requests preserve omitted color assignments
and cannot mutate them directly. Existing representation reset remains separate.

The same endpoint accepts `property: "nonpolar_hydrogens"` with a strict boolean
`show` for `set`, or no value for `reset`. Only explicit H atoms in the selection
are targeted; no-H selections return 422 without a command. Original references
are all validated, including selected heavy atoms. Polarity is evaluated by the
viewer on full projected connectivity, so selecting polar H can store a preference
without changing its visibility. Color and hydrogen values cannot be combined in
one request. Omitted hydrogen assignments in entry settings are also preserved.

The styling and compact molecular-editor H icons resolve existing selected H plus one-hop H
neighbors of selected heavy atoms from the current normalized graph before
submission. It sends that explicit H selection through this same endpoint;
heavy-only API requests retain their existing no-H refusal. Captured selection,
project epoch and artifact checks are transient client guards, not new wire fields.
The revision guard remains authoritative for concurrent server changes.

## Independent surface objects (issue #57)

`POST /api/v1/projects/{project_id}/surfaces` accepts `expected_revision` and a
nonempty `surfaces` batch. Each item has `entry_id`, optional `name`, `source`,
and optional `appearance` (1–100 definitions/request). All targets are validated before any change; one batch
creates one reversible command. Surface IDs validate/serialize as canonical UUIDs,
including imported entry and scene definitions. Creation always makes distinct UUIDv7 objects,
including repeated creation from the same selection. Maximum: 16 objects/entry.

Sources:

- `{"kind":"entry"}` follows the owner's current topology using native geometry.
- `{"kind":"fragment","profile":"molecular-v1","atom_ids":[1,2]}` captures
  sorted, unique, positive entry-local IDs.
- `{"kind":"pocket","profile":"pocket-v1","radius":5,"seed_atom_references":[{"structure_id":"entry-id","atom_id":1}]}`
  captures sorted references across included entries. Display-hidden atoms
  are valid. Excluded seed entries suspend existing pockets. Creation/source replacement requires current protein context on the
  owner. Radius is finite, 2–12 Å in 0.5 Å steps.
- `pocket-v2` uses the same radius and reference fields for ligand-facing
  lining. Supply one complete resolved assignment or eligible ligand candidate
  from one included entry, in the receptor's current coordinate frame.
  The saved profile is immutable. Repeat it on source replacement. A radius-only
  update keeps the exact captured references even if the active choice changes.

`GET /api/v1/projects/{project_id}/entries/{entry_id}/pocket-seeds`
requires `expected_artifact_id`. For an included entry it returns the entry
and artifact IDs plus selectable likely ligand labels and exact atom lists.
Resolve unassigned selections against these complete molecules. A display
component may group several independent molecules. Resolved assignments
also qualify even when they required a manual correction.

`PATCH /api/v1/projects/{project_id}/entries/{entry_id}/surfaces/{surface_id}`
accepts `expected_revision` and optional `name`, `visible`, `source`, `appearance`.
Source replacement is explicit and cannot change kind. Appearance is a complete
object: `color_by`, `custom_color`, `opacity`, `mode` (`solid`/`mesh`),
`inherit_atom_colors`. Defaults are element, #3b82f6, 0.45, solid, false.
Supported themes are the existing entry themes. Exact unchanged updates create no
history. `DELETE` on the same route accepts `{"expected_revision":N}` and removes
only that object, including when protein context is unavailable. Hiding/removal
never creates a replacement representation. Stale revisions return 409; invalid
operations return 422 without partial changes.

Viewer settings contain `surface_objects` and no legacy singleton fields. Generic
viewer-settings PUT preserves omitted objects and rejects altered objects. Scenes,
checkpoints, duplication, retained history and archives preserve complete settings.
Topology deletion prunes fragment atoms and all affected live/scene pocket seeds;
empty captured definitions are removed with exact inverse state. New atoms never
join captured sources. UI notices explain affected definitions. Runtime status,
meshes, and transient active-object selection are excluded from persisted state.
API success means a definition was saved, not that rendering succeeded.

**Compatibility:** project/viewer payloads and archive manifests are schema 2;
transport remains `/api/v1`. Legacy singleton endpoints `selection-surface` and
`selection-pocket-surface` return structured 410 migration guidance. Legacy surface
representation writes fail with guidance to the object endpoint. Upgrade old
clients together with the server. Schema-1 archives validate and convert on import;
schema-2 exports require an upgraded reader. Migration 0014 converts every retained
viewer snapshot. Back up both database and artifacts before upgrade. Downgrade
refuses any retained objects or empty ordinary representation sets; restoring the
complete pre-upgrade backup is the supported rollback.

## Selection atom-detail visibility (issue #38)

`POST /api/v1/projects/{project_id}/selection-atom-visibility` accepts:

```json
{
  "expected_revision": 4,
  "selection": {
    "schema_version": 1,
    "atoms": [{"structure_id": "entry-id", "atom_id": 1}],
    "granularity": "atom",
    "source": "viewer"
  },
  "action": "hide"
}
```

`action` is `hide` or `show`; a nonempty canonical SelectionV1 is required.
All references across entries are validated before any mutation. Hide unions the
captured IDs into `ViewerSettings.selection_hidden_atoms`; Show subtracts them.
Unchanged membership returns the current project without a revision/history entry.
Invalid targets/actions are 422; stale revision is 409. There is no surface atom
capacity limit on this display-state command.

Atomic representation Apply reveals its target in the same command; polymer
Backbone/Cartoon Apply preserves hidden membership. Representation Reset clears
its target's atomic/polymer assignments and hidden membership. Other settings,
coordinates, molecular artifacts and original bytes are unaffected. Show retains
prior assignments and remains subject to entry/component/isolation/H visibility.
Generic viewer-settings PUT preserves an omitted mask and rejects a changed mask;
use the dedicated action, representation Apply/Reset, or existing scene/history
operations. This is atomic-detail visibility, not atom deletion or subset export.

# Transient molecular interaction analysis

`POST /api/v1/projects/{project_id}/interactions` is read-only and requires
`{"inputs":[{"entry_id":"…","artifact_id":"…"}],"profile":"interaction-v1","frame":"workspace-cartesian"}`.
Inputs must be unique current normalized artifacts belonging to the project.
Foreign entries return 404; stale inputs 409; invalid requests 422; busy admission
429; resource limits 413; deadline 504. Client disconnect cancels execution.
Response contains input identities, profile/frame, deterministic interaction
records (canonical participants, endpoints, scope, geometry), per-type coverage,
warnings and admitted candidate count. No viewer projection or job worker is
required; no result is persisted. See [Interactions](INTERACTIONS.md).

## Direct molecular edits (issue #74)

`POST /api/v1/projects/{project_id}/entries/{entry_id}/model-edits` edits canonical
normalized records without requiring complete chemistry, one conformer or a closed
ligand component. It requires `expected_revision`, `expected_artifact_id`, one-entry
`selection`, and discriminated `action`. Current actions:

| Operation | Fields / operands |
|---|---|
| `atom.element` | recognized `element`; one atom, identity retained |
| `atom.charge.set` | absolute integer or null `charge`; one atom |
| `atom.delete` | exact selected atoms, including H and last atom |
| `bond.set` | `order`: null,1,1.5,2,3; two distinct atoms in the same entry |
| `bond.delete` | two endpoints; also records removal of native inferred display connectivity |

Optional `hydrogen_policy` defaults to `preserve`; `complete_if_possible` attempts
local additive hydrogen proposals on changed heavy sites and immediate canonical
neighbors. Independent sites may succeed; unsupported sites produce a report and
warning while retaining the direct edit. Explicit H deletion is never reversed.
The result uses the selection-edit response: project, report, warnings,
replacements and selection_after, with one reversible history command. Locks,
stale revisions/artifacts, absent/mixed operands, invalid structural values and
no-ops refuse publication. Incomplete chemistry produces durable warnings.

`neistra_modeling` normalized metadata version1 stores authored endpoint-pair bond
exclusions. Native rendering applies them without assigning inferred chemistry;
adding a canonical bond clears its exclusion, atom deletion prunes references,
and Undo restores metadata exactly. Existing selection-edits and ligand-edits
HTTP semantics remain unchanged. See [molecular editing](MOLECULAR_EDITING.md)
for the implemented workflow, verification and scientific limits.


`POST /api/v1/projects/{project_id}/molecules` creates an entry and first atom in
one command. Supply expected_revision, name, element (default C) and nullable
integer charge (default0). The response adds entry_id to the ordinary edit response.
The first atom starts at the origin; generated provenance and nullable source/
original fields distinguish it from an upload. Undo removes the entry; Redo
restores its identity and artifact.

Additional direct actions:

| Operation | Fields / operands |
|---|---|
| `atom.add` | recognized element, nullable charge (default0), direction0–5; one attachment atom or an explicitly selected empty entry. Optional finite coordinates explicitly position a disconnected atom with empty selection; that point is used in each conformer. |
| `fragment.attach` | one heavy anchor or terminal H to replace; methyl, ethyl, hydroxyl, amino, carboxylic_acid, phenyl, cyclopropyl, cyclobutyl, cyclopentyl, cyclohexyl or methoxy; direction0–5 and rotation0–5. |
| `bond.rotate` | exactly two current ligand bond endpoints; strict positive `moving_endpoint_id` identifies the moving graph side; finite `angle_degrees` is relative to the fixed→moving axis. |

`POST /api/v1/projects/{project_id}/entries/{entry_id}/model-edits/preview` accepts
the same request for placement actions, performs the same structural/ownership
validation and candidate computation, and publishes nothing. It returns captured
revision/artifact, entry_id, atoms with string preview_id/element/coordinates,
coordinate-only bonds, existing removed_atom_ids and warnings. New ghost IDs are
not canonical AtomReferences. Apply sends the captured action to model-edits,
which validates again and recomputes it. Preview does not reserve identities.
Generated coordinates cover all conformers; retained coordinates stay exact.
Optional H merges only new H/bonds from an eligible helper, retaining the direct
candidate exactly when completion is unavailable. Existing legacy HTTP endpoints
retain their behavior; compact and advanced manual atom/bond UI share direct edits.

Bond rotation preview additionally returns nullable `rotation`: `axis_atom_ids`
(fixed, moving), `moving_endpoint_id`, requested `angle_degrees`,
`rotating_atom_count`, `fixed_atom_count` and `no_op`. Counts include all explicit
H; both endpoints count as fixed. It uses the supported ligand single/nonaromatic/
nonring/nonterminal admission. Each conformer uses its own axis; nonfinite or
invalid frames refuse atomically. Pure rotation preserves graph/chemistry and
bypasses H maintenance. Zero/full-turn or exactly unchanged Apply returns
`applied: false`, without artifact/history/floor allocation.

Model/selection Apply optionally accepts `X-Neistra-Edit-Attempt: <UUID>`; preview
does not register attempts. `GET /api/v1/projects/{project_id}/edit-attempts/{attempt_id}`
returns `Cache-Control: no-store` with server-instance/attempt/project identity,
nullable entry/kind/expected revision/artifact, phase (`pending`, `finishing`,
`finished`, `unknown`), nullable outcome (`saved`, `not_applied`, `unknown`),
committed revision/artifact and reason. Commit proof can survive a response failure.
Missing/expired/restarted/different-process records mean unknown. Reusing a token
returns a conflict and never executes it again. Registry admission failure refuses
dispatch. These are bounded process-local receipts, not durable exactly-once jobs.

Scientific work runs in an isolated child from immutable input, with fresh atomic
revision/artifact/lock checks before publication. Busy admission returns
`429 editing_busy` and `Retry-After: 1`. Only disposable previews use bounded retry;
never replay an uncertain Apply automatically. Closing the client panel does not
cancel an already submitted Apply. See [execution settings and limits](DEVELOPMENT.md#structure-editing-execution).

Draft chemical export remains distinct from the structure viewer projection.
A representational loss requiring acknowledgement returns409 without publishing an
export artifact; retry with the existing acknowledgement field only after reviewing
warnings. Unsupported chemistry/field representation returns a typed422; use a
native project archive rather than repairing canonical records to force export.
Unknown-charge defaults in MOL/SDF/MOL2, unknown-order defaults in MOL/SDF, modeled
MOL2 types and native bond-exclusion loss are explicit. SMILES refuses unknown
charge/order or invalid assigned chemistry. None of these checks gates direct edits.
Modeled MOL/SDF/SMILES also report blocking `implicit_valence_interpretation`:
external readers may interpret absent H through valence defaults even after literal
H deletion. Acknowledgement authorizes that representation, never canonical repair.


## Geometry-aware hydrogen building (issue #77)

The existing model-edits and model-edits/preview routes additionally accept:

| Action | Fields |
|---|---|
| hydrogens.complete | scope: selection (default) or entry |
| hydrogens.add | count: strict integer1..4 (default1); geometry: linear, trigonal_planar or tetrahedral (default); orientation: strict integer0..5 (default0) |

Selection completion maps terminal H to their heavy parent. Entry scope uses the
explicit path entry; empty selection is allowed, never a default entry. Add N H
requires exactly one heavy parent. Explicit H actions require hydrogen_policy
preserve. Revision/artifact/lock/mixed-reference checks apply equally to preview
and Apply. Apply recomputes from canonical state; clients cannot submit candidate
positions. Legacy selection/ligand/protein HTTP semantics remain unchanged.

Model-edit responses add applied:boolean and optional hydrogen_report; previews
include the same optional report with string ghost IDs and no durable writes.
Report fields: status complete|partial|unchanged|unresolved; target_count,
completed_count, unchanged_count, skipped_count, unprocessed_count,
added_hydrogen_count; diagnostics (canonical atom_id, stable reason, message,
conformer_ids), full reason_counts, diagnostics_truncated. A successful site is
atomic across conformers. Status concerns counts/eligibility, not preparation.

A standalone zero-addition/unresolved request returns200 with applied=false and
unchanged project/artifact/history/Redo/dirty/counters/persisted warnings. The
transient report explains why. A direct edit remains applied even if its optional
completion adds nothing. Runtime failures do not silently discard direct changes.

Limits are server-owned:4096 target sites,4096 H,16384 added coordinate rows,
1024 atoms/context,16384 total analyzed atoms/request,200 detailed diagnostics.
Budget-unprocessed sites are explicit and never partly added. The entry atom hard
limit also applies. Existing stable IDs, generic history, source artifacts and
native archive schemas are reused; no migration is introduced.

## Local bond-H reconciliation (issue #81)

`POST /api/v1/projects/{project}/entries/{entry}/model-edits` and its `/preview`
accept `hydrogen_policy: "reconcile_if_possible"` for `bond.set`/`bond.delete`.
Existing omitted policy remains `preserve`; `complete_if_possible` remains additive.
Other action/new-policy combinations refuse without publication. Revision, artifact,
lock and canonical selection guards apply to preview and mutation alike.

The optional `hydrogen_reconciliation_report` is distinct from `hydrogen_report`.
It contains captured policy, status complete/partial/unchanged/unresolved, target/
completed/unchanged/skipped/unprocessed counts, added/removed/moved H counts, per-site
canonical ID lists, bounded diagnostics with reason/conformer IDs, full reason_counts
and diagnostics_truncated. Skips preserve the direct edit, not false chemical success.
Temporary preview addition IDs are recomputed on Apply; ghosts use preview strings
and do not become canonical operands. Never submit preview coordinates for mutation.

Preview includes `moved_atoms` with existing atom_id and active old/new coordinates,
`removed_atom_ids`, `removed_atoms` with old coordinates for removal markers,
noncanonical added ghosts, affected bonds and the same report.
It publishes no artifacts/history/counters and does not change Redo. Apply recomputes
from captured input; stale revision/artifact requests cannot overwrite newer edits.
A successful mutation publishes one existing generic molecular command, including
removed-H reference reconciliation and allocation floors. Standalone H/additive and
legacy preparation/ligand/selection APIs retain their contracts. No new migration.

## Automatic local hydrogen maintenance (issue #92, C1)

The direct model-edit route additionally accepts `hydrogen_policy: "automatic"`
for ordinary atom, fragment and bond operations. Omitted `preserve`, additive
`complete_if_possible`, bond-only `reconcile_if_possible` and standalone legacy H
actions retain their existing meanings. The automatic policy is explicit; it does
not change old clients' request defaults.

The requested direct draft is retained while supported changed/new heavy sites
and immediate canonical neighbors receive local H maintenance. Automatic deletion
of a heavy atom also removes H whose sole canonical bonded neighbor is a selected
heavy atom, including represented labelled H. Missing/display-only connectivity
does not authorize a cascade. Nonterminal ownership uncertainty warns. Explicit H
deletion and H-endpoint bond edits do not immediately saturate their affected
parent; they do not infer a different charge.

Automatic reports reuse `hydrogen_reconciliation_report` with `policy: automatic`.
They distinguish accepted, unchanged, protected/unsupported and budget-unprocessed
sites; one site's changes must succeed in every conformer. Newly placed atoms
participate using their actual generated identity evidence. Routine maintenance
never changes assigned formal charges or heavy coordinates, and a skipped H site
cannot block an otherwise valid direct edit. The existing supported local profile
also admits bounded single-bond S-1/S0/S+1 states in this new policy, without
extending legacy profiles or claiming protonation prediction.

Automatic maintenance additionally admits a disclosed provisional local aromatic
carbon profile: ordinary unlabelled nonradical C with assigned formal charge zero,
consistent aromatic flags/orders, at least one aromatic edge, only single/aromatic
heavy edges and one to three heavy neighbors. Its total attached H target is
`3 - heavy_degree`, using existing trigonal-planar placement. Authored bonds and
heavy coordinates remain fixed. `model_hydrogen_provisional_aromatic_carbon` warns
that this is local coordination, not aromaticity validation or protonation choice;
inference messages retain the method. Unsupported/protected sites remain unchanged
with diagnostics. Legacy/additive contracts do not acquire this behavior.

Preview and Apply use the same computation, captured guards and generic molecular
publication/history path. Shared target/H/coordinate/analysis/diagnostic budgets
remain bounded. No new schema, migration, worker or plugin is introduced. The
compact UI sends automatic for ordinary direct edits and their placement previews,
including direct edits from the advanced inspector. It exposes no policy preference.
One-click addition uses preserve as documented below; legacy HTTP operations remain
available independently of their retired UI launchers.

## Bounded one-click hydrogen addition (issue #92, C2)

`model-edits` additionally accepts `action: {"operation": "hydrogens.add_one"}`
with exactly one selected heavy atom. It requires the existing preserve policy
(the omitted default), no count/geometry/orientation fields, and the usual revision,
artifact and lock guards. It applies immediately; it is not a placement-preview
action. Existing configurable `hydrogens.add` and completion contracts remain.

One successful request adds exactly one ordinary explicit H in every conformer,
keeps the heavy parent selected and updates that parent's formal charge only for
the approved finite C/N/O/S transitions. See the
[state table](plans/issue-92-automatic-hydrogen-editing.md#one-click-h).
Counts include all canonical bonds/H regardless of visibility. The server refuses
unknown/protected local chemistry, unsupported valence/charge, conjugated charge
transitions, hypervalent S and undetermined new stereo. Sulfonium assessment keeps
the candidate H explicit; an implicit-H projection can omit its stereo possibility.

A refusal returns structured 422 without publishing artifacts, history, persistent
warnings, dirty state, allocation changes or a partial charge update. A successful
response uses the existing edit report, optional H report and one generic molecular
command. Parent-charge changes and placement assumptions are inference provenance;
charge-changing steps also return a durable operation warning. No pKa, physiological
protonation, optimization or preparation is predicted. A later explicit edit may
reconcile the new ordinary H. No persistent H lock/schema or new endpoint is
introduced.

## Appearance inheritance for direct additions (issue #92, C3)

Successful direct atom/fragment/H additions inherit applicable live representation
and color overrides from their heavy attachment source. Terminal-H replacement
uses its heavy parent; generated H use their own actual parent through creation
ancestry. First/disconnected atoms use entry defaults. Explicit element tokens
remain element tokens, not sampled RGB colors. No new HTTP field is required.

The ordinary edit response includes the resulting viewer settings as part of the
same project revision/history command. Deleted-reference pruning and inheritance
are coalesced; one Undo/Redo restores both molecule and appearance. Existing
polymer eligibility still applies; incomplete/unsupported prior assignments warn
instead of blocking the direct edit or inventing polymer membership. Visibility,
H preferences, isolation, surfaces and named selections do not expand. Named
scenes retain their snapshot memberships. Existing viewer fields and generic
history actions preserve archive/reader compatibility; no migration is added.

## Selection minimization proposals (issue #82, C3)

These additive interfaces use the default allowlisted `molweave.minimization`
plugin (`neistra_core.minimization.plugin:plugin`) and
[locked native model](../tools/README.md). The dedicated native UI is described in
[Selection minimization](MINIMIZATION.md). The existing cleanup endpoints remain unchanged.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/v1/minimization-capabilities` | Operator/model availability, prerequisites, scientific limits and admission bounds. |
| POST | `/api/v1/projects/{project_id}/minimizations` | Capture authoritative immutable sources and enqueue one existing job. |
| GET | `/api/v1/projects/{project_id}/minimizations/{job_id}/proposal` | Integrity-checked report/coordinate proposal and current Apply eligibility. |
| POST | `/api/v1/projects/{project_id}/minimizations/{job_id}/apply` | Validate every dependency and publish one reversible molecular batch. |

Submission contains `expected_revision`, `mode` (`isolated` by default), canonical
`selection`, explicit `context: [{entry_id, atom_ids}]`, a complete
`conformers: {entry_id: active_conformer_id}` confirmation map, and optional
`max_iterations` (default500/max2000). Context IDs must be sorted/positive/unique;
context is empty in isolated mode. The server closes covalent membership and whole
chosen protein chains, captures current artifact IDs/SHA256/active conformers and
checks bounds. Visibility is irrelevant; fixed context may be locked, movable
entries must be unlocked. It never accepts client-supplied artifact/hash authority.
Cheap membership capture executes at submission; expensive scientific preflight,
parameterization, optimization and final scientific checks remain in the worker.
Generic `/jobs` submission of `coordinates.minimize` refuses; use this endpoint.

Explicit `mode: "automatic"` omits manual `context` and `conformers`; conflicting
nonempty values return422. The backend captures current active conformers, complete
mandatory components/chains and complete additional components within12Å of mandatory
components in included entries. Discovery is nonrecursive and includes
display-hidden and unsupported nearby material.
Scientific preflight refuses incompatible inputs instead of dropping them. Automatic
captures use calculation-parameter schema2 with `context_policy: "automatic"` and
resolved `mode: "isolated" | "environment"`. Explicit legacy requests retain schema1
and exact serialization. Project/viewer/archive/normalized schemas do not change.
Automatic Apply eligibility also rechecks final-position/current-project discovery;
newly relevant omitted context requires rerun. Capture/eligibility/publication execute
off the HTTP event loop; native computation remains in the worker.

Native preparation reuse is transparent to requests. Reports retain `parameter_cache`
and component preparation provenance in `toolchain`, plus organic charge-input SHA256.
There is no client-selected cache path/model or bypass of scientific preflight.
AM1-BCC input geometry participates in cache identity; active optimizer coordinates
always come from the current immutable capture. Each job retains independent native
files, so portable artifacts do not depend on the runtime cache.

Proposal responses include schema1, `job_id`, `proposal_sha256`, typed `report`,
selected-coordinate `entries`, `applicable` and `unavailable_reason`. A completed
job may contain a blocked/failed/non-converged/unchanged scientific report; validated converged outcomes are eligible by default. Schema2 interactive captures
also permit independently validated ordinary iteration-limit results with explicit
acknowledgement; older reports never acquire that eligibility. Preview inspection
is not mutation.
A queued/running/failed lifecycle job without a completed report returns409.
Source/context replacement/deletion or a movable lock disables eligibility; an
unrelated revision/rename/display edit alone does not. Recheck at Apply regardless.

Apply contains current `expected_revision` and the inspected `proposal_sha256`.
SQLite takes its writer lock before dependency/retry reads. Validate project/job
ownership, immutable proposal and input digests, selection/conformer identities,
every included source/context current artifact, finite coordinates and qualified
convergence/objective checks before publishing any after-artifact/history. All
unselected rows and inactive conformers remain exact. Changes append
`neistra_minimization` annotation schema1 with job/model/digest, own selected IDs/
conformer and compact immutable dependency identities; complete membership/report/
model provenance remains in the durable job artifacts. Existing source facts,
metadata, topology, stable IDs, original uploads and allocation floors are preserved.

One command uses existing `entry.molecule` actions and topology patches for all
changed entries, with exact artifact/summary Undo/Redo. Batch publication preserves
topology; multi-entry deletion is explicitly unsupported rather than assuming
independent reconciliation. Existing single-entry callers retain their behavior.
No-op displacement at most1e-9Å creates no command. The job's additive
`provenance.minimization_application` marker is committed in the same transaction;
retry after Apply or Undo returns409 and cannot create a second command. Original
Undo/Redo remains the way to revisit an applied result.

Native archives retain generic jobs, immutable inputs/report/proposal/model files,
application markers and normalized annotations without a schema/migration change.
Imported jobs carry existing `archive_source_job_id`; their reports remain
inspectable, but proposals are historical and cannot Apply against remapped IDs.
Archives still omit portable Undo history. Actual tagged0.19.0-reader retention
and final-version producer qualification pass in the final0.21 candidate and exact
released-master gates, including actual tagged0.20 reader retention.

### Live minimization snapshots (issue89 C4)

`GET /api/v1/projects/{project_id}/minimizations/{job_id}/live` returns schema1, job
status, capture SHA256, captured selection/source identities and optional latest
frame (sequence, accepted iteration, selected entry/conformer/atom coordinates).
Cache-Control:no-store; at most5Hz/1MiB production, latest-only, no history.
Inactive/historical/cancelled/interrupted/changed-project reads return no frame and
an unavailable reason where applicable. No read mutates project or job state.

### Interactive result acceptance (issue89 C5)

Submission accepts `acceptance_policy: strict | interactive` (default strict).
The UI explicitly chooses interactive, or strict through its convergence option.
Interactive captures/reports use calculation schema2, preserving exact schema1 and
already persisted schema2 decoding/serialization. Qualified ordinary iteration-limit
reports record termination_kind, nonconverged_eligible and new_severe_overlaps;
finite objective decrease, full finite forces and existing geometry/mapping guards
are required. The residual gradient remains visible and need not meet convergence.
`POST .../minimizations/{job_id}/apply` additionally accepts
`acknowledge_nonconvergence: true`, bound to the required current proposal digest.
Missing acknowledgement returns409 for an eligible unconverged proposal; abnormal,
cancelled, resource, stale and historical results remain ineligible. Application
provenance records policy, outcome and acknowledgement; history/schema unchanged.
Live frames also disclose server publication wall time for local latency evidence;
this timestamp is advisory, not coordinate or acceptance authority.

For missing legacy identity, schema2 captured inputs may include server-generated
`identity_recovery` (`original_artifact_id`, `original_sha256`, sorted atom facts).
Clients cannot supply this field on minimization submission. The worker overlays
verified missing facts only in its calculation copy; canonical metadata is unchanged.
Apply treats the preserved original pointer/hash as additional dependencies. Absent
recovery is omitted from historical capture serialization. Full attestations remain
in job parameters/reports, while compact molecular application annotations omit them.


## Measurements and close contacts

Measurement creation takes `expected_revision`, a nonblank name (up to120characters),
`kind` (`distance`, `angle`, `dihedral`) and ordered `atom_references`. Each reference
contains an entry `structure_id` and canonical positive `atom_id`. References may
cross included entries, including locked ones. The exact order of 2, 3 or 4
targets is retained. Target 2 is the angle vertex. Creation, rename/visibility and deletion use existing
reversible project commands and revision conflict handling. Drafts and acquisition
leases are transient application state. No durable measurement schema changed.

`POST /api/v1/projects/{project_id}/contacts` accepts `entry_id`, optional
`expected_artifact_id`, `cutoff` (default2, greater than0 and at most10Å), and
`minimum_distance` (default0.5Å, at least0 and less than cutoff). Success retains
the existing JSON list of `{atom_1, atom_2, distance}` records, sorted by distance and then canonical
atom IDs. All recorded bonded pairs are excluded. The minimum remains inclusive and0
is supported; results are geometric within-entry Cartesian proximity. Active conformer
and canonical atom coordinates must agree exactly; conflicting or nonfinite bases
refuse the whole read with422 rather than return a value inconsistent with the viewer.

A source-bound read captures immutable input and verifies it again after computation.
One ephemeral child is admitted at a time, with no queue: busy429, changed source409,
capacity413, unsupported/invalid geometry422, deadline504, unavailable/startup503,
and unexpected execution500. Existing missing project/entry404 responses remain.
Disconnect/cancellation retires computation and staging. This read creates no
persistent job, artifact, project command or edit history.

Admission ceilings are100,000atoms,64MiB normalized source,2,000,000raw returned
neighbors,250,000results and64MiB response. Excluded neighbors still consume raw
candidate work. Computation has a15second deadline and polled1GiB child-RSS threshold;
these are operational controls rather than all-host timing or instantaneous memory
bounds. A refusal discards the entire result. Cleanup retains admission until owned
reads/child termination and staging removal settle; cleanup failure closes admission.
See D-167/D-168 and [measurement workflow](MEASUREMENTS.md).


## Live ligand properties

These routes implement the #159 development workflow; final release qualification
is pending. See [Live ligand properties](LIGAND_PROPERTIES.md) for the user workflow,
scientific definitions and operational limits. They use the existing `/api/v1`
prefix and do not expose descriptor execution as an ordinary user-submitted job.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/ligand-properties/registry` | Fourteen ordered definitions, units, methods, plotting domains and implementation/policy/library identities. |
| `GET` | `/api/v1/workspace/ligand-property-preferences` | Installation-wide enabled/default categories and revision. |
| `PUT` | `/api/v1/workspace/ligand-property-preferences` | Save categories using `expected_revision`. |
| `POST` | `/api/v1/projects/{project_id}/ligand-properties/read` | Verify/project current cached outcomes; does not allocate a consumer or submit chemistry work. |
| `POST` | `/api/v1/projects/{project_id}/ligand-properties/consumers` | Allocate an empty server-issued consumer lease. |
| `PUT` | `/api/v1/projects/{project_id}/ligand-properties/consumers/{consumer_id}` | Submit or renew exact input/coverage demand, with sequence and optional active-entry priority. |
| `DELETE` | `/api/v1/projects/{project_id}/ligand-properties/consumers/{consumer_id}?sequence=N` | Release that consumer with an advancing sequence. |

Preference updates contain `expected_revision` and unique `enabled_categories`
from `composition`, `polarity`, `lipophilicity`, `flexibility`. Empty is valid;
all four are the defaults. A stale revision returns 409
`property_preference_revision_conflict`. Preferences do not belong to a project
and are not exported as project settings.

Read payloads contain `entries` and `descriptor_ids`. Each entry supplies its
`entry_id`, exact current `source_artifact_id`, persisted UUID `instance_id`, and
positive/sorted/unique canonical `atom_ids`. Use identities from current project
and designation responses, never a viewer ID or candidate-card key. Entries must
be distinct. Unknown/duplicate descriptor IDs or malformed membership fail validation.
Coverage follows registry order and is the union of explicitly requested descriptors
and saved category requirements; it can exceed the explicit request.

Each returned row contains `source`, `binding_key`, `status`, optional `report`,
`reason`, optional `source_failure`, and progress 0–100. Status is `pending`, `ready`,
`unavailable`, `cancelled` or `failed`. A report has exact ordered `coverage` and
one `ready` finite value, `unavailable` reason, or `error` reason per descriptor.
A row with complete coverage can be `ready` while some descriptors are unavailable;
that is partial scientific success. A `pending` row may include already qualified
coverage while missing descriptors are scheduled. Empty effective coverage yields
`unavailable` / `no_properties_requested`.

Reads validate actual current/original bytes and sealed source-to-report proofs.
They may retire corrupt derived bindings without changing project history or dirty
state. Optional `source_failure` carries an exact
`{project_id, entry_id, current_artifact_id, original_artifact_id}` identity,
`source_verification: current | original`, and `reason: artifact_unavailable`.
It represents a physical source failure, not a generic worker/chemistry/capacity/
transport failure. Clients must match its full identity and role; absence or invalid
provenance cannot be replaced by parsing free text or treating every 409 as a physical
failure. Candidate recovery alone does not restore numerical authority: use a fresh
matching property read.

Allocation returns `consumer_id`, sequence 0 and `expires_at`. Consumer updates add
sequence 1–9,007,199,254,740,991 and optional `active_entry_id`, which must be among
the requested entries. The same sequence can only renew identical demand; a higher
otherwise-identical sequence explicitly retries. Priority-only changes preserve
execution generation/failures. Releasing active demand must advance the sequence;
a late older update cannot resurrect it. Leases last 60 seconds, with limits of 64 live
consumers, 256 retained consumer records and 4,096 aggregate demanded entries. Unknown
or expired ownership returns 409 `property_consumer_expired`; conflicting/replaced
sequence input returns 409 `property_consumer_conflict`. Consumer-capacity and cache
exceptions use 503
`property_capacity_unavailable` / `property_cache_unavailable`; callers must surface
them without treating them as molecular corruption.

Aggregate admission is 200 entries, 16,384 atom IDs per source and 65,536 total; at most 14
known descriptor IDs. Current and required original source verification share a 64 MiB
operation budget, also capped at 64 MiB per artifact. Reading fewer entries can resolve
that per-row `unavailable` aggregate byte refusal, which can accompany HTTP 200.
This transport bound does not enlarge the calculation kernel's 1,024-atom/4,096-bond supported domain. Worker batching/cache/resource bounds
and unsupported-model behavior are documented separately in the property guide.

## Ligand superposition (#269)

Use `POST /api/v1/projects/{project_id}/alignments` with
`expected_revision`, `reference_id`, distinct nonempty `mobile_ids`,
`copies` (default false), optional history `selection` and the following
`options`. Omitting options retains the protein alignment operation.

```json
{
  "kind": "ligand",
  "method": "automatic",
  "flexible": false,
  "samples": 8,
  "pairs": {}
}
```

Choose `automatic`, `identical`, `scaffold`, `shape`, `combined`,
`pharmacophore` or `manual`. For manual correspondence key `pairs` by
mobile entry ID. Each list contains up to 128 ordered pairs of reference
and mobile heavy atom IDs. For a reference inside a protein or complex
include both `candidate_key` and `input_hash` from the current entry's
ligand-candidates response in options. The server resolves membership from
immutable sources. A standalone reference needs neither field. Use only
included static entries. Choose up to 64 standalone mobiles, 1–16 samples
per mobile and at most 128 requested samples across a flexible batch.
Worker deadlines and memory limits can require smaller batches.

Preview with `include_preview` true and no digest. Read `reports` and
`errors` by mobile ID. Successful `patches` are provisional. Review the
[method-specific evidence](LIGAND_ALIGNMENT.md), correct any failure or
remove that mobile and preview again. For Apply repeat the reviewed request
with the returned `digest` in `preview_digest` and a fresh `attempt_id`
UUID. The server recomputes the entire batch before one revision-checked
transaction. It accepts no client coordinates. After a lost Apply response
check the edit attempt before retrying. One Undo restores the batch.

Optionally send a new top-level `progress_id` UUID per request. Poll
`GET /api/v1/projects/{project_id}/alignments/progress/{progress_id}`.
The latest worker update contains one-based `mobile`, `total`, `sample` and
`samples` (zero before sampling or for rigid fits). Null means no current
update. The progress endpoint cannot confirm publication. Disconnect a
pending preview to stop work. Apply retains its normal tracked lifecycle.
