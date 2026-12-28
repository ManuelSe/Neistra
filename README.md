# Neistra

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/neistra-brand-dark.svg">
  <img src="docs/assets/neistra-brand-light.svg" alt="" width="450">
</picture>

Shape molecular structure.

## Start Neistra

Install Python 3.12 with venv, Node.js 22 with Corepack and Git. Download and
verify the [stable application ZIP](https://github.com/ManuelSe/Neistra/releases/latest)
from v0.51.0 onward. Extract it and run `sh install.sh` or `.\install.ps1`.
If you already have projects, [select their store first](docs/STANDALONE.md).
In a new terminal, run `neistra`. The first start needs internet access.
Use Ctrl+C to stop. Run `neistra update` to upgrade.

[Configuration, HTTPS and recovery](docs/STANDALONE.md) ·
[Developer setup](docs/DEVELOPMENT.md)

Keep the default loopback address for local use. **There is no authentication.**
Anyone who can reach a network instance can read or modify its data.

Neistra, formerly MolWeave, is a local, single-user molecular project workspace for importing,
viewing, selecting, measuring, editing, converting, and organizing protein and
small-molecule structures. It includes durable projects, undo/redo, portable
archives and built-in background jobs.

To use an [installed scientific tool](https://github.com/ManuelSe/Neistra/blob/master/docs/INSTALLED_TOOLS.md),
open **Jobs → Tools**. The operator first configures a trusted offline
catalog and an isolated environment. Use **Manage plugins** to review
and activate packages. Choose a compatible tool, assign inputs in order,
review settings and warnings, then submit locally. Inspect files and
source links before importing results. External engines are optional and
require separate installation. Built-in jobs work without this setup.

To [inspect a simulation](docs/FORMAT_MATRIX.md#pairing-and-locating-recordings),
open **Import structures → Import trajectory**. Pair a PDB or PRMTOP
topology with one or more XTC or DCD recordings. Uploads copy the files.
To link a large recording, use **Configure storage** to authorize a folder
on the local installation, then **Browse**. Check the atom order and
[connectivity](docs/FORMAT_MATRIX.md#reviewing-trajectory-connectivity).
Use the player to find
a frame and extract an editable copy. See the [upgrade and backup
requirements](docs/DEVELOPMENT.md#upgrading-to-trajectory-storage-0021)
and [measured playback limits](docs/PERFORMANCE.md#installed-trajectory-qualification-255).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/neistra-workspace-dark.png">
  <img src="docs/assets/neistra-workspace-light.png" alt="Neistra molecular workspace with a streptavidin structure, component browser and inspector" width="960">
</picture>

Real workspace screenshots: [light](docs/assets/neistra-workspace-light.png) ·
[dark](docs/assets/neistra-workspace-dark.png). These show the existing local
workspace, not proposed account, docking or marketplace features.

Use **Detach viewer** in the viewer quick actions for a local, read-only molecular
presentation window. The main workspace remains the operator; its rendered
scene, annotations and previews appear in the detached view. Move/maximize the
window normally and use **F** for fullscreen. Output follows source resolution and
requires the main workspace to remain rendering. See
[presentation guidance](docs/PRESENTATION.md) for lifecycle and qualification limits.

Click the viewer's warning count to inspect warnings for visible structures,
grouped by entry with their messages and severity. The compact panel updates with
the project and closes with Escape, Close or an outside action. Reading it does
not resolve warnings or validate the structure; renderer errors and operation
diagnostics keep their existing separate displays.

Open **Edit molecule** beside Transform for direct atom/charge/deletion and
same-entry bond changes, including incomplete chemistry and covalently attached
ligands. All118 elements and unknown charge/order remain available in Advanced.
Ordinary atom, fragment and bond edits automatically maintain supported local H;
unknown/protected sites retain the direct draft with diagnostics. There is no
hydrogen-policy preference. Bond create/break icons, bounded order −/+, an aromatic
toggle and current-order indication keep the primary controls compact. Optional
bond preview remains in **Advanced bond details**. Heavy deletion also removes
canonically attached terminal H, including hidden H; explicitly deleted H is not
immediately refilled.
Automatic aromatic carbon edits use disclosed provisional planar coordination for
H counts; aromaticity remains unvalidated. The editor's H icon now shares selection
styling's attached-existing-H toggle/reset and leaves unrelated H unchanged.
**New molecule** starts at one atom. Add atoms or eleven fixed fragments through a
nonpickable placement preview, direction/rotation, Apply/Cancel and compact
inspection controls. Deleting the last atom leaves an editable empty entry.
The compact editor keeps target chemistry, warning counts and Apply/recovery state
visible. **Geometry** opens captured move/rotate or Quick/Advanced minimization
setup without calculating; eligible ligand bonds offer a qualified relative
rotation preview. Five added fragments are cyclopropyl, cyclobutyl, cyclopentyl,
cyclohexyl and methoxy. After residue Undo, **Select whole residue** explicitly
restores the current mutation target. Authored backbone cuts remain cut with a
specific warning. Lost Apply responses have status/review/continuation recovery,
including empty projects; closing the editor does not cancel submitted work.
See the [structure editor contract](docs/plans/issue-147-structure-editor-reliability.md)
for scope, qualification and deferred geometry/stereo authoring.

Selection supports Ctrl/Cmd whole-entity toggling across the viewer and existing
selection panels. In Atom mode, double-click expands to a protein residue or an
assigned individual molecule. Expand a protein-chain row in Components to browse
its observed residues. Residue actions in Components, Sequence and eligible viewer
picks share one fixed anchor; Shift adds inclusive ranges within the same source
chain. Disclosures browse independently of selection. See
[selection gestures](docs/SELECTION_GESTURES.md) for modifiers, scope and fallback
behavior. Mouse hover previews the current picking
mode without changing selection. Residue mode uses complete existing protein
residues or assigned individual molecule components; hidden atoms stay hidden.

**+H** immediately adds one explicit H using bounded C/N/O/S rules, including
NH3→NH4+ and H2O→H3O+. Unsupported requests leave the molecule unchanged. Charge
and H publish together with warnings and exact Undo/Redo. Geometry is unoptimized;
this does not predict pKa or physiological protonation. H visibility stays separate.
New atoms and H inherit explicit attachment representation/color memberships;
element-color tokens retain their meaning. Standard-residue mutation and protein
preparation keep their own prerequisites. See [Molecular model](docs/MOLECULAR_MODEL.md)
for draft, automatic maintenance, preparation, analysis and export boundaries.

Draft display is separate from chemical export. Native archives preserve literal
drafts/unknowns and explicit inferred-bond removals; chemical files explain losses
or refuse unrepresentable graphs. Warnings do not certify preparation, protonation
or optimized geometry. See [Molecular editing](docs/MOLECULAR_EDITING.md) and the
[automatic editing contract](docs/plans/issue-92-automatic-hydrogen-editing.md);
[additive hydrogen qualification](docs/plans/issue-77-geometry-aware-hydrogens.md);
[direct-building baseline](docs/plans/issue-74-direct-molecular-modeling.md).
Combining separate entries, peptide growth, wider catalogues and ring fusion remain
separate work. No new migration is needed; the actual preceding reader retains
data/history/archives, while new H building needs the current client/server.
Earlier schema downgrade guards remain binding. Back up the complete managed data
directory before changing versions.

The development branch adds automatic **Properties** below the inspector's exact
**Ligand of interest** choice. Use **Property options** to save installation-wide
category choices, and **Methods and limits** for units and unavailable reasons.
Relevant edits automatically retire incompatible values; changed molecular previews
show Preview unavailable. This adds the guarded property migration `0017` while
retaining project/archive schema 3 and viewer schema 2. See
[live ligand properties](docs/LIGAND_PROPERTIES.md) for scientific scope,
cancellation, persistence and pending release qualification.

The [protein sequence viewer](docs/SEQUENCE_VIEWER.md) below the 3D canvas stacks
the observed chains of displayed proteins. Browse and select residues with the
same modifiers as Components and the viewer. Collapse or hide sequences
independently of Properties / History / Jobs; the viewer toolbar restores them.
Rows retain whole-chain context while any part is displayed, without inventing
missing residues or including nonprotein polymers. Resize the dock or scroll chains
together. After fitting proteins, switch to Alignment to inspect the
confirmed residue pairs and add mapped counterparts to a selection.

### Arrange floating tools

Drag the grip in a floating tool to uncover the workspace. Click or tap
the grip for directional controls. Choose **Resize** to change size with
those controls. With focus on the grip, use arrow keys to move, **Shift**
with arrows to resize and **Home** to restore the default placement.
**Escape** cancels a drag or dismisses the placement controls. Use
**Reset position** to clear a saved placement.

Where a collapse button is available, fold the tool while keeping its
current draft. Expand it to resume. Each tool remembers its placement
in this browser profile when local storage is available. Smaller viewports
temporarily constrain the panel. Placement stays outside project files,
undo history and molecular coordinates. Docked navigation and blocking
dialogs retain their existing layouts.

### Workspace and viewer controls

Select a row by name for project management. Use the selection icon on an
included row to select its atoms. **All** and **Selected** structure exports
can include excluded rows. Descriptor filters also cover the project.
**Visible** export and molecular actions require inclusion. An excluded
entry keeps its saved settings. Include it again to resume inspection.

Imports open in **Lines**. Use **View** to focus the camera or open
**Display** to change representations. Under **Selection**, choose **Residue**
to preview atoms and internal bonds on Lines or Cartoon. Distance expansion
starts at 5 Å and adds complete residues. Both settings are adjustable.

Use **Collapse viewer tools** at the top edge to free canvas space. Press
the same button to restore the groups. **Alt+Shift+V** also toggles them
outside text fields, selectors and modal dialogs. The browser remembers
the preference. Warnings and active operations remain accessible.

**Modeling** groups **Transform**, **Edit**, **Minimize**, measurements,
interactions and surfaces.
Click **Minimize** to open setup without calculating. Select atoms and press
**Ctrl+M** for immediate quick local relaxation without opening the panel. Selected atoms and attached terminal H move inside fixed visible
surroundings. Usable coordinates apply as one reversible edit. Opening Minimize
during a run reveals that calculation; explicit panel Cancel clears preview and
disarms late publication. Quick work uses bundled RDKit/SciPy, with
explicit warnings for temporary chemistry or approximate repair. Settings expose
exact masks and manual context, plus **Advanced AMBER** with its existing preparation
requirements and explicit Apply workflow. See [Selection minimization](docs/MINIMIZATION.md)
for scientific limits and compatibility; the separate
[locked native toolchain](tools/README.md) is needed only for the prepared AMBER profile.

Current normalized connectivity governs rendering and quick calculations, including
deleted bonds. New protein imports can record supported missing connectivity;
existing sparse projects remain unchanged. Unconfirmed coordinate publication has
explicit recovery across reload, with read-only inspection available throughout.

Interactive transforms offer the **Transform selection** icon under **Modeling**.
Left mouse drag rotates; right or Ctrl-drag translates in the current view plane.
Hold **Space** on the movement canvas to adjust the camera, then release to resume.
Touch and keyboard users have **Adjust view / Resume transform**, with sensitivity,
Rotate/Translate/Depth and steps under the **More** icon. The warning/Help icon
opens gesture guidance and scientific limits. The inspector remains an entry point.
The captured selection includes display-hidden atoms of included entries. Apply creates one reversible
command and Cancel restores exact coordinates. Partial selections can distort
crossing bonds or create clashes. See [Interactive transforms](docs/TRANSFORMS.md).
No new migration is needed. Patch0.13.1 keeps the API, molecular state, history,
jobs and archives compatible; final producer data is qualified against the actual
tagged v0.13.0 reader before delivery. See
[compatibility guidance](docs/DEVELOPMENT.md#interaction-correction-compatibility-0131).

Open **Interactions** under **Modeling** to toggle hydrogen bonds, hydrophobic
contacts, π–π, cation–π, salt bridges and clashes, with independent Inter/Intra
scopes. Hydrogen-bond markers use explicit H and angular criteria. Results are
geometric screening with visible uncertainty; they pause during previews and
follow committed edits. Choices are transient. See [Interactions](docs/INTERACTIONS.md)
for preparation guidance, fixed thresholds and limitations. The0.13.1 correction
keeps native buffers, colors and current group counts synchronized as types or
coordinates change; coincident clashes use a centered cross. All six types remain
additive, with independent scientific and actual native-pixel qualification.

Structure organization includes reversible batch grouping: select structures and
use **Move to group…**, **Remove from group**, or **Add to new group** in a row's
Actions menu. Desktop grip handles move the same captured batch; keyboard and
touch use explicit controls. Partial selections still move complete entries,
empty groups remain reusable, and molecular/viewer state stays unchanged.
See [Structure groups](docs/GROUPS.md).

Use **Create surface** from Style, Display or **Manage surfaces**. Choose
**Selected atoms**, **Around selection** or **Whole entry**. Pockets capture seeds
and an explicit protein owner; they crop a complete protein molecular surface
without discovering cavities or inferring binding. Hidden seed entries remain
valid, and several independent pockets can belong to one receptor.

Reversible **Hide / Show** remains in the existing Atom detail row. Hide selected
atoms while retaining polymer and surface geometry; Show restores prior styles.
Saved styling survives undo/redo, scenes, reload and project archives.

Captured fragments and protein pockets support up to 100,000 effective atoms;
combined whole-entry surfaces admit fewer than 250,000 atoms. Fixed grid, memory
and time bounds apply: 512 MiB mesh allocation, 1 GiB retained output, 2 GiB
accounted working buffers and a 120-second calculation deadline. Entry sources
at/above 250,000 atoms retain the explained fallback. These admission ceilings
are not an arbitrary-device throughput guarantee.

Select atoms or an entry and open **Style selection**. The compact palette stays
open while you pick another selection or move the camera. Apply an illustrated
representation or color swatch immediately, choose **All atoms** or **Carbon only**,
or use **Surface → Create / Manage**. Representation, surface, color and hydrogen
changes remain independently reversible. Scientific help stays on demand.

The prominent **H** icon below Atom detail switches All/Polar hydrogen
preferences for existing selected H and H directly bonded to selected heavy
atoms. A separate reset restores entry settings. It preserves molecular selection
and creates no atoms; master hydrogen visibility remains an independent gate.

Fragment surfaces enclose the selected atoms alone. Cut boundaries can create artificial
faces; they are not context-aware patches. The fixed profile uses a 1.4 Å probe,
0.5 Å grid and independently editable appearance. Visibility and hydrogen
preferences filter the fragment. Existing entry surfaces can remain enabled.
See the [styling workflow](docs/SELECTION_STYLING.md) and
[scientific limitations](docs/SCIENTIFIC_LIMITATIONS.md).

Use **Manage surfaces** to activate, rename, hide, remove and restyle entry,
fragment and pocket objects. Activate a manager row to edit its object; activate
the row again or click empty viewer space to deselect it. Surfaces remain visible
and outline-free. Viewer picks reach molecular geometry through surfaces using
the current granularity/modifiers; shell-only pixels act as empty space. Choose
**Select source atoms** when you want the object's molecular source.
See the [surface workflow](docs/SURFACES.md).

Back up the complete managed database and artifacts before upgrading. Migration
**0016** adds exact entry-owned ligand designation and advances project/archive
schemas to **3**; viewer schema remains **2**. Older clients and servers cannot
read or write the new project store or schema-3 archives. Upgrade them together;
validated schema-1/2 archives still import. Downgrade to 0015 is permitted only
when every live, checkpoint and retained history designation is the untouched
unresolved default. Explicit choice, automatic recognition, Clear and retained
ligand commands can prevent downgrade. Restore the complete pre-upgrade backup
when reverting instead of stripping user intent. Earlier surface downgrade guards
remain in force. See the [0016 upgrade guide](docs/DEVELOPMENT.md#upgrading-exact-ligand-designation-0016).
Atomic hiding does not change entry-based Visible export.
Current UI exports use `.neistra.zip`; legacy `.molweave.zip` archives, Python
imports, `MOLWEAVE_*` settings and existing stores remain supported. See [release notes](docs/RELEASE_NOTES.md) and
[migration guidance](docs/DEVELOPMENT.md#pocket-definition-migration-090).
The [pocket feature plan](docs/plans/issue-36-pocket-surfaces.md) records scope,
scientific boundaries and qualification evidence.

### Align included proteins

Include two or more static protein structures or complexes. The pin in the
Entry List marks the fixed reference. By default this is the first eligible
entry in the current group and sort order, even when filters hide its row.
Focus or hover another entry to pin it for this project visit.

Choose **Align** in the modeling toolbar. Quick Align ignores row and atom
selections. Each mobile complex moves as a unit, including bound molecules
and water. Separate ligand entries stay in place. Use **Details** to inspect
coverage, matches and RMSD in Å. **Undo** reverses the complete operation.

If a match needs clarification, no structures move. Choose **Review** to
assign chains, change the reference or narrow the mobiles. Open **Alignment
options → Protein Alignment** for explicit pairs, a domain, a selection or
a binding site around a reference ligand. Inspect **Preview**, then **Apply**
in place or create aligned copies. **Cancel** discards the preview. See
[fit limitations](docs/SCIENTIFIC_LIMITATIONS.md#workspace-protein-alignment).

### Superimpose small molecules

Open **Alignment options → Ligand Superposition**. Choose a fixed reference
and check the standalone molecules to move. To compare with a bound pose,
choose its complex and then the specific ligand. The complex stays fixed.
The protein pin and the primary **Align** button keep their usual behavior.

Start with **Automatic** and **Rigid**, then choose **Preview**. Inspect
warnings and each mobile’s method in **Details**. If any mobile fails,
correct it or remove it and preview again. **Apply** moves the existing
entries unless you choose copies. **Undo** restores the whole batch.

Use **Flexible** only to explore changes to mobile conformations. Review
the internal changes before applying. A close fit does not establish a
binding mode. See [methods, scores and limits](docs/LIGAND_ALIGNMENT.md).

## Shared view

One camera is shared across molecules and projects and restored when Neistra
reopens. Representation settings remain entry-owned. Switching projects, importing
or showing molecules, changing styles and editing surfaces preserve the view.
A pristine installation fits its first drawable geometry once. Use **Fit all
visible**, **Focus**, projection controls or a named scene to change framing
explicitly. Ordinary camera navigation never enters molecular Undo/Redo.

Saving is automatic. If a save fails, the view recovery row offers **Retry** while
navigation remains available. If another window saved a different view, **Save
current view** explicitly replaces it. The automatic camera stays outside project
archives; named scenes remain portable. Browser-close recovery is best effort and
requires working browser storage and API access. See the
[upgrade and recovery guide](docs/DEVELOPMENT.md#upgrading-the-shared-camera-preference-0015).

## Prerequisites

- Python 3.12
- Node.js 22 with Corepack
- Git, a C/C++ runtime suitable for the locked scientific wheels, and a
  Chromium-compatible Linux, macOS, or Windows development environment

All Python work uses the project-local `.venv`.

## Setup

From the repository root:

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install uv
.venv/bin/uv sync --frozen
corepack prepare pnpm@10.15.1 --activate
corepack pnpm install --frozen-lockfile
.venv/bin/alembic upgrade head
```

## Start Locally

After completing setup, migrate and start the API, job worker, and web client
with one command:

```bash
corepack pnpm dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Interactive API
documentation is at [http://127.0.0.1:8000/api/docs](http://127.0.0.1:8000/api/docs).
The command prefixes service logs and stops all three processes together when
you press Ctrl+C.

For troubleshooting, the equivalent processes can still be run in separate
terminals after applying migrations manually:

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

Structure organization: see [Structure groups](docs/GROUPS.md) for batch move,
ungroup and group-creation controls.

The compact entry list and separate component pane share the current molecular
selection while keeping browsing context independent. See
[Project navigation](docs/PROJECT_NAVIGATION.md) for entry Details, warnings,
desktop resizing, mobile tabs, and selection/visibility scope.

Routine notifications above the viewer disappear after 10 seconds. Close dismisses
them earlier. Errors, warning-bearing import/edit summaries, and instructions to
check or reconcile a movement remain until dismissed or replaced by a new notice.
Each replacement gets a fresh lifetime. A notice stays while its Close control has
keyboard focus; browser timer throttling may also delay removal. Detailed molecular
warnings and job/status displays remain available through their existing panels.

## Architecture

```mermaid
flowchart LR
    UI[React workspace] -->|REST and job WebSocket| API[FastAPI]
    UI --> PREFS[Local theme and layout preferences]
    API --> PARSE[Cancellable Gemmi / RDKit child process]
    API --> EXPORT[Cancellable export / archive child process]
    API --> PS[Project service and command bus]
    API --> COORD[Transform and Kabsch service]
    API --> EDIT[RDKit ligand editor and validator]
    API --> PEDIT[PDBFixer / OpenMM protein editor]
    COORD --> PS
    EDIT --> PS
    PEDIT --> PS
    PS --> DB[(SQLite)]
    PS --> ART[Content-addressed artifact store]
    PS --> STATE[ProjectStateV1]
    UI -->|visible-entry projections| VIEWER[Lazy Mol* adapter]
    UI --> SELECT[Transient canonical selection store]
    SELECT <--> VIEWER
    SELECT --> WORKER[Spatial-query Web Worker]
    UI -->|coordinate spans / affected-entry replacement| VIEWER
    API --> CONTACTS[SciPy contact index]
    API -->|enqueue only| DB
    JOBS[Separate job worker] -->|atomic claim| DB
    JOBS --> CHILD[Spawned allowlisted plugin]
    CHILD -->|progress, logs, results| JOBS
    JOBS -->|validated publication| ART
```

TanStack Query owns API-backed state. Zustand persists only the active project
pointer, theme, and panel preferences; a separate non-persisted Zustand store
owns the current canonical selection. SQLite metadata, viewer settings, named
selections, measurements, scenes, and immutable normalized artifacts are
authoritative. Mol* renders generated projections and is never a project save
format or molecular state store.

See [architecture](docs/ARCHITECTURE.md), [development and troubleshooting](docs/DEVELOPMENT.md),
[HTTP API](docs/API.md), [measurements](docs/MEASUREMENTS.md),
[live ligand properties](docs/LIGAND_PROPERTIES.md),
[project/archive schema](docs/PROJECT_SCHEMA.md),
[normalized molecular schema](docs/NORMALIZED_SCHEMA.md), [format matrix](docs/FORMAT_MATRIX.md),
[plugin guide](docs/PLUGIN_GUIDE.md), [scientific limitations](docs/SCIENTIFIC_LIMITATIONS.md),
[fixture provenance](docs/FIXTURES.md), [accessibility](docs/ACCESSIBILITY.md),
[performance](docs/PERFORMANCE.md), [release evidence](docs/VERIFICATION.md), and
[architectural decisions](docs/DECISIONS.md) for the current contracts and their history.

## Release Checks

Run these from the repository root:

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

Install the pinned Chromium once before the browser check:

```bash
PLAYWRIGHT_BROWSERS_PATH=.playwright corepack pnpm exec playwright install chromium
```

The Playwright configuration migrates an isolated test database, then starts
the test API, separate worker, and Vite server. Ports 5173, 8010, and 8011 must
be free. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for focused commands,
environment variables, clean-state procedures, and troubleshooting.

Dependency attribution: [third-party notices](docs/THIRD_PARTY_NOTICES.md). The Mol* license is also shipped at `/licenses/molstar.txt`.
