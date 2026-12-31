# Neistra Release Notes

## 0.59.0 — Schedule jobs and recover pipelines

In Jobs, review a Slurm profile and its environment pack, then track
scheduler and child status in Runs. For local file pipelines, inspect
stage outputs and review which stages to retry after interruption.
Trajectory results now retain replica and source frame information.
Inspect mapped atoms, diagnostic series and matrices alongside the data.

Use compatible Host capabilities. See [scheduled runs](INSTALLED_TOOLS.md#scheduled-runs)
for operator setup and [pipeline runs](INSTALLED_TOOLS.md#pipeline-runs)
for graph limits. Slurm was simulated. Selected scientific checks used
recorded data. No live cluster, GPU or sampling qualification is implied.

Portable projects remain at schema 8. Before upgrading, finish active
jobs and back up the installation and runtime data together. To revert,
stop work and restore the matching earlier pair. Older monitors cannot
manage new job families.

## 0.58.1 — Install optional engine dependencies

Managed installations can now load Conda packages with dotted names
and distinct underscore aliases required by OpenFE. Existing catalogs,
projects and archives need no migration. Before adopting the new names,
see [downgrade precautions](INSTALLED_TOOLS.md#conda-package-names).
An operator still supplies the approved offline packages.

## 0.58.0 — Run installed scientific tools locally

In **Jobs → Tools**, search compatible CADDForge plugins, assign ordered
inputs and review settings and warnings before starting a local job.
Reopen runs, inspect verified files and tables, and import selected
records with undo. Supported tools can reuse earlier results. Save
local compute preferences and draft connected stages for later review.

Operators can activate, repair and roll back isolated installations.
See the [operator guide](INSTALLED_TOOLS.md) before updating. A trusted
offline catalog, micromamba and an operator key are required for management.
The application ships without external scientific engines.

Archives containing external results use schema 8. Older readers reject
them. Back up the data store and private runtime together before upgrading.
The database schema and existing formats for ordinary projects and
trajectory-only archives are unchanged.

[Qualification](plans/issue-296-qualification.md) covers selected Linux
x86-64 environments. Slurm dispatch, pipeline execution and interactive
classifier sessions remain unavailable. GPU engines, production free
energy sampling and the full published bundle remain unverified.

## 0.57.0 — Arrange workspace tools

Move floating inspection, editing, alignment and job setup tools using
their header grips. Click a grip for directional controls, resizing and
reset. Use the arrow keys to move, Shift with arrows to resize and Home
to reset. Collapse supported tools to keep the current draft within reach.
Each tool remembers its preferred placement in this browser profile.

This release covers the workspace portion of #290. Installed scientific
tools, compute profiles and pipeline editing remain separate work.
Placement does not change the database, project archive or dependencies.
No project migration is required. Keep a complete store backup for rollback.

## 0.56.0 — Inspect aligned protein sequences

Drag the sequence header grip to resize the dock. Scroll all displayed
chains together with entry and chain labels fixed. Use **Reveal selected
residue** to find a 3D pick without losing your place on every selection.

After fitting proteins, switch between **Alignment** and **Sequence**.
The expanded viewer shows fitted correspondence automatically. Hidden and
collapsed viewers stay closed. Open the alignment key for gap and substitution
marks. Inspect fit support on individual residues. **Add counterparts**
extends a selection through verified mappings, skipping ambiguous partners.

The read-only current alignment API uses existing local history. Reopen
requires an applied fit and matching included outputs. A no-change fit
has session evidence only. Archives omit undo history. Database, archive
and dependency versions are unchanged. Keep a complete store backup for
rollback. No missing loops are reconstructed. See the
[sequence guide](SEQUENCE_VIEWER.md) for selection and display details.

## 0.55.0 — Compare ligand poses in the workspace

Open **Alignment options → Ligand Superposition**. Compare standalone
small molecules with one fixed reference, including a specific ligand
inside a complex. Automatic chooses per mobile. Use Details to inspect
the mapping, method, scores and warnings. Try explicit atom pairs, a
common scaffold, shape, chemical features or pharmacophores.

Rigid keeps conformations intact. Flexible samples the active mobile
conformation only. Inspect the proposed internal change before Apply.
Correct or remove failed mobiles and preview again. Apply in place or
create aligned copies. One Undo restores the batch. Protein alignment
keeps its independent reference and primary action.

Results depend on the chemical state and the bounded search. Similarity
cannot establish binding mode or affinity. Flexible sampling requires
resolved stereo and supported force-field parameters. Macrocycles and
moving ligands within complexes are outside this workflow. See
[methods and limits](LIGAND_ALIGNMENT.md).

No database or archive migration is needed. Original uploads are retained.
Temporary previews and pair drafts are local to the current workspace visit.
Back up the complete store and artifacts together before updating.

## 0.53.0 — Configure trajectory storage and recover missing bonds

Use the **Settings** gear or **Configure storage** in Import trajectory.
Add dedicated folders from the local launcher and browse them without
restarting. Choose Copy or Link per source and check the total copy size.
Uploads always copy. Anyone using the installation can read eligible files
under authorized folders. Network launches keep settings read-only.
Existing administrator-managed folder configuration takes precedence.

PDB imports can now recover missing bonds. Review inferred and unresolved
counts, add a mapped ligand reference or choose explicit bonds only.
Geometry-based assignments are provisional. Verify particle order and
connectivity before interpreting molecular images. No bond orders are
assigned. Original files and existing recordings remain unchanged.
Reimport an older pair to use recovery. See the
[connectivity guide](FORMAT_MATRIX.md#reviewing-trajectory-connectivity).

The player explains unavailable operations and keeps independent controls
usable. A periodic average needs intact molecules even with imaging turned
off. Visibility shows only populated components with compact checkboxes.

Back up the database and data directory together. Keep linked sources
separately. Database head 0021 and archive schema 7 remain unchanged.
Use this release for recovered recordings. Version 0.52.0 cannot restore
or relink recordings with newly inferred edges. Roll back using a matching
backup. See [upgrade guidance](DEVELOPMENT.md#trajectory-settings-and-recovered-graphs-0530).

## 0.52.0 — Inspect simulation trajectories

Choose **Import structures → Import trajectory** or drop a topology
and coordinate files into the workspace. Pair PDB or PRMTOP with XTC or
DCD. Verify simulation atom order before accepting a match. Link files
in an authorized local folder or copy them into managed storage.

Use the player below the viewer to step, scrub, loop or reverse a run.
Open a second recording alongside a static reference. Hide solvent or
show the whole system, fit a pocket, adjust periodic images, and inspect
measurements on the displayed sample. **Extract frame** creates an editable
copy of the recorded coordinates, including atoms hidden from view.
See the [format and playback guide](FORMAT_MATRIX.md#fixed-topology-trajectory-adapter-245).

Upgrade with a backup of the database and file store together. Migration
0021 prevents older writers from modifying upgraded stores. A project
containing a recording uses archive schema 7. Managed files travel inside
the archive. Move linked originals separately and use **Locate file** after
import. Ordinary archives retain their existing compatibility rules.

Full styles are the default. For faster playback, choose **Fast · atom
points** in Playback settings. Pause or seek to restore full styles.
Large scenes can run below the requested
rate. Real-time playback can skip samples. Choose every-frame playback
to see each selected frame. See [workstation measurements](PERFORMANCE.md#installed-trajectory-qualification-255)
and [scientific limits](SCIENTIFIC_LIMITATIONS.md#simulation-trajectories).
The player operates on one recording at a time. Synchronized comparison,
movie export and trajectory analysis are outside this release.

## 0.51.0 — Standalone installation and updates

Install once from the verified application ZIP and run `neistra` from any
folder. The command prepares the locked environment and production UI,
migrates supported stores, opens one browser and supervises the worker.
Use `neistra doctor`, `neistra repair` and `neistra update` for maintenance.
Updates start with this release. Historical evidence archives cannot install
the application. Developer checkouts continue to use Git.

Use the [installation guide](STANDALONE.md) to select existing data before
installation. Loopback is the default. Supplied HTTPS supports one user on
a trusted network. **Anyone with access can change data.** Authentication,
shared hosting, automatic certificate management and services are deferred.
Browser preferences are per origin. Linux Chromium was exercised. Native
Windows and macOS coverage is unverified.

No schema or scientific method change. Retain backups together with originals,
configuration and the previous application version. See the
[qualification plan](plans/issue-233-standalone.md) and
[publication guide](STANDALONE_RELEASE.md).

## 0.50.0 — Pick by keyboard and inspect a slice of the structure

Click or Tab into the molecular viewport. **A**, **R**, **C** and **S**
choose atom, residue, chain and structure picking. Existing selections stay
in place. These letters take precedence over native camera movement.

Hold **Ctrl** and scroll up to narrow the slice or down to widen it.
**Ctrl + right drag** up moves the slice away from you. Drag down to bring
it closer. **Reset clipping** restores full depth without moving the camera.
**Fit all visible** also reframes the view.

The slice is temporary. Atoms outside it remain part of the model and
calculations. Finish interactive movement before using these controls.
See [selection gestures](SELECTION_GESTURES.md) for details.

No migration is required from 0.49.0. Storage stays at 0020 and native
archive formats are unchanged.

## 0.49.0 — Edit ligands with incomplete chemistry

Change a terminal hydrogen to carbon in a supported ligand and Neistra
adds the methyl hydrogens and adjusts local geometry in the same edit.
The active ligand stays selected when its membership remains clear.
In prepared 3TDA, replacing PN0 H181 updates the drawing and all 14
properties. The derivative has 52 atoms and formula C19H23N3O5S2.

Expand **Chemistry** in **Ligand information** to inspect assumptions,
locate atoms and correct a charge or bond order. Choose **Use automatic**
to release a decision. Undo and redo restore the decisions and the model.
See [editing](MOLECULAR_EDITING.md#check-and-correct-a-site) and
[ligand properties](LIGAND_PROPERTIES.md#interpreting-an-edited-ligand).

Standalone estimates can omit metal coordination and replace supported
external covalent links with virtual H. The bound structure retains those
links. Contacts use real atoms. Minimization still requires a supported
model and parameters. Recalculate older minimizations before applying.
Interpretation does not predict pH-dependent states. Ambiguous sites,
unsupported elements or conflicting evidence may leave local warnings,
partial results or unavailable operations. Structure exports can lose
information. Keep original files and use native archives for project history.

Back up the data directory before upgrading. Migration 0020 protects
projects against older writers. New chemistry state requires archive
schema 6. Older readers reject these archives. Projects that need no new
features continue to use the lowest lossless supported schema. Downgrade
requires verifiable compatible data. See [project storage](PROJECT_SCHEMA.md).

## 0.48.0 — Prepared ligand properties and contacts

Inspect supported prepared phosphate compounds in **Ligand information**.
The application checks uploaded bonds, atom mapping, explicit hydrogens,
charges and stereochemistry against an offline dictionary. Drawings and
properties identify inferred chemistry and label supported fragments
with the number of missing heavy atoms. No atoms are reconstructed.
Committed edits, activation, undo and redo update the current view.
An unavailable value has a short reason next to it.

Enable **H bonds** in **Interactions** to inspect supported contacts.
A qualifying hydrogen bond exempts both its hydrogen and donor from
clashes with that acceptor even with the markers hidden. The panel
distinguishes limited chemistry coverage from hidden markers and empty
results. Check the warnings before interpreting a missing contact.

Support requires a single PDB conformer, complete reciprocal bond
evidence and compatible observed sites. The method leaves original
files and normalized chemistry unchanged. It does not predict protonation
or binding strength. See [scientific limits](SCIENTIFIC_LIMITATIONS.md#prepared-phosphate-ligands)
and [interaction criteria](INTERACTIONS.md).

Storage remains at migration 0019. Archive formats and the active
assignment representation are unchanged from 0.47.0.

## 0.47.0 — Ligand assignments and pocket inspection

Assign several distinct molecules in one entry from **Components** or
**Ligand of interest**. Switch the active ligand in either place to change
the property target. Changing an assignment preserves the others.
A detached atom added in the editor stays outside the ligand until a
bond connects it unambiguously. Review splits and mergers or use Undo.

Choose **Around selection** to see the protein lining facing a complete
selected ligand or the active ligand. Select the receptor when prompted.
Use **Inspect lining** to isolate the site and **Exit inspection** to
return to the previous view. The lining can include exposed faces.
It does not measure volume or predict binding. Existing proximity
surfaces keep their original behavior.

Back up the database and artifacts together. Upgrade client, API and
worker together for migration 0019. Archives use schema 5 when earlier
schemas cannot represent assignments, pending additions or lining
surfaces. Older versions can refuse them. Downgrade refuses to discard
new state, including history. Keep the upgraded installation or restore
the complete backup.

This release covers #206, #204 and #209 under #202. Prepared chemistry,
updated drawings and properties, and cofactor contacts remain in the
next planned release. See [ligand controls](LIGAND_PROPERTIES.md),
[surfaces](SURFACES.md) and [migration details](DEVELOPMENT.md).

## 0.46.0 — Workspace inclusion and viewer tools

Click an entry name for project tasks such as organization and export.
Use the pointer icon beside an included entry to select its atoms. Filters,
**All** and **Selected** exports work across the project. **Visible** and
molecular tools use included entries. Hiding hydrogens changes their display
without removing them from the molecule.

Excluding an input can cancel a calculation or close its setup. Include the
entry again and start new work. If the project changes while a job request
is in transit, review the refreshed inputs and submit it again. API clients
can pass `expected_revision` to obtain the same check. Saved pockets and measurements can recover
when their inputs return. Excluding or reincluding entries leaves their
ligand choices, original files and saved display settings intact.

Structure imports open in Lines. Distance expansion starts at 5 Å and
includes complete residues. Choose matching atoms to add only hits inside
the cutoff. In Residue mode, hover on Lines or Cartoon to see available
atoms and internal bonds. The preview uses current connectivity and cannot
supply missing atoms or bonds.

Viewer tools are grouped under View, Selection and Modeling. Collapse
or restore the groups from the viewer edge or press **Alt+Shift+V**.
This preference is stored locally.

Existing projects and archive formats remain supported. Stop the previous
API and worker before upgrading them together. Clients running project-wide
descriptor filters must supply the project filter scope. Before rolling back,
stop new clients and allow outstanding filter leases to expire.

For an uncertain edit on an excluded entry, review the current project
and history before continuing. The review identifies the exclusion and
does not load the molecule. Review again if the project changes.

Dense structures can take several seconds to pick on software-rendered
systems. In a 58,870-atom test, the median warm click reached a visible
frame after 1.25 seconds in Lines and 2.93 seconds in Cartoon. Hover
feedback took about 84 ms. Hardware and drivers can affect these times.

## 0.44.0 — Qualified ligand chemistry, properties, and profiles

Supported ligands in macromolecular structures can use a pinned offline
chemical component reference after exact instance matching. The interaction
analysis uses supplied H positions and keeps metal-bound roles separate.
Prepared 3TDA shows the PN0 hydrogen bonds to Ser304 and the Asp301 backbone
oxygen. Ambiguous sites, unresolved charge and unsupported attachments retain
their qualification limits.

Ligand information can show observed composition and independently labeled
CCD reference formula, charge and properties. Profile assessment uses one
qualified model, shows its reference basis when applicable, and explains
missing required values beside the chart. Entry filters retain their
current-model meaning. The original and normalized structures, designation,
archive formats, and migration head stay the same.

The deterministic dictionary compiler and pinned data support general offline
lookup across 46,435 released non-polymer components. The qualification
archive retains the exact upstream snapshot used to build the packaged catalog.

## 0.43.0 — Protein–ligand interaction inspection

Verified source evidence keeps metal coordination separate from covalent
molecular identity. Same-entry and cross-entry contacts report independent
Inter and Intra classifications. The viewer distinguishes detected contacts
from installed markers and reports partial input coverage.

All visible and Selection remain available. Binding site uses the exact
designated ligand for the inspected entry and starts at a radius of 5 Å.
Adjusting the radius filters the current records and shows complete
participant groups. Selection captures the current atoms when entered and
offers Update from selection to change the target.

Complete source-declared ligand topology can support hydrophobic and aromatic
geometry for the observed atoms. Hydrogen bonding and ionic interactions
retain their qualified hydrogen, charge and chemistry requirements. General
component typing remains tracked separately.

Project and archive formats and the database migration head remain the same.

## 0.42.0 — Ligand choice and reference drawings

The ligand chooser opens on likely ligands. Show all reveals the complete
inventory and allows supported water and monoatomic-ion choices. The current
designation stays visible across views.

Prepared 3TDA's prinomastat can be designated and shows an attributed
wwPDB Chemical Component Dictionary reference drawing. Exact coordination
evidence allows supported ligands to be selected while the complex retains
its metal links. Covalent and unresolved crossings remain protected.
Drawings do not supply observed formula, molecular weight, charge or
physicochemical property inputs.

Preserved originals enable the fix for existing imports. This release keeps
the current project and archive schema and database migration head. A preceding
reader can refuse a project archive that contains a newly supported designation.

## 0.41.1 — Protein PDB hydrogen connectivity

New PDB imports can recover missing parent bonds for hydrogen and deuterium
atoms already present in standard amino acids. With **Infer missing
connectivity** enabled, the saved graph supplies the same edges to the
viewer and downstream tools. Supported alternate sites and coordinate
models are considered. The import reports unresolved parents and suspicious
supplied hydrogen connections.

The supplied 3TDA structure recovers 3,683 missing connections. An independent
check verifies all 3,751 hydrogen parents, including 68 supplied edges.
Original uploads remain verbatim. Existing projects keep their saved graph,
and disabling inference imports the supplied connectivity. This patch does
not perform preparation or protonation, infer missing atoms or nonstandard
topology, or change archive, API or database schemas.

## 0.40.0 — Entry filters (unreleased)

Adds one synchronized comma-OR name search and reversible current-property AND
filters beside the entry list. Independent ranges, explicit preset Apply/Reset,
current-input counts, committed-preview basis and Stop/Retry preserve canonical
selection, groups, inspection and original molecular files. See the
[filter guide](LIGAND_PROPERTIES.md#entry-filters).

The release candidate uses32 entries/16384 atoms/250ms polling. Current evidence
composes40 historical nonfairness identities with four fresh current-worker
fairness cases, matched by exact file/title/runner. Seven selected passing prefixes
retain their failed whole-attempt history. This is not a new combined44-case run.
Historical24 workflow/theme/runner/boundary/zoom cases and current20 shared-backend
workflow passes remain separate. All seven specialist domain assessments pass on
the earlier application checkpoint. The qualification lifecycle corrections,
completed gates and final same-candidate reconfirmation remain required before
push readiness.

All five version sources are prepared as0.40.0. Dependencies, descriptor methods,
database head0017, project/archive schema3 and viewer schema2 are unchanged.
The actual v0.39.0 producer/reader compatibility gate remains required. Criteria
are transient view state. No publication, merged runtime or release asset is
claimed by this preparation.

The scheduler correction preserves source verification while allowing another
project's pending work after bounded covered-active verification opportunities.
It passes210 backend controls and20 shared-backend browser cases. Fresh native10
and private4 each pass all four current-worker cases. Independent semantic review
covers4004 current source reports and56056 finite values. Original/audited inputs
remain unchanged and were never SQL inputs; only authorized additional copies
were connected, then permanently closed. Historical worker-bound ordering and
timing retain their original identities; complete release gates remain required.

Portable timing misses remain explicit. Current ungated feedback107.9/74.7ms on
desktop/emulated mobile includes a desktop miss of the100ms target. Automatic
network READY3034.1/2855.0ms meets5000ms. Earlier98.4/71.4ms feedback and
3891.9/2960.9ms READY remain historical; no strict-host or universal latency follows.
The full1000-row DOM
remains mounted, with several slower operations. Resource evidence qualifies its
actual final/retained states, not peak or simultaneous totals. See the
[limits](SCIENTIFIC_LIMITATIONS.md#entry-filter-qualification).

Final general Inspector retirement/integrated parent acceptance remains #163.
Interaction diagram #153, relocation #164/#165 and the other parent exclusions
remain outside this delivery. Parent #11 stays open.

Native group feedback stays outside layout measurements, with a stable Ungrouped
destination and real scrolling/hit-tested native drops. Its45 passes with three
original exclusions and two actual theme/zoom samples remain separate from
the later menu/dialog recovery correction's27 passes and one original mobile
drag exclusion. All original batch, molecular, history, cancellation and request
assertions remain. The full release gate and final review are pending.

Qualification uses two isolated genuine-cold campaigns and fixed desktop/mobile
ordinary worker windows on one initially fresh store. The literal reports remain
separate, with an ordered reconciliation index; no uninterrupted cross-runner
worker claim follows. The per-trace caps and existing stop deadline stay unchanged.
Focused productive-worker teardown passes the unchanged dark workflow on both
runners, with normal housekeeping EOF/reaping and actual parent waits inside the
existing deadline. Full qualification remains required under the
[lifecycle contract](plans/issue-162-live-property-entry-filters.md#d-221--normal-housekeeping-shutdown-at-the-accepted-idle-boundary).
All failed gates and lifecycle attempts retain their complete evidence.

## 0.39.0 — Ligand information sidebar

Published as [v0.39.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.39.0)
from qualified merge `e3fd5858763dfa37520b8d812e6df30d9c031a3d` through
[PR #183](https://github.com/ManuelSe/Neistra/pull/183). Annotated tag object
`684ff95c228ce429b051afdcd67545b7acc23b95` identifies that exact runtime.

The sidebar combines deliberate entry and exact-instance inspection, cached 2D
depiction, current property groups, sourced profiles and an accessible radar/value
table. Edits, previews, Undo/Redo and source failures retire incompatible results.
Missing, clipped and unavailable scientific outputs retain explicit states.
Collapse, resizing, narrow access and connected reading/focus recovery preserve
existing tools. See the [user guide](LIGAND_PROPERTIES.md).

All five authoritative versions are 0.39.0. Dependencies, scientific methods,
database head `0017`, archive/project version 3 and viewer version 2 are unchanged.
Actual v0.38.0 source-bound producer/readers pass both directions and archive
suffixes. Original files and database history remain compatible; archives retain
canonical snapshot semantics and their documented omission of command history.

Both clean candidate `f83347b3` and the exact merged commit complete all 43
qualification commands with normal outer exit 0, followed by successful strict
summary and strong retention. Each passes 4,266 Python tests with zero skips,
2,090 frontend tests, 14 supervisor tests and 641 browser cases with the same
75 approved exclusions and zero failures/flakes/retries. All 1,222 selected source
bodies and six DATA bodies remain exact. All seven specialist agents pass reviewed
feature `ebdc43ad`, whose complete tree equals the merge; these are agent reviews,
not human approvals. Independent actual merged evidence audits also pass.

All 164 required initial assets pass complete anonymous HTTP 200/EOF/size/SHA
verification and applicable recursive integrity checks. Independent full-body and
archive readback passes. The separate finite publication companion and its literal
checksum also pass publication and anonymous readback, producing 166 verified
assets totaling 5,011,732,210 bytes. Original asset identities remain unchanged.
See the [publication record](assets/ligand-information/c5-master1-publication.json)
and [publication companion](https://github.com/ManuelSe/Neistra/releases/download/v0.39.0/neistra-v0.39.0-publication-evidence.zip).
Earlier failed campaigns remain failed. Terminal documentation review/merge, child
closeout and safe owned cleanup remain pending in this checkpoint; their final
receipts stay external to the immutable runtime and evidence packages.

Portable timing remains diagnostic: the merged run misses 142 of 410 actual
property/profile targets, compared with candidate 143/410. Four synthetic policy
examples are separate. All four merged bulk active-readiness samples exceed five
seconds. Primary-only RSS, browser/GPU peaks and simultaneous total memory are
unavailable. No strict-host timing, speedup, physical-device or screen-reader
qualification is claimed. See the [limitations](SCIENTIFIC_LIMITATIONS.md#ligand-information-sidebar).

Entry-property filtering remains #162; final Inspector retirement remains #163.
Interaction-diagram generation remains #153. #164/#165 and other parent exclusions
are unchanged. Parent #11 remains open for the complete required program.

## 0.38.0 — Sourced physicochemical profiles

Published as [v0.38.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.38.0),
with immutable annotated tag `7e535c06e19d833d3e4accd63d3963a10dc4a348`.

Adds seven sourced, versioned physicochemical profile adaptations to the current
ligand property pane: Ro5, core Ro3, Veber, Ro5 + Veber, Doak outer-envelope,
Gleeson 4/400 and Teague lead-library ranges. Compact controls expose current
status; secondary details retain actual values, exact operators, limits, citations
and adaptations. Selected profile requirements preserve saved display categories.

CNS MPO remains unavailable without logD at pH 7.4 and most-basic pKa. The
scaffold/SOM method remains unavailable without a reproducible sourced threshold
preset. Teague's charge domain and endpoint conventions are explicit adaptations.
These descriptive toolkit rules do not predict experimental success, permeability,
CNS exposure, clinical outcomes or binding affinity. Missing, stale, unsupported
and changed-preview inputs never become zero or a pass. Profile selection remains
transient; original uploads and canonical molecular state remain preserved.

The original feature merged through PR #180, but that actual-merged campaign failed
before chooser opening and remains unqualified. Corrective PR #181 preserves
deliberate and nested-dialog focus and retires deferred opening callbacks. It
merged normally as `c6f3e283ef3f6bed4a00c6dfe3fef36bf5bc3f82`, whose complete tree
matches reviewed head `db6532b20a1b8ac61e7242d349c91c9a99303988`. All seven specialist
agent assessments passed that exact candidate. They supplement tests and self-review;
they are not human approval. No protection or required approval was bypassed.

Corrected candidate5 passes all 43 commands: 4,157 Python tests with zero skips,
1,879 frontend, 14 supervisor and 585 browser cases plus exactly 75 unchanged
released exclusions across 660 cases. All 1,183 current / 1,133 preceding source
bodies, DATA3, lossless logs, 44 offline reports, actual readers, original uploads
and history checks verify. Fresh actual-merged qualification:
all 43 commands passed at the exact merged commit, including 4,157 Python tests
with zero skips, 1,879 frontend, 14 supervisor and 585 browser cases. The exact
75 released exclusion identities remain unchanged. Positive cleanup and all 136
closed raw-file pairs verify (105,244,128 bytes on each side). All 43 lossless
logs, 1,183 current / 1,133 preceding source bodies and DATA3 verify. Independent
archive readback and all 2,159 early scientific/workload input bodies also pass.
The original 88,251,017-byte browser report is retained before its verified
lossless gzip transformation. Keep the two campaigns distinct.

All five authoritative versions are 0.38.0. No dependency or migration is added;
schema head 0017, project/archive 3, viewer 2 and API v1 remain. Actual preceding
v0.37.0 producer/readers and both archive suffixes are included in qualification.

Portable timing limitations remain. Candidate5 records 30 profile, 119 inherited
property and one minimization target miss: 150 workflow observations. Four
deliberate policy examples are separate. Actual merged observations:
47 profile + 115 property + one minimization = 163 workflow target misses; four
deliberate policy examples are separate (167 total). The minimization discard
observation is 511.9 ms against a strict-less-than 500 ms target. Merged cold/warm
profile medians are 938.7/116.25 ms desktop and 935.8/118.5 ms mobile. Hard source,
work-order, cleanup and resource assertions pass. Hidden retirement and complete browser/GPU memory
remain unavailable. No strict-host, speedup, physical-device, universal-capacity or
simultaneous-memory claim is supported.

The main qualification ZIP retains both passing current campaigns, source/library
proofs, logs, complete case/store companions and the historical candidate4 evidence.
Both immutable failure indexes and their small records remain in the main bundle;
all 17 indexed forensic ZIPs and their 17 checksum sidecars are separate assets,
each ZIP strictly below 80 MiB. Failed/interrupted campaigns remain diagnostics.
Local assembly and readback pass for all 250 main payloads and 12 explicit
supplements. Main ZIP: 970,512,774 bytes; SHA256
`f1014e6ef146a1eedadfdf4a3927e875fed43c7f4b436eea2602baf1b2a01284`.
All 37 planned initial asset bodies and 18 literal checksum sidecars are freshly
verified locally. All 37 assets pass anonymous HTTP 200, full-body EOF/size/SHA256 and applicable recursive CRC, internal-manifest and exact-union checks. Both forensic indexes and all 18 literal checksum bodies reconcile.
Four exactly pinned preprogram desktop instances had unreadable process
environments and were explicitly exempted from that inspection only; unknown
unreadable instances refuse capture. Their unseen environments were not inspected.

Sidebar/radar, synchronized entry filters and final Inspector integration remain
required #161–#163 work. Diagram #153, relocations #164/#165 and broader acquisition,
chemistry assignment, preparation, docking, image export and the other parent
exclusions remain separate. Parent #11 stays open through the complete program.

See [publication evidence](assets/ligand-profiles/c4-master2-publication.json),
[property and profile controls](LIGAND_PROPERTIES.md#sourced-profiles) and
[scientific limitations](SCIENTIFIC_LIMITATIONS.md#sourced-physicochemical-profiles).

## 0.37.0 — Automatic current-input ligand properties

Published as [v0.37.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.37.0),
with immutable annotated tag `5763142ce085111d8d8cdf0eefb248908b5eb4b2`.

Neistra 0.37.0 adds fourteen versioned properties for the exact designated ligand, with automatic updates after relevant edits and compact installation-wide category options. Incompatible values retire immediately; matching verified cache results can return automatically. Changed molecular previews show explicit Preview unavailability. Cancel, Apply, Undo/Redo and late responses follow their exact current inputs. Original uploads and canonical molecules are preserved, with no hidden preparation or guessed chemistry.

Implemented through [PR #178](https://github.com/ManuelSe/Neistra/pull/178) at `9f77410389c4e8738fdf94d3e69e7c8550fbc70c`. All seven specialist agent reviews passed the reviewed feature tree, which exactly matches the merge. These are agent assessments, not human approval.

Both complete 43-command qualifications passed. The fresh merged run passed 3,598 Python tests with zero skips, 1,599 frontend tests, 14 supervisor checks and 565 browser cases, with exactly 75 unchanged released exclusions across 640 inventoried cases. There were no failures, flakes, retries or new exclusions. Migration, production/version/legacy and actual v0.36.0 reader/writer checks passed. Independent readback verified all 2,146 Git/disk/capsule source bodies, 6,965 original files, 59 raw-file original/copy pairs and all eight original observer trees and exact trace windows.

Portable work, retention, source-currentness and cancellation bounds passed. Measured cold median/p95/max was 2,832.35/3,619.9/3,654.1 ms, with 38/40 above the 2-second target. Cache median/p95/max was 100.65/121.8/123.6 ms, with 20/40 above 100 ms and zero new warm jobs. Feedback exceeded 100 ms in 47/84 observations; all four bulk active updates exceeded 5 seconds. Cancellation feedback peaked at 11.5 ms. All 92 renewals, 27,243,680 UTF-8 response bytes and 132 consumer updates are retained. Ordinary productive turns were 1/1/1/2, within the accepted bound. Mobile old-value retirement latency, wrapper CPU/RSS/load and complete browser/GPU/short-lived-process accounting remain unavailable. Discrete resource samples are not simultaneous totals. No strict-host certification, causal speedup or regression claim is supported.

Migration 0017 adds installation preferences and private regenerable property state. Project/archive schema3, viewer2 and APIv1 remain unchanged. Use matching client/server versions and retain a complete managed-data backup before upgrading. Archives preserve canonical inputs/designation and requalify derived values after remapping; installation preferences stay local. Downgrade refuses nondefault preferences or unreaped private work; restore default category options and stop/reap owned work before the supported migration path. Unsupported paths refuse rather than discard primary data.

The main qualification ZIP is 719,241,445 bytes with SHA256 `b2411b6eb0108b507c8959599a38d050239a21788260470cb87263778e19d8bb`. Its package/checksum sidecars and twelve separate historical forensic ZIP/checksum pairs are included. The main package contains separately verifiable source and retained-state companions, execution evidence and the independently reviewed performance analysis. Historical failed/diagnostic packets retain that status and are not qualification passes. Local full verification and the exact 328-member main union passed.

All 27 required assets pass anonymous HTTP 200, full-body size/SHA-256 and applicable recursive CRC/internal-manifest checks. Main checksum/package semantics and the final twelve-pair reconciliation pass.

Profiles, the new sidebar, property filters and final inspector integration remain required #160–#163 work under #11. Diagram #153, relocations #164/#165, broader acquisition/chemistry assignment/preparation/docking and other parent exclusions remain separate. The general inspector remains available.

Refs #159. Refs #11.

See [property documentation](LIGAND_PROPERTIES.md) and
[scientific limitations](SCIENTIFIC_LIMITATIONS.md#live-ligand-properties).

## 0.36.0 — Exact durable ligand designation

Published as [v0.36.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.36.0)
through [PR #175](https://github.com/ManuelSe/Neistra/pull/175), at exact qualified
runtime `247ab651b35c2d58e8939985ae50633de70311a3`. Annotated tag `05ec6685`
remains fixed during terminal documentation and cleanup.

- Each entry retains an exact ligand instance independently of atom selection,
  camera and visibility. Qualified single candidates are automatic; multiple
  candidates require deliberate choice. Change/Clear and reversible reconciliation
  preserve intent, lineage, provenance and canonical membership.
- Bounded keyboard/touch cards expose source-qualified composition, location,
  occurrence counts, provenance and cached 2D depictions. Read/write physical-source
  failures retire only matching facts. Genuine matching checks restore their own
  authority; derived/semantic/transport failures do not invent physical evidence.
- Typed current-input handoff supports required property/sidebar/filter work.
  Original uploads remain unchanged. Unsupported or uncertain chemistry remains
  explicit, with no hidden size/name/proximity/fragment/protonation policy.

**Serialization compatibility change:** migration 0016 introduces physical
`project_documents_v3` and project/archive schema 3; viewer 2 and API v1 remain.
Deploy matching client/server versions and preserve a complete pre-upgrade backup.
Actual v0.35 readers safely refuse current stores/archives without mutation;
old-authored inputs migrate forward and reopen under current code for both archive
suffixes. Guarded downgrade protects nondefault intent, including Clear. Archives
preserve snapshots; live-store Undo/Redo history remains local.

Both fresh42-command gates, independent summaries, recursive packaging and observed
enclosing exits pass. Each passes 3,077 Python/zero skips,1,388 frontend/126 suites,
14 supervisor and531 native, with exactly 75 old exclusions and zero failures/flakes/
retries/new exclusions. All 1,013 current/931 actual preceding-source identities stay
fixed. All seven final specialist agent assessments PASS the same reviewed tree;
these are not human approvals. Portable correctness is qualified, without strict
reference-host timing certification.

The 531,749,736-byte main qualification ZIP has SHA256
`84f3954425d1cabbf75346f1ded4c7b5a6b011e63011145addd04ae2e9410c16`.
Main/sidecars and all 53separate forensic ZIPs pass complete anonymous HTTP200,
SHA-256, recursive CRC/internal hashes and exact unions. Main verifies3,442ZIPs,
9,760 manifest entries and7,431project files. Eight failed/interrupted runs remain
unqualified; successful superseded C12/source-producer supplements are retained in
main. Raw forensic parts are not duplicated there.

[Publication receipt](https://github.com/ManuelSe/Neistra/releases/download/v0.36.0/neistra-v0.36.0-publication.json),
SHA256 `8217564e20a8840d6efb9b200dade61776850aed0ba2862e423e674e5afc8a1c`,
includes actual evidence and itself passes server/full-anonymous verification.
The [canonical closeout](https://github.com/ManuelSe/Neistra/issues/158#issuecomment-6976173710)
is verified and #158 explicitly closed. Required #159–#163 and parent #11 remain
open. Diagram153, relocations164/165 and all other parent exclusions stay separate.
Terminal documentation merged through [PR #176](https://github.com/ManuelSe/Neistra/pull/176)
at `254babcd136dab883eba65e5f7a2653d8cb69473`. All seven terminal specialist
assessments PASS its exact candidate and all 1,013 qualified source bodies remain
unchanged. All three owned branches are absent locally and remotely; worktrees
and raw evidence are preserved. The [final delivery receipt](https://github.com/ManuelSe/Neistra/releases/download/v0.36.0/neistra-v0.36.0-delivery.json),
SHA256 `cf945c9a9cb37f615a755e6ff8f8a125db4574db5745cad4d4cb8493b18132f2`,
and its checksum pass server-digest and full anonymous byte verification.
The runtime tag is unchanged and parent #11 remains open.

## 0.35.0 — Deliberate viewer measurements

Published as [v0.35.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.35.0)
through PR #170 at `7542d1a1`; terminal documentation PR #174 preserves its runtime
tag. Both fresh 42-command gates, all seven final specialist assessments, complete
primary/sidecar/forensic anonymous verification and child closeout pass. Earlier
pre-release observations below remain scoped historical evidence.

- The viewer ruler creates explicit numbered distance, angle and signed torsion
  drafts. Compact picking, correction and keyboard/touch recovery preserve ordinary
  molecular selection; Save creates the named project record.
- Saved measurements retain ordered cross-entry participants, rename/visibility,
  focus/selection, deletion, Undo/Redo, reload and archive semantics. Secondary close
  contacts keep explicit current-source result actions and whole-search refusals.
- Shared native geometry/text resources preserve full names and values at1,000
  qualified records. On the measured host,100protein labels install at0.918smedian
  versus11.591sbaseline; rename0.536s versus4.103s. Separate shared-host measurements
  do not establish strict-host or universal latency guarantees.
- Superseded/retired Save and management acknowledgements preserve newer cache/UI
  state. Contact cancellation owns child/thread/staging cleanup through physical
  disconnect, and source changes retire old actions.

Additive minor release. All five authoritative versions are0.35.0; dependency pins,
head0015 and existing project/archive/viewer schema2 remain unchanged. Original
uploads are preserved. Preview geometry pauses. Collinear0/180degree values/labels
remain valid while native arcs/sectors can collapse and emit retained rendering
warnings. Dense labels can overlap; installed geometry does not promise unoccluded
pixels. Contacts remain bounded within-entry Cartesian proximity, with explicit
capacity/deadline/refusal behavior rather than partial results.

Focused C2:1,173frontend/118suites,13native plus fouractualzoom/320px/keyboard/axe
workflows, one exact existing exclusion and29API/persistence cases pass. Actual
0.34development new-state preflight and native resource evidence are separate from
the pending final-version gates. The full gate retains all35existing commands and
adds seven ordered-measurement reader phases,42fresh sequential commands per final
candidate and exact merged master. Final evidence will replace this pending status.

The general inspector bridge and advanced/scientific editing remain. Parent #11
and children #158–#163 continue separately after this release. Diagram153,
superposition164,metadata165 and the other parent exclusions remain separate.
See [measurement workflow](MEASUREMENTS.md), [limits](SCIENTIFIC_LIMITATIONS.md#measurements-and-close-contacts)
and [checkpoint evidence](assets/viewer-measurements/c2-measurement-checkpoint.json).

## 0.34.0 — Viewer atom information and ordered quick geometry

Released as stable/latest [v0.34.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.34.0)
through [PR #168](https://github.com/ManuelSe/Neistra/pull/168), at exact qualified
runtime `ab5e5fef67c487fa481f4fa3fd054ff15fdf7b7a`; annotated tag `7aacc228`.

- A compact strip keeps known atom/residue/chain identity beside automatic geometry;
  keyboard/touch details distinguish repeated labels and explicit target ordering.
- Two atoms show distance; three/four use justified pick order or numbered targets
  for angle/signed torsion. Quick readouts create no saved measurement.
- Missing, degenerate, noncurrent and preview geometry stays unavailable. Hover
  preserves camera, canonical selection and designation, retiring with its source.
- Atomic atom-field readiness preserves manual coordinates during late projection;
  bounded query consumers and hover-source retirement release obsolete resources.

Compatible minor; all five versions agree. No dependency, persisted schema or
migration change; head0015 and existing project/archive/history/original-upload
contracts remain. Older-reader retention does not qualify future new-job execution,
portable archive Undo or fresh Apply eligibility. The general inspector remains;
#157–#163 own the remaining program. Diagram153,superposition164,metadata165 and
other parent exclusions remain separate. Cartesian geometry implies no periodic
correction, alignment or energetic interpretation. Portable correctness/work
counts do not establish strict-host/presented-frame latency or experimental quality.

Both complete35-command gates pass:2,344Python/zero skips,1,029frontend,
14supervisor,489native/75exact existing exclusions; zero failures/flakes/retries/new
exclusions. All885current/870actual0.33identities/logs and both-direction/suffix
reader phases verify, including15editing projects/24transitions. All seven agent
assessments cover the same reviewed tree; they are not human approval. Historical
failed/interrupted attempts and candidate outer143 are separately disclosed.
Exact-master qualifier/summary/packaging and enclosing session each exit0.

The313,970,966-byte qualificationZIP/sidecars pass anonymous SHA-256/CRC/internal
verification:511nested ZIPs,2,779manifest entries,870project files. See
[publication receipt](assets/viewer-information/c6-publication.json) and
[verified closeout](https://github.com/ManuelSe/Neistra/issues/156#issuecomment-6926458297).
The runtime tag remains immutable during terminal documentation and cleanup.


## 0.33.0 — Targeted molecular interaction inspection

Compatible minor for the [issue #152 contract](plans/issue-152-interaction-inspection.md).
Released as stable/latest [v0.33.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.33.0) through PR #166 at exact qualified
runtime `d8636064263f6221c402665da52a4a1738570845`.

- Choose All visible, an explicit assigned ligand instance, or a captured selection.
  Inter/Intra remains independent; selecting contact participants does not retarget
  the captured inspection. Invalid or changed instances require explicit update.
- Inspect paginated contacts with exact participants and type-specific geometry,
  Focus installed markers, or select their complete canonical participant groups.
  Direct grouped warnings retain known affected-site identities and preparation guidance.
- Hide/reveal retained choices, collapse the anchored panel and adjust session-only
  colors/widths. Faithful patterns, visible enabled marks and closed-launcher status
  cues support both themes, narrow layouts, keyboard and actual browser zoom.
- Native receipts distinguish detected contacts from successfully installed markers.
  Stale tasks, previews, source failures and coincident endpoints cannot inflate shown
  counts. Expected drawing-capacity refusal retains inspection/selection and permits
  cached recovery without a stale generic viewer error.
- Measured warm camera/panel work no longer repeats visibility filtering or full
  record serialization. Whole-overlay preflight bounds conservative native geometry
  work before allocation; scientific records, endpoints and detection remain unchanged.

**Data and limits.** No dependency, persisted schema or migration change; head 0015,
project/viewer/archive 2 and normalized/selection/component 1 remain. Original uploads,
molecular state and history stay authoritative. Display choices last for the project
session and reset on project switch/reload. The fixed interaction profile, explicit-H
requirements and conservative input-coverage meaning remain unchanged.

Drawing separately admits at most 500,000 conservatively estimated line segments.
An over-budget overlay is refused atomically, with detected contacts/details/Select
available. The 20,000-record detector ceiling does not guarantee drawing admission;
no truncation, pattern coarsening, scientific cutoff, heap or latency guarantee is
introduced. [Performance evidence](assets/interaction-inspection/c3-checkpoint.json)
records exact geometry equivalence and work-count reductions; timing observations
are not causal application-speedup or strict-host claims.

**Scope dispositions.** The independently delivered [2D child #153](https://github.com/ManuelSe/Neistra/issues/153)
remains separate. Durable ligand designation #11, chemistry assignment #52 and molecular
image export #128 remain independent. Per-contact canvas text is optional and deferred;
precise evidence is available in the inspector. No new detector, interaction family,
automatic preparation, energy or affinity inference is included.

The [source-bound evidence](assets/interaction-inspection/README.md) distinguishes
local checkpoints from the two mandatory complete release gates, actual preceding
readers, final seven-role specialist review and verified publication receipts.
Agent review does not replace required human/GitHub approvals.

**Released verification.** Both clean candidate and fresh exact merged runtime pass
all 35 sequential commands: 2,306 Python/zero skips, 980 frontend/105 suites,
14 supervisor and 479 browser passes/75 exact preceding exclusions across 554 cases.
Zero failures/flakes/retries/new exclusions. All 876 current/847 actual preceding
source identities and lossless logs verify. Actual tagged readers retain/reexport
15 new-state projects/24 transitions and validate corruption/stale guards. All seven
specialist roles PASS the same reviewed head; its complete tree equals the runtime.
Annotated tag, stable/latest release, notes, asset digests and anonymous main/sidecar
downloads verify. [Delivery report](assets/interaction-inspection/c5-delivery-report.md)
and [publication receipt](assets/interaction-inspection/c5-publication.json).

## 0.32.0 — Structure editor reliability

Compatible minor for the [issue #147 contract](plans/issue-147-structure-editor-reliability.md).
Released as stable/latest [v0.32.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.32.0)
through PRs #151 and #154 at exact qualified master `b8ecfdea49610d2d9ab611d4d68d86afc0c277c5`.
Both complete fresh 35-step candidate/exact-master gates pass; all seven roles PASS
the same reviewed head, whose complete tree matches the merge. The annotated tag,
release/notes and anonymous asset readback verify. See the
[delivery report](assets/structure-editor-reliability/c7-delivery-report.md).

- Immutable projection identity prevents delayed reads from populating a newer
  artifact's cache. Molecular state and original uploads remain authoritative.
- Mutation preserves authored retained cuts/exclusions and rejects incompatible
  backbone elements atomically. Bounded diagnostics cover all affected conformers;
  protein overlap validation avoids the dense quadratic allocation.
- Expensive edits use bounded isolated child computation and fresh atomic
  publication. Apply ownership, visible errors/status and explicit unknown-outcome
  recovery survive panel closure, remounts and project visits without blind replay.
- Compact target chemistry, warnings/details and explicit whole-residue recovery
  support successive edits. Geometry opens exact-selection setup; ligand torsion
  uses per-conformer axes, fixed endpoints and a visible nonpickable proposal.
  Direct rotation requires a known nonaromatic single canonical axis, including
  zero-angle setup; unknown orders refuse atomically before toolkit defaults.
- Cyclopropyl, cyclobutyl, cyclopentyl, cyclohexyl and methoxy join the fixed fragment
  controls. Their generated geometry remains unoptimized and carries diagnostics.
- Automatic aromatic carbon edits adjust attached H under a disclosed provisional
  trigonal-coordination profile; draft aromaticity warnings remain explicit.
- The compact H control now shares exact attached-H targeting, All/Polar/Mixed
  toggle and inheritance reset with styling, preserving unrelated preferences.

**Data and limits.** No dependency or migration change; head 0015, project/viewer/
archive 2 and normalized/selection/component 1 remain. Matching current client/API
versions are required for the additive qualified-read/action/receipt contracts.
Private recovery metadata is not durable execution evidence. Keep complete managed
backups; preceding-reader retention does not qualify older authoring behavior.

The corrected candidate passes all 35 fresh commands: **2,246 Python/zero skips,
863 frontend/96 files,14 supervisor,469 browser/75 exact preceding exclusions across
544cases**, zero failures/flakes/retries/new exclusions. All 852 current/793 actual
preceding identities and lossless log hashes verify. Actual preceding readers retain
and reexport15 new-state projects/24 transitions across both suffixes;636 native outputs
are retained. All seven specialist roles independently PASS the runtime candidate.
These agent assessments do not replace required remote/human approvals. The fresh exact-master gate independently passes these same counts.

The original candidate, before these owner-validation corrections, passes one
complete clean 35-step gate: **2,165 Python/zero skips, 843 frontend, 14 supervisor, 467 browser/75 exact preceding exclusions across 542 cases**, with zero failures/flakes/retries/new exclusions. All 846 current/793
actual preceding-source identities and lossless logs verify. Actual final
0.32.0↔0.31.0 rich/connectivity/new-state readers pass both directions and suffixes,
including preceding-writer retention/reexport, exact history and corruption/stale
controls. Native qualification includes desktop 100%/200% zoom, both themes, mobile,
Undo/originals and actual rendered rotation geometry. [Evidence](assets/structure-editor-reliability/README.md).

Corrective focused evidence passes 39 new scientific/API cases,863 frontend tests,
36 desktop/mobile native cases without exclusions/failures/retries, and nine static/
build/version/license checks. A broader 310-case scientific run has a docstring-only
clarification during execution; the final 39-case and static checks freeze its final
source. Actual preceding-reader preflight covers15 projects/24 transitions and both
suffixes, including the new aromatic and H-appearance states. These historical focused
checks do not replace the two complete release gates recorded above.

**Deferred scope.** [#71](https://github.com/ManuelSe/Neistra/issues/71) receives only
the five-fragment partial completion. New length/angle authoring [#149](https://github.com/ManuelSe/Neistra/issues/149)
and intentional stereochemistry authoring [#150](https://github.com/ManuelSe/Neistra/issues/150),
ring fusion/custom catalogues, isotope/radical schema, chemistry assignment, rotamer
search and comprehensive preparation remain separate. No broad modeling completeness
or preparation claim is made by these fixes.

## 0.31.0 — Surface selection and prominent hydrogen visibility

Released from exact qualified master `cc54cd324c5aebe86024c1b85165715691ddcbb3`
through [PR #146](https://github.com/ManuelSe/Neistra/pull/146) and
[stable v0.31.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.31.0). Stable minor
from 0.30.0: graph-attached-H authoring adds user-visible functionality alongside
surface corrections. The [issue #145 contract](plans/issue-145-surface-selection-hydrogen-toggle.md)
and D-156/D-157 record approved scope and evidence. Publication and anonymous qualification-asset verification pass.

**Highlights and fixes.** The surface manager toggles its active row off; ordinary
empty viewer clicks clear activation even with no molecular selection. Managed
solid, mesh and fallback visuals are nonpickable and unmarked. Molecular geometry
remains pickable through surfaces with the current granularity/modifiers; a shell
pixel with no molecule behind it acts as empty space. Source drafts and appearance
publication recovery remain intact. Canonical-entry reconciliation also prevents
newly created pockets losing activation before asynchronous UI publication.

The main representation panel now has a prominent original H icon before Polymer,
with All/Polar/Mixed state, keyboard/touch access and secondary inheritance reset.
Targets include existing selected element-H atoms and element-H neighbors directly
bonded to selected heavy atoms in the current graph. Hidden H remains eligible; global molecular
selection is unchanged. Captured project/epoch/seed/artifact guards reject stale
actions before dispatch and after mutation preflight. Existing Undo/Redo, master
visibility, complete-projection polarity classification, scenes and reload remain.

**Data, upgrade and rollback.** No new migration or dependency. Head remains 0015;
project/viewer/archive stay 2 and normalized/selection/component stay 1. The H control
submits explicit targets through the unchanged appearance API. Preserve original
uploads and back up the complete managed store before deployment changes. Actual
v0.30.0↔0.31.0 reader qualification passes on both clean candidate and exact
released master;
older interfaces retain their older interaction behavior. No schema downgrade is
needed from 0.30.0; earlier migration downgrade guards remain binding.

**Verification.** Clean candidate `636040bd` and exact released master `cc54cd32`
each pass all 33 complete release steps:
1,543Python/zero skips,760 frontend,14 supervisor,451 browser/75 exact existing
exclusions;526 cases/71 files, zero failures/flakes/retries/new exclusions. Current
and actual preceding-tag source/log/inventory audits verify. Actual rich and
connectivity readers pass both directions/suffixes with deep retention and
corruption controls. Native checks include200real picking actions, exact H
payloads,200%/320px/themes/accessibility and state/history/source invariants.
Earlier partial attempts remain diagnostics. All seven specialists PASS exact
reviewed `7ed58d98`; released tree is identical. Annotated tag, stable/latest release,
anonymous asset SHA-256/CRC and all 337 internal manifest entries verify. The
qualification archive is 177,651,530 bytes with SHA-256
`4b65be17d806ec81f75616c1885b3b8aa2c0b337fecb7ecc01010ba18e03393c`.
Primary review is self-review; no external review result or human approval is claimed.

**Limitations and follow-up.** Hydrogen targeting uses existing normalized graph
edges; it does not generate H, infer missing bonds, assign protonation or alter
isotope identity. D/T element targeting remains #83. Scientific-property coloring
and broader local appearance remain #64/#141; native picking patch maintenance is
#107. No new follow-up issues were created. Surface activation proxies, selectable
shells and outline preferences were rejected for this correction. New surface
families, generic scene reconciliation and caches remain outside scope.

Large-scene preference changes retain existing conservative renderer updates:
observed warm actions in a 58,870 + 4 atom scene take 1.87–4.70 s desktop and 2.58–5.21 s mobile,
with zero repeated structure reads. These are local observations, not speedup or
strict-host timing claims. Surface approximations and resource limits remain.

## 0.30.0 — Representation styling, surfaces and the shared view

Released from exact qualified `master` commit `851ccf34b639e3974815aede9979c22f334a5767` through [PR #142](https://github.com/ManuelSe/Neistra/pull/142) and [the entrance correction, PR #143](https://github.com/ManuelSe/Neistra/pull/143). Stable minor release from 0.29.0. The [approved plan](https://github.com/ManuelSe/Neistra/blob/master/docs/plans/issue-140-representation-surfaces-session-camera.md) retains scope decisions and checkpoint evidence.

**Representations.** Thin and thick sticks use uniform matching cylinders and
joints, with distinct sizes and native multiple/aromatic-bond notation. Ordinary
ball-and-stick and space filling retain physical size themes. Unchanged selection
styling preserves revision, dirty state, history and Redo. Effective inherited,
explicit, mixed and hidden states, atomic/polymer reset scopes, the Backbone trace
label and explicit complete-residue expansion make selection styling clearer.

**Surfaces.** Whole-entry surfaces use combined included context, correcting
buried interfaces between separate structural units. Calculation/display ownership
is validated against canonical atom identities. All three source kinds share a
serial, cancellable worker path with installation-owned readiness and explained
refusal. The existing fixed 1.4 Å probe, 0.5 Å grid and 36 probe positions remain;
resolution is never silently coarsened. Entry admission is below 250,000 effective
atoms; fragment/pocket admission remains at most 100,000. The normalized-parent
250,000-atom reduced-detail rule and existing cell, mesh, working-memory and
120-second bounds remain. Admission ceilings are not universal capacity promises.

**Surface editing.** Style, Display and Surfaces use one Selected atoms / Around
selection / Whole entry chooser with explicit ownership. Created objects are
revealed and activated without replacing molecular selection. A compact manager
keeps Create/Close reachable beside separate list/details scrolling. Appearance
previews immediately and each completed gesture makes one Undo step; Escape
cancels without history. Captured sources use Apply/Revert and survive manager
closure while their project remains open. Pocket seed and protein-context actions
are distinct. Ambiguous publication uses fresh reads without blind replay.
Appearance, name and mode updates retain unrelated molecules and scientific fields;
retired surface hits cannot fall through into molecular picking.

**Shared view.** One installation-wide camera is retained across entries and
projects, including empty scenes, imports, style/surface changes and responsive
remounts. Reopening restores projection, position, target, up, logical radius and
FOV; magnification derives from that pose and the viewport. A pristine installation
may fit its first drawable geometry once. Fit, Focus, Reset, projection controls
and named scenes remain explicit view actions. Automatic saves use an independent
revision, bounded queue and small same-browser recovery mirror. Save failures and
conflicts preserve navigation and offer Retry or Save current view. Closing flushes
the final pose without requiring another renderer frame. Simultaneous storage,
network and power failure cannot be guaranteed recoverable.

**Compatibility, upgrade and rollback.** Stable minor increment from 0.29.0:
the new durable camera preference/API and consolidated workflow add public
functionality. All five authoritative versions advance to 0.30.0. Migration
**0015** adds only `workspace_presentations`; project/viewer/archive stay **2**,
normalized/selection/component stay **1**, and named-scene camera wires stay
unchanged. Automatic camera data remains installation-local and excluded from
archives. Entry representations remain their existing durable settings.
Dependencies and quick implementation 1.0.3/current-canonical policy are unchanged.
Both archive filename conventions and historical Python/settings aliases remain.

Back up the complete managed store, run `alembic upgrade head`, and upgrade client
and server together. Downgrade to 0014 removes only the installation camera
preference; project/history rows and original/artifact bytes are preserved. Back up
the upgraded store before downgrade to retain that preference. Existing 0014 downgrade
guards still govern earlier surface-schema rollback. Older applications retain
their historical rendering behavior.

**Scope and limits.** Per-entry camera maps and camera payloads in archives were
rejected in favor of the approved global installation view. Independent polymer
visibility and expanded local opacity/themes/inheritance move to
[styling follow-up #141](https://github.com/ManuelSe/Neistra/issues/141), with existing
#64 property-coloring and #107 picking work kept
separate. Additional surface families, property calculations, quality selectors,
bulk management and shared receptor meshes remain deferred. Fixed-grid surfaces
are approximate visualization; no area/volume, electrostatics, implicit repair or
new chemistry is claimed. Specific capacity and portable correctness do not
establish universal throughput, broader browser certification or strict-host timing.

**Verification.** Both the clean committed candidate and exact released master complete all **33 sequential release steps**: **1,542 Python passes / zero skips, 723 frontend, 14 supervisor, and 441 browser passes / 75 exact existing exclusions across 516 cases**. Zero failures, flakes, automatic retries or new exclusions. All **791 current** and **754 actual tagged 0.29.0** source identities and lossless logs verify. Candidate and master runtime/test/tool bytes are identical.

Frozen installs, Ruff/mypy, lint/typecheck/build, empty migration upgrade/downgrade/re-upgrade, populated-data preservation, version/schema/dependency/production/license audits and legacy CLI pass. Actual tagged **0.29.0 ↔ final 0.30.0** producer/readers run in separate processes, both directions and archive suffixes, with deep entry/surface/scene/measurement/canonical/original comparisons and copied corruption controls. Both implementations retain quick1.0.3/current-canonical policy; this is not historical-model-refusal evidence.

All seven specialist agents PASS final feature head `4b858b0ab8f2e914a0b65b85c3d4acbf25170116`; its complete tree equals the released merge. Primary complete-diff review is implementer self-review. Codex review was requested and its disposition is documented on the PR. No independent human approval, remote CI success or strict reference-host timing certification is claimed. Earlier failed attempts remain separate diagnostics. Deterministic native entrance sampling catches the old off-screen transform and qualifies the corrected geometry at actual 100%/200% zoom in both themes; focus helpers await established handoffs without relaxing keyboard assertions, deadlines or exclusions.

[Download the qualification evidence](https://github.com/ManuelSe/Neistra/releases/download/v0.30.0/neistra-v0.30.0-qualification.zip): explicit recipes, source/log identities, actual-reader reports, native observations and internal SHA-256 manifest. Final closeout and terminal documentation/branch-cleanup verification are posted on [issue #140](https://github.com/ManuelSe/Neistra/issues/140) after publication. Later documentation integration does not move the runtime tag.


## 0.29.0 — Authoritative connectivity and reliable minimization

**Status:** stable [v0.29.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.29.0),
normally merged in [PR #138](https://github.com/ManuelSe/Neistra/pull/138). Qualified
runtime: `382f2bda26796e13454ec1394cbe89c393d5b871`.
[Publication receipt](assets/authoritative-minimization/c8-publication.json) and
[verified issue close-out](https://github.com/ManuelSe/Neistra/issues/137#issuecomment-6865138663) retain delivery evidence. The approved feature
plan and checkpoint index retain scope, scientific assumptions and measured limits.

**Connectivity and editing.** The current normalized molecule is authoritative.
The viewer displays its exact bond set, including empty graphs, and quick
minimization cannot restore deleted connections through temporary atoms. Bond
editing consistently records exclusions and clears them on explicit re-addition.
New PDB/mmCIF imports can record supported standard-amino-acid connectivity using
**Infer missing connectivity**; supplied chemistry and original bytes remain
unchanged. Conservative peptide inference respects breaks, ambiguity and every
conformer. Existing projects remain unchanged, including sparse connectivity.

**Minimization recovery.** Automatic and inspected quick Apply share an
application-owned publication transaction. A verified session journal and fresh
project/job reads recover lost, malformed or failed responses across dismissal,
project changes and reload. Unconfirmed work stays explicit; Refresh reads only,
and Retry preserves the original proposal/revision. Later Undo is respected and
recovery never silently resubmits. Molecular writes are guarded at dispatch;
read-only Export and Jobs remain available.

**Controls and diagnostics.** Capability checking/failure/retry, explicit selection
recapture, staged target/context counts and actual component-level methods make
existing quick setup clearer. Uncommon settings use More settings; quiet shortcut
execution preserves focus. Successful runs do not dump scientific warnings into
a popup; full diagnostics remain in Jobs and entry warning details. Refused/failed
runs use brief review messages. Long application notices scroll within the viewport
with Close always reachable. Actual field diagnostics disclose approximations and
omitted interactions in job results and model downloads. Five supplied-state
interpretation defects are corrected without changing assigned chemistry or
adding pH prediction or state enumeration. Shared persistence helpers retain
separate quick and prepared acceptance policies.

**Performance.** Per-job immutable discovery indexes and exact count-only queries
preserve byte-identical scientific results against the corrected baseline.
Local direct-plugin warm medians improve 590.656→414.043 ms for 2,304 captured
atoms and 861.735→569.399 ms for 18,208; the small profile is unchanged within
noise. Retained indexes increase whole-job memory. These are direct-plugin
measurements, not end-to-end speedup, overall memory reduction or strict timing
certification. [Measured evidence](assets/authoritative-minimization/c5-summary.json).

**Compatibility and limitations.** Backward-compatible minor release from 0.28.1:
additional import behavior, controls and diagnostics warrant a minor increment.
All five application versions advance to 0.29.0. No dependency/database migration
or molecular/project/archive schema change: Alembic 0014; project/viewer/archive 2;
normalized/selection/component 1. Both archive suffixes and legacy module/settings
aliases remain supported. Effective-field metadata is additive inside extensible
job values/model artifacts; strict quick report/proposal schemas remain 1. Quick
implementation advances 1.0.2→1.0.3 with current-graph provenance. Old reports and
downloads remain readable; old unapplied proposals require rerunning. A queued
job whose implementation differs from the worker fails explicitly.

Existing projects receive no automatic connectivity repair or new repair action,
by explicit product decision. Original files are retained as provenance and never
restore current bonds. Existing manual editing remains available. Broader chemistry,
replacement engines, persistent caches and a generic transaction framework are
outside this delivery; existing research issues #86 and #101 remain separate.
No speculative follow-up issue is created. Quick calculations remain local cleanup,
with disclosed hydrogens/caps/approximate interactions, not validated poses or
whole-system preparation. Chromium qualification and portable correctness do not
imply broader browser, chemistry or strict reference-host timing certification.

**Verification and upgrade guidance.** Both complete 30-step clean-candidate and
exact-master gates pass: 1,481 Python (zero skips), 503 frontend, 14 supervisor and
413 browser cases / 75 unchanged existing exclusions, zero failures/flakes/retries/
new exclusions. Actual tagged 0.28.1 readers pass both directions and archive
suffixes; all 759 current and 720 preceding-source identities and lossless hashes
verify. Migration round trip and all release audits pass. All seven specialist
agents PASS the same final feature head `cfad2525`; primary local full-diff review
passes. Codex was requested without an external result as of pre-merge verification;
no human approval or remote CI success is claimed. Annotated tag, stable/latest
release, notes and anonymous ZIP download verify by SHA-256, CRC and all 1,715
manifest files. Subsequent documentation receipts leave the runtime tag fixed.

Back up the complete managed store and upgrade client/server together. No data
conversion is needed from 0.28.1. Rolling back retains data but restores the older
application's known rendering/inference and proposal behavior; compatibility is
not behavioral equivalence. Never execute new queued jobs under an older worker.

## 0.28.1 — Viewer warning details

**Status:** stable [v0.28.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.28.1), normally merged in
[PR #135](https://github.com/ManuelSe/Neistra/pull/135). Exact qualified runtime: `d7ea8e91b6ba4ecf0298f4bd92ffea69b44100c2`.
[Publication receipt](assets/viewer-warning-details/c4-publication.json) and
[verified issue close-out](https://github.com/ManuelSe/Neistra/issues/98#issuecomment-6851862559) retain delivery evidence.

**Fixed.** Activate the viewer warning count to inspect current warnings grouped
by structure, with complete messages and severity. The compact non-modal panel
supports keyboard and pointer access, scrolling, Escape/Close/outside dismissal,
live updates and safe focus recovery. Inspecting or dismissing it does not resolve
warnings or alter molecular data. Focused warning inspection preserves active
movement until the user returns to normal canvas cancellation.

**Behavior and scope decisions.** The count and rows share existing warnings for
entries whose visible flag is true, including entries still loading or whose
rendering failed. Preserve duplicates, source order and identical-name groups.
Renderer failures, reduced-detail notices, interaction coverage and operation
notifications remain separate. An open panel becomes an explicit current empty
state at zero; project/remount changes close it. Warning rows are built only while
open. Reuse installed dialog primitives without a new warning store or backend.
Optional codes and advanced actions are omitted; unchanged palettes were unsuitable
because they prevent outside dismissal.

**Compatibility and rollback.** Compatible patch from stable 0.28.0. All five
application version sources advance together; no new API/job/plugin contract,
scientific method, dependency, migration or persisted state. Alembic head remains
0014; project/viewer/archive schemas stay 2 and normalized/selection/component
schemas stay 1. Both archive filename conventions and original uploads retain
their contracts. Popup state is transient and absent from history/scenes/archives.
Back up the complete managed store before changing deployments; rollback uses the
preceding qualified application without data conversion.

**Verification.** Both the originally clean frozen candidate and exact merged runtime `d7ea8e91b6ba4ecf0298f4bd92ffea69b44100c2`
complete all **24 release steps**: **1,334 Python (zero skips), 402 frontend, 14 supervisor, 377 browser passes / 75 registered exclusions**, with zero final failures, flakes or
automatic retries. All 718 current source identities and lossless logs verify;
all 713 actual preceding-source identities verify.
The 74 previous browser exclusion identities remain exact; one approved
addition is actual desktop zoom under mobile emulation. Actual tagged 0.28.0 ↔
final 0.28.1 readers pass in separate processes in both directions and accept both
archive suffixes. Frozen/static/build/version/schema/dependency/production/license,
legacy CLI and disposable migration round-trip checks pass.

C1/C2 additionally retain 28 focused tests and 54 native passes / 6 registered
exclusions, including all 13 new feature cases. Coverage includes real imports,
exact current records, hidden/loading/failed entries, original/project/native
invariants, focus/input/lifecycle and movement ownership, complete 500-record lists,
keyboard/wheel reachability, 44px coarse controls and actual 100%/200% desktop zoom.
Closed-state message/severity reads are measured at zero for 0/1/500 records.

The candidate interruption and verified 13-step reuse are explicit; the entire
unfinished browser command was rerun fresh, and no partial result counts. The
exact-master gate runs separately. Completed-command and wall durations are
recorded separately. Raw partial diagnostics remain local; the release bundle
contains their receipt/inventory and the actual final qualification evidence.

All seven specialist agent assessments are PASS for final candidate
`09015f15d8c8395ccfee5c71f78ef8dd398e4267`; its entire tree is identical to the released merge.
Primary full-diff local review and the PR record corrections, verification and
limits. Codex review was requested; no external result returned as of the verified
pre-merge check. These are agent assessments, not independent human approval.

The annotated tag, stable/latest release, notes and anonymous qualification ZIP
download verify: SHA-256, CRC and all 1,309 internal manifest files.
[Publication receipt](assets/viewer-warning-details/c4-publication.json) and
[verified issue reply](https://github.com/ManuelSe/Neistra/issues/98#issuecomment-6851862559) retain delivery evidence. The issue reply is the
receipt location for final documentation integration and local/remote branch cleanup.
Later documentation receipts preserve the qualified runtime tag.

Portable correctness is qualified; strict reference-host timing, universal capacity
and broader browser certification are not claimed. Earlier diagnostics remain
separate from the passing final evidence.

**Known limitations and follow-up.** This inspects stored visible-entry warnings,
not a complete validation report or the validity of current preview geometry.
Search/filter/export, repair actions, persistent acknowledgement, global logs and
technical metadata are outside this delivery. No speculative follow-up issue is
created. Chromium desktop/mobile emulation and native desktop zoom are qualified;
broader browser certification is not claimed.

## 0.28.0 — Detached molecular presentation

**Status:** stable [v0.28.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.28.0), normally merged in
[PR #133](https://github.com/ManuelSe/Neistra/pull/133). Exact qualified runtime:
`f02ca386e97a200bbc39299c1f464cd4783a7b39`. [Publication receipt](assets/detached-presentation/c5-publication.json)
and [issue close-out](https://github.com/ManuelSe/Neistra/issues/97#issuecomment-6646591747) retain delivery evidence under the
[approved contract](plans/issue-97-detached-presentation-viewer.md).

**Added.** The Detach viewer icon opens one local read-only presentation window.
It mirrors the main molecular canvas, including camera navigation, appearance,
selection, surfaces, labels, measurements, interactions and molecular previews.
Repeat activation focuses the window. A subtle leader pointer follows the displayed
image; F and a transient keyboard-reachable control toggle fullscreen.

**Behavior and scope decisions.** The child consumes native canvas frames without
another molecular renderer, project queries or editing commands. Main workspace
state remains authoritative. Project/source changes retire old output; hidden,
lost, failed and disconnected sources show explicit feedback. Uncommitted output
has a compact Preview indicator. The image keeps its source aspect ratio.
This implements the approved local outcome through frame capture rather than
independent scene reconstruction, molecular snapshots, BroadcastChannel transport
or 3D pointer reconstruction. Exceptional feedback supersedes an absolute overlay
ban. Automatic monitor placement is omitted; ordinary window movement is sufficient.

**Compatibility and rollback.** Additive stable minor from 0.27.0; all five version
sources advance together. No new migration, API, dependency or scientific algorithm.
Alembic head remains 0014; project/viewer/archive schemas remain 2 and
normalized/selection/component schemas remain 1. Original uploads, history, scenes,
jobs and both archive filename styles retain existing contracts. Presentation state
is transient. Back up the complete managed store before deployment; rollback uses
the preceding qualified client/server with explicit legacy configuration as needed.

**Verification.** Focused qualification passes 392 frontend tests, 12 native
presentation cases, one headed desktop case and 69 existing workflow regressions
with 13 retained layout exclusions. Tests observe actual molecular frames, previews,
input isolation, two owners, lifecycle failures, pointer mapping, both themes,
actual 100%/200% browser zoom and large-scene capture cleanup. Both complete clean-candidate and exact merged-master
gates pass all 24 steps each:1,333 Python (zero skips),392 frontend,14 supervisor,
364 browser passes /74 exclusions (62 exactly retained plus12 approved desktop-only
mobile exclusions), with713 unchanged source identities and all lossless logs
verified. Actual tagged 0.27.0 readers pass both directions and accept both suffixes.
Zero final failures/flakes/automatic retries. The published qualification ZIP's
anonymous download verifies by SHA-256, CRC and all 305 manifest files.
[Verification](VERIFICATION.md) retains receipts. Review is local implementer
self-review; Codex was requested but returned no external result, so independent
approval is not claimed.

**Known limitations and follow-up.** Desktop Chromium is qualified. Source size
limits image detail, and the main workspace must remain visible and rendering.
Capture requests at most 30 frames/s; constant throughput, invisible background
rendering, hardware-GPU capacity and strict reference-host timing are not certified.
Independent high-resolution output and broader browser certification are deferred
until demonstrated need; remote sharing/recording require separate product scope.
No speculative follow-up issues are created. Image export remains [#128](https://github.com/ManuelSe/Neistra/issues/128).
See [presentation guidance](PRESENTATION.md) and [requirement dispositions](assets/detached-presentation/requirements.md).

## 0.27.0 — Compatible technical rebranding

**Status:** stable [v0.27.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.27.0),
normally merged through [PR #131](https://github.com/ManuelSe/Neistra/pull/131).
Exact qualified runtime: `e702a3d12aabbd1d5bd4eb10bc50ee44ba7c1782`.
[Publication evidence](assets/technical-rebranding/c5-publication.json) and the
[issue close-out](https://github.com/ManuelSe/Neistra/issues/99#issuecomment-6630146198)
retain release and cleanup receipts. Issue #99 follows the
[approved contract](plans/issue-99-compatible-technical-rebranding.md).

**Changed.** Current API metadata, Python development metadata, package namespaces,
private adapter/viewer markers and current setup documentation use Neistra.
Canonical implementation lives in `neistra_api`, `neistra_core` and
`neistra_demo_plugin`; no scientific implementation is duplicated.

**Added compatibility.** Old Python imports, source-root and worker commands remain
aliases with shared classes/ORM/plugin objects. Every canonical `NEISTRA_*` setting
accepts its `MOLWEAVE_*` alias; canonical presence wins and invalid values do not
fall back. API/worker/migrations share safe existing-store discovery. Existing
stores remain in place; fresh installations use `.neistra/neistra.db`. Conflicting
or invalid roots/databases require explicit selection without empty replacements.

**Archive naming.** UI exports `.neistra.zip`; import accepts either suffix. The
secondary Compatibility option exports `.molweave.zip` for older releases. Existing
HTTP clients omitting `filename_style` retain their old filename. Both naming styles
produce identical archive contents and use the same manifest/MIME contracts.

**Upgrade and rollback.** Stop services and back up the entire managed store.
Run documented migration/startup without forcing a new default data directory;
existing legacy roots are reused. No new migration: head0014, project/viewer/archive2,
normalized/selection/component1. For older binaries, explicitly configure their
legacy data-directory/database settings when using new-name stores, and use the
legacy archive filename. Never merge or relocate roots automatically.

**Retained identifiers.** Serialized job/plugin/model/MIME identifiers, plugin
entry-point group and browser preference key remain compatible. Originals, user
names, historical releases/plans/evidence and scientific fixture provenance remain
verbatim. Public distribution packaging and alias-removal policy are deferred;
no speculative follow-up issue is needed. Physical store migration and blanket
history/schema renaming are rejected because they add risk without user value.

**Verification.** Checkpoints cover namespace identity/spawn, canonical/legacy
settings and native jobs, store reopen, byte-identical dual archive naming, safety,
scientific editing/format regression, both themes/layouts, keyboard/axe/touch
controls and native workspace workflows. Both the clean candidate and exact merged master pass all 24 steps: 1,332 Python
(zero skips), 374 frontend, 14 supervisor, 352 browser passes / 62 exactly unchanged
exclusions and actual v0.26.2 ↔ v0.27.0 readers. All 697 source identities and
lossless log hashes verify; zero final failures, flakes or automatic retries.
[Summary](assets/technical-rebranding/c5-merged1-summary.json). The published
qualification ZIP download verifies by SHA-256, CRC and all 192 manifest files.
Portable correctness follows D-148;
strict reference-host timing is separate.

**Known limitations.** Compatibility aliases remain intentionally. No new chemistry,
preparation, renderer functionality, scientific-model/dependency upgrade or public
packaging support is claimed. Existing scientific/browser/capacity limits apply.


## 0.26.2 — 2026-11-03 — Application-owned viewer interface

**Status:** stable [v0.26.2](https://github.com/ManuelSe/Neistra/releases/tag/v0.26.2), normally merged in
[PR #129](https://github.com/ManuelSe/Neistra/pull/129). Exact qualified runtime:
`e1cae49a9655a4a48a72c25f36bbd45db0273423`. [Publication evidence](assets/application-owned-viewer/c4-publication.json)
and the [issue close-out](https://github.com/ManuelSe/Neistra/issues/96#issuecomment-6596946523) retain delivery receipts.

**Highlights and fixes.** [Issue #96](https://github.com/ManuelSe/Neistra/issues/96)
removes native viewport buttons/settings, hover-information text, notifications,
task/drag overlays and logo through a minimal canvas composition. Neistra's own
controls, warning/error/status and job/surface/minimization feedback remain.
The existing orientation axes stay by explicit user guidance. Molecular labels,
measurements, interaction markers, hover highlighting, selection, camera navigation
and previews retain the existing renderer and canonical state owners. Scene-loading
feedback spans rendering; obsolete completion/errors cannot replace active feedback.
Failed/late mounts clean up the owned React root and plugin resources. Canvas
cleanup finishes before context disposal, and projection jitter no longer cancels
native double-click expansion. Obsolete native CSS/DOM observers and popup-clearance code are removed. Complete Mol*
licensing/attribution ships outside the viewer at `/licenses/molstar.txt` and in
[third-party notices](THIRD_PARTY_NOTICES.md).

**Scope and follow-up.** Native screenshot/settings entry points deliberately
disappear. Application-owned image export is separately tracked in
[#128](https://github.com/ManuelSe/Neistra/issues/128). Automatic parity with every
native function is rejected; no new hover-information overlay, advanced renderer,
fullscreen/XR/animation panel or snapshot format is introduced. Detached
presentation #97, warning inspection #98 and pinned renderer-patch maintenance
#107 remain independent. No essential approved outcome is deferred.

**Persisted data, migration and compatibility.** Patch 0.26.2 follows the previously
unreleased 0.26.1 source version and prior stable v0.26.0. The correction
changes presentation ownership, not supported scientific capabilities or public
contracts. All five authoritative versions agree. No dependency upgrade, new
migration, HTTP/job/plugin or scientific-model change: Alembic 0014,
project/viewer/archive 2 and normalized/selection/component 1 remain. Original
uploads, molecular data, history, selections, scenes, surfaces and jobs retain
existing contracts. Archives retain current state; Undo history remains in the
managed store. Rollback uses compatible matching application components and
a complete managed-store backup; no data stripping or schema downgrade is needed.
Actual tagged v0.26.0/final 0.26.2 producer/readers pass both directions on the
clean candidate and exact merged master.

**Inherited unreleased changes.** This release also includes PR #126's carbon-first
coloring and application-runtime mode memory, plus D-148's portable correctness
profile. The original reference timing targets remain opt-in with
`NEISTRA_PERFORMANCE=1`; production scientific/resource/deadline policies remain
mandatory and unchanged. No separate v0.26.1 publication is required.

**Verification.** Both clean candidate and exact merged master pass all **20 release
commands**: **1,262 Python (zero skips), 374 frontend, 12 supervisor/policy and 352
browser tests / 62 exactly unchanged exclusions**, zero failures/flakes/retries.
All 595 source identities match and lossless log hashes verify. Frozen installs,
migration, static/build, actual tagged readers, versions/dependencies/schemas and
shipped-license audits pass. C1/C2 and final gates cover exact state/original/camera
invariants, real task/toast suppression, all annotation kinds, both themes/layouts,
native picking/surfaces/movement and actual 100%/200% zoom. Fail-first regressions
cover nested teardown ordering and actual projection jitter. Earlier diagnostics
remain retained in the [feature plan/evidence](plans/issue-96-application-owned-viewer.md).
Complete local diff review is self-review; Codex was requested but returned no
external review. No independent approval is claimed. The remote annotated tag and
stable release verify; the anonymous qualification ZIP download passes SHA-256,
CRC and all 1,303 internal file hashes. ZIP SHA-256: `6ae3fc4558626a4272c1afed402f6fd7170ce3fcb48964928420fab40d99cf76`.

**Known limitations.** Existing scientific interpretation, annotation placement/
overlap, supported browser/rendering and capacity limits remain. These checks
preserve annotation rendering; they do not add label collision avoidance.
Portable qualification does not claim strict reference-host throughput.

## 0.26.1 — Included in 0.26.2 — Carbon-first coloring and portable test gates

[PR #126](https://github.com/ManuelSe/Neistra/pull/126) addresses issue #58.
**Carbon only** is selected when the application mounts. Explicit mode choices
are remembered immediately across palette/selection/project changes and responsive
remounts, then reset on reload. All atoms, custom colors, reset, rendering and
undo/redo retain existing behavior. The mode stays transient App state.

The user-approved D-148 amendment separates portable correctness from reference-
host timing: default tests execute every workflow and retain measurements, while
NEISTRA_PERFORMANCE=1 enforces original latency targets. Invalid profiles and
invalid measurements fail. Scientific/state/resource/request/DOM/memory assertions
remain mandatory. Test readiness has generous finite waits; the memory fixture
has an independent test-only deadline. Production limits and chemistry are unchanged.

Qualification: 1,261 Python (zero skips), 370 frontend, 12 supervisor/policy and both
actual v0.26.0/current readers pass, alongside frozen installs, migration,
lint/type/build and version checks. Browser coverage is 348 unique passes with 62
documented exclusions. The full command had one external-reload interruption;
the exact unchanged-source replay passes. Both attempts and the trace are retained.
Power samples show battery use followed by AC charging; a wholly battery-powered
full run and strict reference-host throughput are not claimed.

Patch increment from 0.26.0. All five authoritative versions agree. No dependency,
API/job/plugin, scientific-model, persisted-schema or migration change. Alembic 0014
and existing schema versions remain. No original issue requirement is deferred,
simplified or rejected. See the [plan](plans/issue-58-carbon-only-session-default.md)
and [evidence](assets/portable-test-gates/README.md). No tag/release is published
by this merge/cleanup work; the PR tracks remote integration.

## 0.26.0 - 2026-10-28 - Workspace protein sequences

**Release status:** stable [v0.26.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.26.0),
normally merged in [PR #124](https://github.com/ManuelSe/Neistra/pull/124). Exact
qualified runtime: `582617139527cf22dd7ec9514632b121a628959a`.

**Highlights.** [Issue #95](https://github.com/ManuelSe/Neistra/issues/95) docks
observed protein sequences below the 3D canvas. All displayed protein chains have
stacked, horizontally scrolling rows with source numbering/insertion codes,
identifiable nonstandard names and complete observed chain context. Collapse and
hide remain independent from Properties / History / Jobs; the toolbar restores
hidden sequences. There is no single-chain selector or duplicate Inspector tab.

**Interactions and accessibility.** Residue buttons reuse complete canonical
membership, shared fixed anchors and Alt/Ctrl/Cmd/Shift precedence in every picking
mode. Full/partial coverage follows Viewer and Components without moving camera,
changing visibility/picking mode or automatically scrolling. Keyboard arrows,
Home/End and Enter/Space work with bounded horizontal/vertical windows. Native
focus tooltips, non-color partial cues, safe preferences and owned responsive
scroll/focus retain browsing context. C3 review fixes outside-focus reclamation
when a previously focused residue disappears, supplies an owned header fallback
when the final chain disappears, and isolates cached-project viewport restoration.

**Scope decisions.** Explicit user guidance replaces the issue's active-chain
selector with all displayed chains and narrows this replacement to protein-only.
Nonprotein access remains in Components/existing tools. Optional selection-driven
automatic reveal is omitted to keep browsing stable. Alignment, missing-sequence
reconstruction, sequence editing/export, secondary-structure annotation and a
height resize handle remain outside this delivery. No new follow-up issue is
needed. Existing scientific/classification and renderer limitations remain.

**Data, migrations and compatibility.** All five authoritative versions advance
from 0.25.0 to 0.26.0, a stable minor for the independently available sequence
workspace. No dependency upgrade, database migration, molecular/schema rewrite,
HTTP/job/plugin or scientific-model change: Alembic0014, project/viewer/archive2
and normalized/selection/component1 remain. Originals and molecular history retain
their contracts. Only presentation enters optional browser storage; scroll/focus
and range starts do not enter durable projects or archives. Archives retain
current state, not portable Undo history. Actual tagged
0.25.0↔final 0.26.0 producer/reader processes pass both ways. Rollback uses matching
0.25.0 client/API and a backed-up complete managed directory, with no schema
downgrade; old clients ignore the added presentation preference.

**Verification and performance.** C1/C2 and C3 review gates are retained in the
[approved plan](plans/issue-95-workspace-sequence-viewer.md). C2 passes 366 frontend,
36 native browser and one actual100%/200%zoom case, with three existing mobile
layout exclusions and no failures/flakes/retries. C3 final review passes 370 frontend
and six native cases, with fail-first focus and project-viewport regressions. Both themes,320px,
keyboard/scroll/remount, partial/range selection, visibility/isolation/Undo,
independent collapse/hide and renderer/project/camera/request invariants pass.
Displayed 10,000-residue/30,000-atom navigation takes2033/1893ms desktop/mobile,
longest384/315ms, mounted 20/15 within 29/24 bounds, zero repeated reads, property
table unmounted. This is synthetic navigation evidence, not chemistry throughput.
The clean [final candidate 80720fe](assets/workspace-sequence-viewer/c3-candidate4-gate.json)
passes all 20 release commands: **1250 Python,370 frontend,8 supervisor,343 browser**,
61 exactly unchanged preceding-release exclusions, zero failures/flakes/retries/
Python or required native scientific skips. Both actual tagged 0.25.0↔final 0.26.0
reader directions and all 583 source/log identities verify. Final displayed
sequence navigation 2050/2162ms desktop/mobile, longest 281/383ms, bounded 20/15 tiles
and zero repeated reads passes original limits with the property table unmounted.
All existing native budgets also pass. The native protein canvas test waits for
asynchronous topology redraw using its identical 16-point sum >0 and original
5000ms expect timeout. Full-diff review is implementer self-review, not independent.
Initial failed/interrupted attempts remain diagnostic; no assertion/fixture/budget
or host setting is relaxed. The [exact merged-master gate](assets/workspace-sequence-viewer/c4-merged1-gate.json)
repeats all 20 commands/counts, actual readers and source/log integrity. Merged
sequence navigation 2071/2095ms, longest 332/386ms, bounded 20/15 tiles, zero refetches
passes. Native cold small/pocket/18k 0.949/2.114/3.879s, frame 664.5ms, Cancel 58.1ms
meet unchanged budgets. Candidate/master retain all 583 source identities, digest
56b62d3de68322e9afb8dafe856fb31d2cd8dc88bb98464a6cc4658d2b72702b.

**Limits and follow-up.** Observed sequence is not complete biological sequence,
alignment, preparation or a chemical-validity claim. Unknown identities remain
warned; no missing residues are invented. No new follow-up is created.

**Publication.** [Audit](assets/workspace-sequence-viewer/c4-publication.json)
verifies the annotated exact tag, stable latest release/full notes, anonymous
public verification ZIP SHA256 d691523ba1305b97bbc57080795b2e2f16101994bc9cec14c1292c0ad3c3cdc2,
CRC/all 6,306 internal hashes and the exact
[issue reply](https://github.com/ManuelSe/Neistra/issues/95#issuecomment-6473416179).
Final publication documentation integration and delayed ref/worktree cleanup
receipts are maintained at that reply; the runtime tag remains fixed.

## 0.25.0 - 2026-10-23 - Protein residue browsing and shared ranges

Stable minor for [issue #94](https://github.com/ManuelSe/Neistra/issues/94), delivered
through [PR #121](https://github.com/ManuelSe/Neistra/pull/121) and
[publication-helper correction #122](https://github.com/ManuelSe/Neistra/pull/122),
published as [v0.25.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.25.0).
Exact verified runtime: `2adeaac973a6047ee537fd8c639f3b3e18d216b0`. The
[approved contract](plans/issue-94-protein-residue-hierarchy.md) governs scope.

**Highlights.** Expand existing protein-chain components directly into compact
observed-residue lists. Source numbering/gaps, insertion codes, nonstandard names
and separate chain instances retain their identity and normalized order.
Disclosures browse independently of selection. Components, Sequence and eligible
viewer picks share one fixed residue-range anchor. Plain activation replaces,
Ctrl/Cmd completes partial or removes complete operands, Shift adds inclusive
same-entry/component/chain ranges, Alt subtracts. Boundary mismatch adds the
ordinary target. Panels select complete observed membership in every picking
mode, including hidden/alternate sites, without camera/visibility/mode changes.
Full/partial feedback, keyboard parents, focus/scroll, 32 px fine / 44 px coarse
controls, both themes, 320 px and real 100%/200% browser zoom pass.

**Fixes.** Exact-identity indexes remove measured quadratic summary,
reference-reconciliation and closed Edit eligibility scans with unchanged policy.
Current-context guards reject retired visits/artifacts. The release journey uses
the intentional contextual residue name. Publication helpers use current-issue
notes/receipt paths and actual reader-worktree checks. Results postprocessing
restores the actual preceding-release baseline filename using byte-exact qualified
C3 source; provenance/source are retained and this documentation audit persists
the correction. No gate/result/fixture/limit or runtime/test byte is changed.

**Persisted data, migrations and compatibility.** All five versions advance to
0.25.0. No dependency upgrade, schema, migration, HTTP/job/plugin or scientific-model
change: Alembic 0014, project/viewer/archive 2 and normalized/selection/component 1
remain. Originals stay byte-identical. Canonical references, all conformers,
selections/scenes/surfaces/settings/jobs, Undo/Redo and archive remapping survive
actual tagged 0.24.1 ↔ final 0.25.0 readers both ways. Expansion/anchors remain
transient. Portable archives retain current state, not Undo history. Older clients
retain data; new browsing needs the current client. Rollback uses matching 0.24.1
client/API with retained managed data and no schema downgrade.

**Verification.** Both clean candidate and exact merged master pass all 20 release
commands: **1,249 Python, 349 frontend, 8 supervisor and 331 browser tests**, 61
documented layout/timing exclusions, zero failures/flakes/retries/Python or required
native scientific skips. Frozen installs, fresh 0014, static/type/build, actual
readers and version/dependency/harness checks pass. All 571 source identities and
lossless log hashes match, digest
`1a8d90cfcac3270dd8592868158cfbfbcd0c60285e5191b0b7bd9971d3a06198`.
Earlier failing/interrupted runs remain diagnostic; no exception is used. All 249/
251 full-run power samples report AC online after user connection. Local full-diff
review is implementer self-review; Codex requests return no review and no required
approval/check/protection is bypassed.

**Performance and scientific limits.** Merged 10,000-residue/30,000-atom navigation
ranges take 604.4/586.3 ms desktop/mobile, longest tasks 199/185 ms, 13/22 rows within
24/33 bounds and zero repeated reads. The loaded entry is hidden and the property
table unmounted; this does not qualify general full-table scalability or chemistry.
Standard 1STP interactions 3,763 ms / longest 642 ms / zero refetches, native cold small/
pocket/18k paint 0.874/2.076/3.597 s, first frame 709.3 ms and Cancel 53.6 ms pass original
budgets. Missing residues/atoms and orphan membership are not inferred. Existing
classification, chemistry, preparation and convergence limitations remain; no
physical model is added.

**Scope decisions and follow-up.** Existing chain-instance components expand
directly; the additional chain level is rejected because it duplicates source
information. Sequence keeps its current location with shared behavior/labels/
coverage; horizontal layout, chain selector and relocation remain with existing
[#95](https://github.com/ManuelSe/Neistra/issues/95). No duplicate follow-up or
essential approved-scope deferral is needed. Stable minor SemVer reflects added
functionality with compatible public/data contracts; patch, major and prerelease
increments do not fit.

**Publication.** [Audit](assets/protein-residue-hierarchy/c4-publication.json)
verifies annotated tag, stable latest release/full notes, downloaded public ZIP
SHA256 `3e133ff2e6f008a7ee46a7e309ba81f9e269ef5453b32421cef63cad33b7a8fa`,
CRC and all 5,961 internal hashes, and the exact
[issue close-out](https://github.com/ManuelSe/Neistra/issues/94#issuecomment-6371430529).
Final documentation integration and delayed cleanup are appended there after
verification; the qualified runtime tag stays fixed.

## 0.24.1 - 2026-10-22 - Compact molecular toolbar

Stable patch for [issue #93](https://github.com/ManuelSe/Neistra/issues/93), delivered through [PR#117](https://github.com/ManuelSe/Neistra/pull/117) [focus correction PR#118](https://github.com/ManuelSe/Neistra/pull/118) and [qualification PR#119](https://github.com/ManuelSe/Neistra/pull/119). Exact verified master: `d9bc489a0378b94d20fddae05588e2769b258caf`. The [approved contract](https://github.com/ManuelSe/Neistra/blob/d9bc489a0378b94d20fddae05588e2769b258caf/docs/plans/issue-93-compact-modeling-toolbar.md) governs scope.

**Toolbar and setup.** Transform, Edit, and Minimize share one compact frame below
selection controls, equal 32 px desktop / 44 px coarse or narrow targets and 16 px icons.
The separate Quick settings and Advanced AMBER launcher is removed. Focus/hover
hints, keyboard/touch access, both themes and active transformation controls remain.
Click Minimize to open quick setup without calculating; explicit Run and Advanced
AMBER remain inside it. Clicking during a run reveals that same captured session,
including while publication is pending, without submitting another calculation.

**Quiet Ctrl+M.** The shortcut executes existing default quick minimization without
opening its panel or stealing focus. Usable output still publishes once as one
Undo/Redo coordinate edit. Session observation/publication follows App ownership,
independent of panel visibility and responsive viewer remounts. No extra shortcut
progress, Cancel, or results display is added. Jobs → Inspect minimization remains
an explicit report path and never rearms automatic publication. Errors/scientific
warnings retain existing notices; ordinary no-op and external cancellation do not
add notices. Failed observation disarms publication and requests cancellation of
remaining owned work. Closing an explicitly opened active panel retains its existing
cancellation behavior; leaving the owning client disarms automatic publication.

**Release-test reliability.** Real notification expiry is measured from recorded DOM appearance, retaining the ≥10 s lifetime assertion and original 13.5 s total wait. The native test observer recognizes ESRCH as process exit alongside ENOENT. Production notice/worker behavior and every scientific/performance limit are unchanged; no qualification exception is used.

**Compatibility and migration.** All five versions advance together to 0.24.1.
Backend changes are application-version metadata only. No dependency upgrade,
HTTP/job/plugin contract, data rewrite or migration: Alembic 0014,
project/viewer/archive schemas 2 and normalized/selection schemas 1 remain. Originals, chemistry,
fixed/inactive coordinates and atomic history retain their existing contracts.
Matching client/API and complete managed-directory backups remain appropriate for
rollback; native archives retain current state, not portable Undo history.

**Verification.** Both final candidate and exact merged master pass all 20 release commands: **1,248 Python, 331 frontend, 8 supervisor and 322 browser tests**, with 60 unchanged documented layout/timing exclusions, zero failures/flakes/retries/Python or native scientific skips. Frozen installs, fresh Alembic 0014, Ruff/mypy/ESLint/TypeScript, full native Playwright, production build and actual final0.24.1/tagged0.24.0 readers in both directions pass. Rich canonical records, all conformers, history, originals, settings, jobs, surfaces, selections, scenes, counters and archives retain compatibility. All 568 runtime/test/tool/patch/lock identities match candidate and merged master (digest `6523643a55d4da81df3c41001746d4b6aac5eed89d97cfc9ed80778e4de04dc3`); lossless log hashes verify.

Merged cold small/pocket/18k canonical native paint **0.945/2.059/3.425s**, first actual frame **580.6ms**, explicit Cancel **59.5ms**. Original 2/5/5 s, 1 s, 500 ms and <750 ms long-task limits remain. Quiet command acceptance is a separate observation from former panel-render feedback; no speedup comparison is claimed. Native environment and power samples are retained without host-setting changes. Earlier interrupted/red attempts are diagnostic only. Local full-diff self-review addressed read-failure retirement and focus handoff. Codex request/review status is recorded in the premerge audit; no protection, required check or approval was bypassed.

**Scientific limits and scope.** This presentation/lifecycle correction adds no
physical model or scientific capability. Existing approximate-repair, chemistry,
preparation and convergence limitations remain; local improvement does not certify
a binding pose. The original request to preserve every launcher behavior is
superseded by the explicitly approved setup/shortcut distinction. Optional extra
progress UI is omitted at the user's request. No core requirement is deferred and
no new follow-up issue is needed. Separate [identity #83](https://github.com/ManuelSe/Neistra/issues/83), [renderer maintenance #107](https://github.com/ManuelSe/Neistra/issues/107)
and [broader chemistry #114](https://github.com/ManuelSe/Neistra/issues/114) work remains outside this patch. Patch SemVer reflects
corrected access/presentation with compatible public/data contracts; minor, major
and prerelease increments do not fit this scope.


[Publication audit](assets/compact-modeling-toolbar/c4-publication.json) verifies
the annotated runtime tag, public bundle and [issue close-out](https://github.com/ManuelSe/Neistra/issues/93#issuecomment-6349961393);
final documentation integration/ref cleanup follows there after verification.

## 0.24.0 - 2026-10-22 - Automatic hydrogen editing

Published stable [v0.24.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.24.0) from exact verified runtime
`afea0f19efc4cdfb7d1ee497df4a670a1e73a14c` via [PR#115](https://github.com/ManuelSe/Neistra/pull/115).
[Publication audit](assets/automatic-hydrogen-editing/c6-publication.json) verifies
the annotated tag, public bundle and [issue close-out](https://github.com/ManuelSe/Neistra/issues/92#issuecomment-6338552997); final documentation
integration/ref cleanup follows there after verification.

**Automatic editing and compact controls.** Ordinary atom, fragment, element,
charge and bond edits maintain supported changed/new heavy sites and immediate
canonical neighbors. Heavy deletion includes canonically attached terminal H,
including hidden H. Explicit H deletion is not immediately refilled and does not
infer deprotonation. Unsupported maintenance keeps the requested direct draft with
diagnostics. The UI has no hydrogen policy, completion/count/geometry/orientation
controls or Build H launcher. Create/break icons, bounded order −/+, an aromatic
toggle, current-order indication and secondary Advanced controls preserve direct
unknown/invalid draft editing. Optional bond preview remains. Focus tooltips,
keyboard ownership,44px touch controls, both themes,320px and actual200%zoom are
covered by checkpoint evidence.

**One-click +H.** One selected heavy atom receives exactly one explicit H per
click, with automatic placement and any qualified parent-charge transition in one
Undo/Redo action. Finite C/N/O/S rules include NH3→NH4+, H2O→H3O+, thiolate→thiol
and ordinary symmetric sulfide→sulfonium. Saturated carbon and unsupported further
O/S/N additions refuse without partial state or consumed identity. Every conformer
must succeed with consistent supported stereo, and the parent stays selected.
Mirrored/disagreeing configurations or incomplete stereo assessment refuse before
publication. RDKit acceptance alone is not admission.

**Scientific limits.** Local ideal geometry is unoptimized; neither automatic
maintenance nor +H predicts pKa, physiological protonation, tautomers or favorable
energy. Unknown/protected isotope/radical identity, unsupported chemistry and
undetermined stereo retain/refuse according to the operation contract. Charge
transitions require ordinary nonaromatic, nonconjugated single-bond surroundings;
sulfur is bounded single-bond chemistry. Missing/display-only connectivity does
not authorize cascades, and bridging/global orphan cleanup is not inferred.
Historic archives may retain data without sufficient identity for new +H authoring.

**Appearance and persistence.** Attached additions inherit their heavy attachment
atom's explicit representation/color memberships; new H use actual parent ancestry.
Element tokens remain dynamic element colors. Inheritance and deleted-reference
pruning publish atomically with molecular history. Visibility, isolation, local H
preferences, independent surfaces and named selections retain their owners; named
scenes remain snapshots. Original uploads, unrelated/heavy coordinates, conformers,
monotonic identities, exact Undo/Redo and native archives are retained.

**API, migration and rollback.** Stable minor0.24.0 adds explicit automatic policy
and `hydrogens.add_one` on existing routes. Omitted/preserve, additive
complete_if_possible, bond reconcile_if_possible and legacy count/completion HTTP
operations retain their meanings. New authoring needs matching client/API. No
new dependency, Alembic revision or persisted-schema change: head0014,
project/viewer/archive2, normalized/selection1. Keep complete managed-data backups;
existing downgrade guards remain. Native archives retain current state and omit
portable Undo history. SemVer is minor because this adds public scientific/API
and visible editing capability while retaining old request/data contracts; patch,
major and prerelease increments do not fit this qualified scope.

**Verification.** Both final candidate3 and exact merged master pass all20 complete release commands:
1247 Python,321 frontend,8 supervisor,306 browser/60 unchanged documented layout/
timing exclusions, zero failures/flakes/retries/native scientific skips. Actual
0.23.0/final0.24.0 readers retain six new cases forward and a rich three-entry
project reverse. All567 source/test/patch/lock identities and lossless logs verify.
Candidate cold small/pocket/18k native Apply0.980/2.170/3.672s, first actual frame722ms
and Cancel49.8ms; merged master0.928/2.440/3.499s, frame685ms and Cancel51.7ms.
Existing budgets pass unchanged. The merged gate began on AC and later continued
on battery; exact machine/profile/power samples are retained.
Exact merged-master and public publication verification pass. See the
[approved plan](plans/issue-92-automatic-hydrogen-editing.md) and
[verification](VERIFICATION.md). No release qualification is inferred from preflight.

**Scope and follow-up.** The issue was narrowed to bounded local maintenance and
finite +H admission within existing transactions. Permanent user-H locks,
renderer-derived molecule-wide styling, global inferred orphan cleanup and
replacement of legacy API meanings were rejected. Broader aromatic/resonance,
conjugated, hypervalent or other-element chemistry is tracked in
[#114](https://github.com/ManuelSe/Neistra/issues/114). Isotope/radical authoring
[#83](https://github.com/ManuelSe/Neistra/issues/83), chemistry assignment
[#52](https://github.com/ManuelSe/Neistra/issues/52) and broader building
[#71](https://github.com/ManuelSe/Neistra/issues/71) remain separate. This release
implements the approved outcome, not every speculative request in the issue.

## 0.23.0 - 2026-10-21 - Quick selection and pocket relaxation

Published stable [v0.23.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.23.0).
[Publication audit](assets/quick-minimization/c6-publication.json) verifies the tag,
public bundle and issue close-out. Final docs/ref cleanup follows at the linked reply.

Ctrl+M and the lightning action now perform quick local relaxation of selected atoms, including a bound ligand inside a fixed binding pocket. Selected atoms and attached terminal H move by default; exact-selection settings and explicitly selected residues allow partial-structure and flexible-site work. A usable result applies once as one coordinate-only Undo/Redo edit. Empty selections refuse.

The local model uses native MMFF94 bonded and interfragment nonbonded forces, bounded residue/ring/bonded context, temporary protein states/H/peptide caps and guarded neighborhood extension. Bounded chemistry interpretation supports incomplete drafts. UFF or approximate geometry repair reports its assumptions and omitted physics explicitly; geometric penalties are not physical energies or binding scores. Fixed rows, inactive conformers, canonical chemistry and original uploads remain exact. Reports, complete temporary models and provenance remain inspectable in Jobs.

Quick engine1.0.2 corrects reversed repair torsions, native angular-unit scaling and inconsistent substituted small-ring targets. Independent bonded/planar geometry checks reject lower-objective collapsed or severely folded output. Native component projection retains moving forces and energy changes while omitting fixed-only work; details state when captured geometry is energy zero. Earlier quick reports without both validation proofs remain inspectable and require recalculation before Apply. Private-history replay is summarized without distributing project data.

Fixed environments may stop after at least25 accepted steps when three consecutive selected-coordinate changes are below0.01Å and geometry checks pass. This is explicitly a warned improvement unless the independent force threshold is met. Fully selected isolated molecules retain their existing stopping behavior. Saturated rings may pucker, and partial selections never broaden automatically to fix a distorted ring. Ligands linked to unsupported coordination/cofactor/protein groups can still use approximate repair without native electrostatics for that group; no qualified metal physics is claimed.

Cancel immediately clears preview and disarms late publication. Preview uses genuine accepted native steps. Reload, historical jobs and archived proposals never rearm automatic Apply. Stale sources, changed local context, locks, invalid stereo/mapping/coordinates and new severe overlaps block publication. Prepared AMBER remains available under Advanced with its existing APIs, preparation requirements and explicit acceptance workflow.

Native reference results (AC connected, existing power profile unchanged): candidate cold small/pocket/18k Apply 0.889/2.466/3.470s, first actual frame 686ms, Cancel 52ms. exact merged master cold small/pocket/18k Apply 1.159/2.184/3.628s, first actual frame 629ms, Cancel 49ms. Feedback, first-frame and Cancel limits retain the approved thresholds. These are measured reference results, not universal latency or success guarantees. Optimization has a15s cooperative budget,30s worker deadline and4GiB sampled resident-memory budget; limits are2000 moving canonical atoms,20000 local atoms including helpers and100 entries. Local improvement does not establish force convergence or certify a binding pose. Unsupported metal coordination is not invented.

Both the frozen candidate and exact merged master pass all20 release commands: **1,166 Python,313 frontend,8 supervisor and298 browser tests**, with60 documented browser layout/timing exclusions, zero failures/flakes/retries and no Python/native scientific skips. Frozen installs, fresh Alembic0014, Ruff/mypy/ESLint/TypeScript, production build, actual100–200%zoom/accessibility, supplied-file desktop/mobile Apply/Undo/Redo/reload, retained AMBER and native performance checks pass. Actual tagged0.22.1 and current readers pass both directions, four cases each. All553 runtime/test/lock identities match; compressed logs verify. Earlier failed/interrupted diagnostic runs remain labeled separately.

Compatibility: additive minor0.23.0 in all five authoritative version sources; no dependency upgrade, new database migration or normalized/project/viewer/archive schema change. Existing canonical data, conformers, generic atomic history, jobs/models/artifacts, originals, allocator floors and archives survive both reader directions. Rollback to0.22.1 needs no conversion; quick jobs remain generic historical data, and quick authoring requires the new client/API. Restart the qualified runtime against the existing managed data as usual.

Implemented scope follows the [approved plan](https://github.com/ManuelSe/Neistra/blob/6536e2a3140d0b8b112562ffec580d37830bc217/docs/plans/issue-110-quick-minimization.md) and [user guide](https://github.com/ManuelSe/Neistra/blob/6536e2a3140d0b8b112562ffec580d37830bc217/docs/MINIMIZATION.md). Deliberate simplification: bounded local models within the existing worker/plugin architecture, with reported temporary assumptions, fresh-process isolation and no persistent quick parameter cache. Deferred: docking/global search, missing-heavy/loop completion, canonical protonation edits, qualified covalent adducts and new solvent simulations. #83/#86/#52/#101/#102/#92 remain separate. Rejected: implicit whole-scene minimization, fabricated frames, silent incomplete force coverage, canonical chemistry rewrites and automatic publication of hard failures.

[Issue#110](https://github.com/ManuelSe/Neistra/issues/110) · [Implementation PR#111](https://github.com/ManuelSe/Neistra/pull/111) · [Pocket correction PR#112](https://github.com/ManuelSe/Neistra/pull/112). Full diff review was local self-review; no independent review claimed and no required protection/review/check bypassed. Annotated tag points to exact verified merged master`6536e2a3140d0b8b112562ffec580d37830bc217`. The attached verification ZIP includes that source tree, candidate and merged evidence, actual-reader datasets, qualifier scripts and an internal SHA256 manifest.


## 0.22.1 - 2026-10-20 - Picking-mode hover previews

Published stable [v0.22.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.22.1) in
[PR#108](https://github.com/ManuelSe/Neistra/pull/108), under the
[approved issue91 plan](plans/issue-91-selection-mode-hover.md). Annotated on exact
verified master9fd618573dd3c0d7da3c5bea358070950a784a23. [Publication](assets/selection-mode-hover/c3-publication.json)
verifies full notes and public qualification ZIP SHA256/CRC/internal hashes.
Stable patch corrects existing picking behavior without new public/scientific
capability or persisted incompatibility.

### Fixed behavior

Hover now previews the active Atom, Residue, Chain or Structure target. Protein
residues include backbone and side chains; assigned individual nonpolymer
components use complete existing membership in Residue mode. Ordinary clicks
share that resolver. Preview changes/clears with target, mode, empty space, exit
and scene/tool ownership; persistent selection, camera, visibility and originals
remain unchanged. Native surface objects keep independent activation.
Camera publications ignore native projection-jitter duplicates, avoiding
application React/store updates from stationary hover.

### Picking details and limitations

A direct Atom hit previews one atom; bond hits retain existing endpoint semantics.
Hover previews the entity, not modifier-driven toggle/subtract/range outcomes.
Canonical classification defines residue/component boundaries; ambiguous and
unsupported targets retain native fallback. There is no molecule reconstruction,
connectivity/protonation inference or chemistry change. Hidden existing members
remain hidden; supplementary desktop hover adds no touch or keyboard prerequisite.
Existing panel/keyboard selection paths remain. See [guide](SELECTION_GESTURES.md).

### API/data compatibility and migrations

All five authoritative application versions advance from0.22.0 to0.22.1. No HTTP,
job/plugin or public viewer API changes, dependency upgrades, durable hover field,
schema or migration. Alembic0014, project/viewer/archive2 and normalized/selection1
remain. Reload/restart the previous qualified runtime to roll back; no conversion
or data stripping is needed, and its earlier hover behavior returns. Keep a full
managed-data backup for ordinary rollback safety. Actual tagged0.22.0/final0.22.1
producer/reader qualification passes both directions on candidate and exact master.

The locked Mol*5.11.0 package patch (D-125) fixes a pending-readback click
regression exposed during review. It finishes native GPU reads before synchronous
click resolution; no guessed target, replay or longer readiness delay is used.
Both distributed module variants are patched; ready buffers avoid extra reads.

### Verification

[Clean candidate667e7a8](assets/selection-mode-hover/c3-final-candidate-gate.json)
passes all16 commands:1,108 Python,305 frontend,8 supervisor,285 browser with55
intentional layout/timing exclusions, zero failures/flakes/retries/native scientific
skips. All480 source/patch/lock identities and16 lossless logs verify. Actual
tagged0.22↔final0.22.1 readers pass both directions. Pinned1STP:915ms import/viewer,
4039ms interactions,669ms longest task, zero repeated normalized reads. Unchanged
native18k minimization/100k surface, movement/surface, accessibility, actual100–200%
zoom and complete application journey gates pass.

Exact native marker sets, selection overlap/restoration, zero extra selection/camera
publications, lifecycle/blur/remount and both-theme screenshots qualify the fix.
[Full-diff review](assets/selection-mode-hover/c3-review.md) is local self-review;
all consequential findings are fixed. Earlier diagnostics are retained separately.
Exact merged-master gate repeats all16 commands/counts with identical480 source/
patch/lock identities. Merged1STP import751ms/interactions4100ms/longest673ms/
zero repeated reads meets unchanged budgets. [Issue close-out](https://github.com/ManuelSe/Neistra/issues/91#issuecomment-6302369833)
records final documentation/ref cleanup audit; published runtime tag stays fixed. Existing lazy Mol*
bundle and Alembic deprecation advisories remain; no speedup claim is made.

### Follow-up work

Modifier-outcome previews are deliberately deferred by confirmed product scope;
no speculative follow-up is opened. Configurable profiles/colors are optional
and omitted. Granularity synchronization alone was rejected as insufficient;
geometry-based molecule inference was rejected for scientific/ownership reasons.
Renderer patch maintenance/removal is tracked in
[#107](https://github.com/ManuelSe/Neistra/issues/107); the click fix is complete
in this release. Hierarchy [#94](https://github.com/ManuelSe/Neistra/issues/94) and sequence
[#95](https://github.com/ManuelSe/Neistra/issues/95) remain separate.

## 0.22.0 - 2026-10-20 - Molecular selection gestures

Published stable [v0.22.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.22.0)
in [PR#105](https://github.com/ManuelSe/Neistra/pull/105), under the
[approved issue90 plan](plans/issue-90-selection-gestures.md). Annotated on exact
verified master28d3a9bb59c6e786e0586ae589f0e0ebfee7678a.
[Publication](assets/selection-gestures/c4-publication.json) verifies public notes
and downloaded ZIP SHA256/CRC/260 manifest hashes.

### Selection improvements

Ctrl/Cmd toggles complete operands across the viewer, project browser, groups,
components/categories and existing Sequence tab. Partial operands become complete;
unrelated atoms remain selected. Atom-mode unmodified double-click expands to one
protein residue or assigned individual nonpolymer component, including hidden atoms.
Viewer Shift-picks add inclusive protein-residue intervals in normalized source
order from a fixed application-owned anchor, including numbering gaps/insertion
codes. Responsive remounts preserve valid anchors; reload/ownership changes clear them.

### Changed gestures

Ctrl/Cmd now removes a fully selected operand instead of only adding. Alt subtracts,
Ctrl/Cmd wins over Shift, and plain clicks still replace. Explicit add/subtract and
camera/movement behavior remain. Native double-click is an additional shortcut;
existing panels and picking modes remain available. See [user guide](SELECTION_GESTURES.md).

### Scientific limits

Existing canonical residue/component classification defines boundaries. No proximity
inference, missing-residue reconstruction or selection-time chemistry is introduced.
Unsupported/ambiguous polymers retain ordinary picks; ranges require one entry,
protein component and chain. Hidden existing H are included without revealing or
creating atoms. Selection does not modify coordinates or original uploads.

### API, data and compatibility

All five application versions advance together to0.22.0. No new HTTP API, durable
field, dependency upgrade or migration. Alembic0014, project/viewer/archive2 and
normalized/selection1 remain. Named selections/scenes store ordinary canonical
references; gesture anchors remain transient. Actual tagged0.21.0 readers retain
final0.22 data/history/jobs/archives and current readers accept0.21 archives in both
complete candidate and exact-master gates. Old readers do not acquire gesture
authoring. No issue-specific
rollback conversion is needed; back up managed data before application rollback.

### Verification and accessibility

Checkpoint tests cover exact references, whole/partial toggles, native double-click,
fixed ranges, ownership, camera/movement, both themes/layouts and named selection
reload. [Clean candidate qualification](assets/selection-gestures/c4-candidate-gate.json)
passes1,107 Python,290 frontend,8 supervisor and282 browser /52 existing exclusions,
zero failures/flakes/retries/native scientific skips. Frozen/fresh0014/static/build/
version/diff pass; source hashes unchanged. Actual tagged0.21/final0.22 readers pass
both directions. Pinned1STP import1154ms, interaction3861ms, longest task652ms,
zero repeated normalized reads; unchanged performance budgets, both-theme axe and
actual200%zoom pass. [Exact merged-master gate](assets/selection-gestures/c4-merged-gate.json)
repeats every command/count with identical472 source hashes; both actual-reader
directions pass. Merged1STP import699ms, interactions4473ms, longest655ms, zero repeat
reads. [Issue close-out](https://github.com/ManuelSe/Neistra/issues/90#issuecomment-6295653182)
links final documentation integration/branch cleanup; published runtime tag stays fixed.

### Deferred requests and follow-up

Hover redesign remains[#91](https://github.com/ManuelSe/Neistra/issues/91);
component residue navigation/shared ranges remain[#94](https://github.com/ManuelSe/Neistra/issues/94);
a new docked sequence viewer remains[#95](https://github.com/ManuelSe/Neistra/issues/95).
Dedicated double-tap/profiles are omitted. Geometry-based molecule discovery,
persisted anchors, viewer-owned selection and new backend/framework/schema are
rejected because existing canonical/application infrastructure is sufficient.
No duplicate follow-up issue is created. Stable minor reflects useful new public
capabilities and changed modifier behavior with unchanged wire/data contracts.

## 0.21.0 - 2026-10-20 - Interactive environment-aware minimization

Implemented under the [approved issue89 plan](plans/issue-89-interactive-minimization.md).
Published as stable [v0.21.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.21.0)
in [PR#103](https://github.com/ManuelSe/Neistra/pull/103), annotated on verified master
1024f46531a73f58c15d14b19dd86b923563176b. [Publication evidence](assets/interactive-minimization/c6-publication.json)
verifies the release/notes and public ZIP SHA256/CRC/255 internal hashes.

### Highlights

Minimize/Ctrl+M immediately captures automatic context around the complete selected
components, including hidden entries, complete nearby protein chains, supported
organics and waters. Only explicitly selected atoms move; every unselected atom,
including H, remains fixed. Advanced isolated/manual modes remain available.
Observe accepted optimizer iterates directly in native Mol* coordinates, then
explicitly accept or discard. Cancel restores canonical geometry immediately.
Acceptance creates one reversible multi-entry coordinate edit.

Interactive runs may explicitly accept a useful iteration-limited result with
finite energy/forces, meaningful objective improvement, valid mapping/fixed rows/
stereo and no newly introduced severe overlap under the disclosed0.6Å criterion.
The button acknowledges nonconvergence and shows residual gradient. Strict mode
and legacy API defaults require convergence; historical nonconverged results do
not become eligible. Abnormal/cancelled/failed/resource-limited runs cannot Apply.

### Fixes and performance

Supervised process-tree resident memory replaces minimization's virtual-address-
space ceiling; other plugin policies retain their semantics. Missing/malformed/
conflicting identity and allocation/budget failures remain distinct. Known authored
ordinary identity is recorded without erasing protected/unknown evidence. Verified
original-file recovery fills only missing legacy facts in calculation-local copies;
canonical metadata and preserved files remain unchanged.

Bounded validated caches reuse receptor, ligand and assembled parameters only when
their dependencies agree. Changed ligand AM1-BCC input geometry is reparameterized.
The candidate's three paired native samples give13.72x median compatible preparation
improvement (4.803s cold/0.350s warm), with zero warm native preparation calls. This is not a
universal end-to-end speed claim. Latest-only live delivery uses bounded transient
snapshots, GPU readiness and one active/newest pending viewer update. Timing and
scientific qualification fixtures/limitations are documented in the feature plan.

### Data, API and compatibility

No database or structural migration: Alembic0014, normalized/selection1 and
project-viewer-archive2 remain. Additive automatic submission, strict/interactive
policy, latest-frame GET and digest-bound nonconvergence acknowledgement use
calculation/report schema2 where needed; historical schema1 semantics remain.
Archives retain final inputs/parameters/reports/models/provenance, never live frames
or disposable caches. Imported proposals remain historical. Actual tagged0.20
reader qualification covers generic data/history/jobs/archives, not new interactive
authoring. Back up the complete managed data directory before runtime rollback.

### Scientific limitations and follow-up

The qualified amber-local-v1 ff14SB/GAFF1.81-AM1-BCC/TIP3P model is unchanged. Complete
explicit topology/H, supported chemistry and configured locked Linux native tools
remain required. Automatic12Å discovery is nonrecursive around complete selected
components, not a cropped shell, and refuses unsupported required context/limits.
This is local relaxation, not docking, affinity prediction, global minimization,
implicit repair/protonation or a guarantee of physiological microstates.

Production OpenFF replacement is deferred to focused experiment
[#101](https://github.com/ManuelSe/Neistra/issues/101); the
[feasibility assessment](OPENFF_FEASIBILITY.md) explains why AMBER is retained.
Fixed-only evaluation profiling motivates qualification
[#102](https://github.com/ManuelSe/Neistra/issues/102); no energy terms are removed
in this release. Changed-ligand charge reuse, automatic selection expansion,
cropped/capped context and a general calculation framework are excluded.
Adducts remain[#86](https://github.com/ManuelSe/Neistra/issues/86); editing/toolbar
redesign remain#92/#93. Large-selection viewer investigation#100 is addressed by
bounded readback, custom cue quality, duplicate suppression and GPU backpressure.

### Verification

The [clean candidate gate](assets/interactive-minimization/c6-candidate-gate.json)
at13e8b45 passes all16 commands:1,102 Python,273 frontend,8 supervisor and268
browser cases /52 intentional layout/timing exclusions, zero failures/retries/native
scientific skips. Frozen installs/fresh0014/static/build/diff pass. Actual tagged
0.20 API/core retains final0.21 automatic/warned/recovered data/history/jobs/archives
in four cases. Exact commands, unchanged source identities, lossless logs and timing
measurements are retained. [Exact merged-master qualification](assets/interactive-minimization/c6-merged-gate.json)
repeats all16 commands/counts with identical source and four actual-reader cases.
Existing Alembic/Vite/bundle advisories are disclosed in the logs.

## 0.20.0 - 2026-10-19 - Selection minimization

Published in [PR#87](https://github.com/ManuelSe/Neistra/pull/87) as stable
[v0.20.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.20.0), annotated on
verified master fe4e31e0ec8f4ece32132882a0a526c0576ea560. Implemented under the
[approved issue82 plan](plans/issue-82-selection-minimization.md).
[Publication evidence](assets/minimization/c6-publication.json) verifies remote tag,
release notes and downloaded verification bundle SHA256/CRC/312 internal hashes.

### User workflow and fixes

**Minimize selection**, the lightning icon beside Edit, opens a native nonmodal
workflow. **Ctrl+M** immediately computes an isolated relaxation for the captured
selection with up to 500 iterations. Inspect progress, the scientific report and a
nonpickable temporary preview, then explicitly **Apply coordinates**. Non-converged
results remain inspectable and cannot Apply. Cancel/Discard leaves coordinates exact;
Jobs can reopen persisted work after closing/reload.

Support whole/subset isolated molecules, ligands with explicitly chosen fixed
protein context, and ligand plus selected protein atoms/residues in the same or
separate entries. Include complete chosen chains/components, including hidden
candidates; 12 Å is discovery only. Active conformers and movable/fixed counts are
explicit. Later selection cannot retarget work. App-owned generations and immutable
artifact queries preserve ownership across project changes/responsive remounts,
including the numerical/minimization preview handoff. Jobs WebSocket disconnect and
transport-close cleanup is verified. The shared action row wraps at narrow widths
so movement controls retain their touch targets beside Minimize.

One atomic Apply updates selected rows only and creates one exact multi-entry
Undo/Redo command. Every selected/fixed dependency, digest, conformer and movable
lock is revalidated. Changed source/context requires a new calculation; unrelated
revisions may apply when exact inputs still match. Fixed locked context is allowed.
Original uploads, topology, metadata, IDs, unselected rows and inactive conformers
remain exact. No-op and retried/applied jobs create no duplicate molecular command.

### Scientific model, prerequisites and scope

The bounded `amber-local-v1` model uses ff14SB complete standard protein states,
GAFF 1.81 / AM1-BCC carbon-containing organics, and optional complete neutral TIP3P
water. Complete existing topology, explicit H, known ligand charges/orders and
ordinary identity are required. It never repairs atoms/bonds, chooses protonation,
embeds a starting conformation or silently mixes/falls back to another force field.
Known protein charge groups/valence/aromaticity, all native parameter kinds and
singular starts are validated. Unsupported/unqualified inputs refuse the whole job.

A reduced L-BFGS-B solve varies selected coordinates only, retaining all included
unselected atoms/H exactly. Completion independently checks finite energy/forces,
maximum movable gradient component ≤ 10 kJ/(mol nm), mapping and stereo. Reports
include energy, gradient, iterations/evaluations, movement, close pairs and warnings.
Isolated models use nonperiodic NoCutoff; environment uses a 12 Å nonperiodic cutoff,
10 Å LJ switch, reaction-field dielectric 78.3 and no dispersion correction. Native
boundary bonded terms, exclusions/1–4 scaling and dynamic neighbors remain intact.

This is local model relaxation, not a global/native pose certificate, binding or
solvation energy, protonation prediction, docking or guaranteed clash elimination.
TIP3P's unconstrained auxiliary H–H engine term is not a new canonical bond or a
general flexible-water accuracy claim. Prepared 1STP qualification preserves the
full 159-residue chain and 901 observed heavy rows, with disclosed offline modeled
termini/H/stereo repair and neutral CCD biotin; it does not qualify anionic biotin
or a physiological microstate. Eight translated full chains are a capacity fixture,
not a biological oligomer. See [scientific limits](SCIENTIFIC_LIMITATIONS.md).

One model replaces speculative multiple profiles. Active conformers replace batch
pairing; complete chains replace cropped/capped shells; explicit Apply excludes
non-converged application. Covalent adducts and new cross-entry covalent topology
remain [follow-up #86](https://github.com/ManuelSe/Neistra/issues/86). Unsupported
ions/metals/PTMs/crosslinks/cofactors and unqualified native carboxylate encodings
refuse. Broader catalogues, automatic repair/protonation and a universal calculation
framework remain outside this delivery; no duplicate umbrella issues were created.

### Installation, API, persisted data and compatibility

Install the [locked Linux x86-64 AmberTools environment](../tools/README.md) separately
and set `MOLWEAVE_AMBERTOOLS_PREFIX` for API and worker. No job downloads software or
parameters. Missing installation keeps normal startup/editing available and gives
visible capability diagnostics. Default registration is additive; explicit operator
allowlists/targets must include the dedicated plugin. Bounded processes, native
thread pools, cancellation, deadlines and descendant cleanup remain enforced.

Four additive capability/capture/proposal/Apply interfaces use existing generic
jobs/artifacts. Generic job submission cannot bypass server-owned capture. Archives
retain report/model/input/application provenance; imported proposals remain
historical against remapped IDs. Measurements, chemical exports and archived
molecules use applied coordinates.
Immutable proposal artifacts remain historical job data; preview display/session
state is transient. Existing legacy cleanup remains available unchanged.

No database/structural-schema migration: Alembic 0014, project/viewer/archive 2,
normalized/selection 1. Generic `entry.molecule` history retains exact Undo/Redo;
archive Undo remains nonportable. Actual tagged v0.19 retention covers originals,
all conformers, generic multi-entry history, jobs/reports/models and archive
re-export. Final 0.20 producer / actual tagged 0.19 reader repetition passes in the candidate gate.
Older runtimes retain data but do not author minimization; upgrade client/API
together. Back up the managed directory for rollback and preserve downgrade guards.

Stable minor **0.19.0 → 0.20.0** reflects new user-visible scientific functionality
and public APIs with retained persisted/API compatibility. A patch understates the
addition; no major or prerelease increment is warranted after qualification. Public
tag/release history already exists through v0.19.0. All five authoritative version
sources advance consistently without application dependency upgrades.

### Verification and performance

[C5 qualification](assets/minimization/c5-gate.json) passes 1,036 Python (605 focused),
265 frontend, 8 supervisor and 28 native browser cases / 12 intentional layout
skips, with no failures/retries/native scientific skips. It includes 70 supported
protein graph states, 26 native parameter/force-difference cases, real coupled
pocket/boundary/1–4/neighbor checks, exact capture/Apply/Undo/archive behavior,
keyboard/touch/320px/both themes and real 100–200% browser zoom.

Maxima across worker runs: prepared 1STP setup 5.819 s and optimization/publication
1.263 s; 18,208 atoms setup 7.411 s and optimization/publication 10.059 s. Aggregate
API/test/coordinator/descendant RSS stays below 776 MiB; real SQM cancellation below
0.198 s. Sampling is 20 ms with fresh calculation/parameters and ordinary OS cache;
browser/OS memory is excluded. Native trusted-event preview/Discard stay below
500 ms and longest tasks below 750 ms; automation/JSON-transfer timing is separate.
Existing movement performance assertions remain unchanged and passing. These are
pinned-host bounds, not universal hardware guarantees. [Exact evidence](assets/minimization/c5-performance-summary.json).

The [final-version candidate](assets/minimization/c6-candidate-gate.json) passes all
18 commands: 1,038 Python, 265 frontend, 8 supervisor, 264 browser / 50 intentional
layout skips, no failures/retries/native scientific skips. Frozen/fresh/static/build/
diff, five versions, verified native tooling and actual 0.19 reader / final 0.20
producer pass. [Full-diff self-review](assets/minimization/c6-review.md) has no
unresolved consequential finding. The exact merged-master gate passes with the same counts,
equal runtime/test/tool identity and clean start/end; see the
[merged gate](assets/minimization/c6-merged-gate.json). An interrupted first native
pick miss is retained separately; ten unchanged diagnostic repetitions and the
complete fresh merged gate pass, with no established cause. Existing Alembic deprecation
and lazy Mol* bundle advisories remain. No independent Codex review returned;
local review is implementer self-review. No required remote gate was bypassed.

## 0.19.0 - 2026-10-17 - Local hydrogen reconciliation

Published in [PR #84](https://github.com/ManuelSe/Neistra/pull/84) as stable
[v0.19.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.19.0).
[Publication evidence](assets/hydrogen-reconciliation/c6-publication.json) verifies
the exact annotated runtime tag, release notes and downloaded evidence archive.

Implemented under the [approved issue #81 plan](plans/issue-81-local-hydrogen-reconciliation.md).

### Highlights and fixes

Bond addition, deletion and order changes can reconcile ordinary endpoint H counts
and local geometry in one reversible edit. **Bonds** defaults to immediate
reconciliation, with an explicit **Preserve H** choice, resulting add/remove/move
reports and optional nonpickable native preview/Cancel/Apply. Standalone completion
and Add a chosen number of H remain additive; their existing H stays fixed.

Only the two edited heavy endpoints and eligible directly bonded H are targets.
Highest H IDs are removed first; survivors retain identities and fit by minimum
displacement. Every conformer is fitted independently with whole-site atomicity.
Heavy/unrelated coordinates and original uploads remain exact. Unsupported sites
keep the requested bond draft and precise diagnostics; independently safe sites can
succeed. One-command Undo/Redo restores artifacts and deleted-H references.

Narrow source isotope/radical facts protect labelled or uncertain H, including every
explicit isotope label. Conservative original-byte recovery supports older imports.
Protected/unknown stereochemical priorities cannot silently assign current stereo.
Chemical exports surface unsupported isotope/radical representation through loss
warnings; these facts do not claim full canonical isotope/radical support.

### Data, migrations, API and compatibility

Stable minor **0.18.0 →0.19.0** adds public policy/report/preview functionality and a
visible default that may remove or move H. Existing API omission remains preserve,
complete_if_possible stays additive, and the persisted representation is compatible.
This exceeds a patch correction; no major or prerelease increment is warranted.
All five authoritative versions advance together without dependency upgrades.

No new migration: head0014; project/viewer/archive2, normalized/selection1. Existing
extensible annotations retain protection facts; generic immutable publication,
reference reconciliation, history and allocation floors remain authoritative.
Upgrade client/API together for the new controls/policy. The actual tagged0.18
reader is tested separately for originals, all conformers, protection/warnings,
Undo/Redo, floors, save/archive/re-export and rich prior project state. Old runtime
authoring lacks reconciliation/protection enforcement; retention does not imply
identical authoring. Back up the entire managed directory before rollback; preserve
existing schema downgrade guards and never strip facts to force compatibility.

### Verification and performance

[C4 qualification](assets/hydrogen-reconciliation/c4-gate.json) records latest818
Python and255 frontend tests, static/build checks, broad62 native passes/8 intentional
layout skips, then9 current-source accessibility/actual100/200% zoom passes/3
intentional skips after fixing mobile sticky-header focus occlusion. No final
failures/retries. Final-version clean-candidate and exact merged-master complete
release gates, local full-diff review and publication readbacks are recorded in the
feature plan before delivery; intermediate evidence does not replace those gates.

Work is bounded to two sites,4096 H operations,16384 coordinate rows,1024 atoms per
chemistry context,16384 analyzed atom visits and200 detailed diagnostics; failed
attempts and conformers consume budgets. A1015-atom protein-plus-ligand fixture
measures075ms/3.54MB Python-traced peak/context12 on the qualification host; native
allocator memory is excluded. Existing native performance budgets remain binding.

The [clean final-version candidate](assets/hydrogen-reconciliation/c5-candidate-gate.json)
`a0ca93d` passes all16 complete release commands:818 Python,255 frontend,
8 supervisor,245 browser tests /47 intentional skips, zero failures/flakes/retries.
Frozen installs, fresh0014/static/build/diff, unchanged native performance budgets
and actual0.18 reader with final0.19 producer pass. Source/log hashes and clean
start/end are retained. The [local full-diff review](assets/hydrogen-reconciliation/c5-local-review.md)
is self-review; exact merged-master gate remains mandatory before publication.

The [exact released master](assets/hydrogen-reconciliation/c6-merged-gate.json)
`3fc106b215a8c39e943ad399710f43f116961aef` also passes all16 complete commands
with the same counts, zero failures/flakes/retries and unchanged native budgets.
Actual tagged0.18 retains final0.19 producer data/history/archives. Clean trees and
source/log hashes are retained. The [verified issue reply](https://github.com/ManuelSe/Neistra/issues/81#issuecomment-6239262239)
records final documentation integration and branch/clean-master audit; the runtime
tag remains fixed.

### Scientific limits and deliberate scope decisions

Automatic nonaromatic counts cover C0, N0/+1, O0/-1/+1, divalent S0 and neutral
halogens with assigned charges/orders and sufficient identity/geometry evidence.
Protected/nonterminal/charged H, ambiguous source mapping, aromatic/resonance
uncertainty, unsupported valence and unresolved new stereo skip conservatively.
Positions are ideal, unoptimized geometry around fixed heavy atoms; contacts and
distortion warn. This operation does not predict protonation or repair arbitrary
chemistry/stereo. Explicit manual tools remain available for intentional drafts.

Mandatory preview was rejected in favor of the approved immediate workflow plus
optional preview. Heavy-atom optimization, guaranteed clash elimination, entry
merging, preparation and an engine redesign were excluded. Full canonical
isotope/radical authoring and faithful chemical export are tracked in
[#83](https://github.com/ManuelSe/Neistra/issues/83); minimization remains#82,
broader building#71 and preparation#12/#11. No duplicate umbrella issues were opened.

## 0.18.0 - 2026-10-17 - Geometry-aware hydrogen building

Implemented under the [approved issue #77 plan](plans/issue-77-geometry-aware-hydrogens.md).
Published in [PR #78](https://github.com/ManuelSe/Neistra/pull/78),
[correction #79](https://github.com/ManuelSe/Neistra/pull/79) and stable
[v0.18.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.18.0).
[Publication evidence](assets/hydrogen-modeling/c5-publication.json) verifies the
annotated exact-runtime tag, release notes and downloaded evidence archive.

### Highlights and fixes

Hydrogen building now uses operation-specific local proposals. Unspecified current
stereo, original format, navigation categories and covalent component boundaries
do not impose preparation eligibility on ordinary building. The mixed explicit-H
representation regression no longer blocks completion of equivalent branches.
Supported sites can succeed independently while uncertain sites skip precisely.

**Hydrogen tools** offers selection or explicitly chosen whole-entry completion,
and **Add a chosen number of H** with count1..4, linear/trigonal-planar/tetrahedral
geometry and six deterministic orientation choices. Inspect nonpickable ghosts and
reports before Apply. The general inspector opens the same workflow. Existing H
and coordinates remain fixed, with independent placement in every conformer and
one reversible command. Zero-addition requests leave revision, dirty state,
artifacts, counters, history and Redo unchanged.

Affected current stereo follows retained 3D evidence after consistent H analysis;
source facts and disconnected annotations remain unchanged. Conflicts, conformer
disagreement, planar/collinear ambiguity and resource-limited assessment warn.
Temporary analysis H cannot invent a configuration absent from retained geometry.
Optional completion remains nonfatal and off by default; a zero-H report cannot
disable an otherwise valid atom/fragment placement or restore explicitly deleted H.

The viewer host retains valid named-region semantics before renderer startup and
during API failure, including mobile dark-theme recovery.

### Data, migrations, API and compatibility

Stable minor **0.17.0 →0.18.0** adds public count/scope/preview/report functionality,
beyond correcting a refusal. Existing HTTP contracts and persisted schemas remain
compatible; no major increment or prerelease is warranted after qualification.
All five authoritative versions advance together, without dependency upgrades.

No new migration: head0014; project/viewer/archive2, normalized/selection1.
Original uploads, stable identities, canonical records, all conformers and generic
history remain authoritative. The existing model-edit/preview routes gain additive
H actions, applied:boolean and an optional structured report. Legacy helper and
protein preparation HTTP semantics remain unchanged. Preview/count choices add no
persistent constraints or portable history. Native archives retain literal drafts;
chemical exports keep their existing representability, implicit-H and loss limits.

The actual tagged v0.17.0 reader is qualified in a separate process for canonical
H/stereo/inferences, originals, coordinates, allocation floors, generic Undo/Redo,
save/archive/re-export and rich existing project state. Old runtimes lack the new
building actions/controls; continue authoring with matching current client/API.
Back up full managed data and preserve existing guarded schema downgrade rules.

### Verification and operation bounds

[C3 qualification](assets/hydrogen-modeling/c3-gate.json) passes754 Python,
252 frontend and20 final native tests; broader16native/8intentional layout skips
include actual100/200% zoom, themes, narrow/accessibility, archives and interaction
lifecycles. Ruff/mypy70/lint/types/build/diff and actual preceding-reader checks
pass. Final-version candidate/merged gates and publication evidence are recorded
in the feature plan; intermediate diagnostics do not replace those gates.

Server-owned bounds admit4096 target sites,4096 proposed H,16384 generated H rows,
1024 atoms per complete chemistry context,16384 analyzed atom visits and200 detailed
diagnostics with full reason counts. Failed work and conformer assessments consume
budgets. Request-scoped adjacency/coordinate/spatial indexes and complete oversized
closure caching avoid repeated scans or whole-protein chemistry conversion.
Existing viewer/surface/movement/interaction performance budgets remain unchanged.

The [clean final candidate](assets/hydrogen-modeling/c5-candidate-gate.json) at
a0aaef1 passes all16 release commands:756 Python,252 frontend,8 supervisor and
239 browser tests with47 intentional skips; zero failures/flakes/retries. All15
existing native performance profiles pass. Frozen installs, fresh0014/static/build/
diff and actual tagged0.17 reader with final0.18 producer pass. Full-diff local
self-review is [documented](assets/hydrogen-modeling/c5-local-review.md); exact
merged-master qualification also passes all16 commands at `6cb9faf3959a7409620f42bc2fdef396d838568b`,
with the same counts, zero failures/flakes/retries and15 passing profiles.
The [merged evidence](assets/hydrogen-modeling/c5-merged-gate.json) records source/log
hashes and clean trees. The [verified issue reply](https://github.com/ManuelSe/Neistra/issues/77#issuecomment-6235945892) records scope,
compatibility, final documentation integration and delayed branch-cleanup audit.

### Scientific limits and follow-up work

Automatic counts initially cover C0, N0/+1, O0/-1/+1, divalent S0 and neutral
halogens, requiring known target charges and incident authoritative orders.
Aromatic contexts must be complete, specified and bounded. Unsupported sites stay
editable through explicit controls. Ideal geometry/approximate lengths are
unoptimized; close contacts and insufficient geometric evidence remain visible.
This is not pH/protonation prediction, tautomer choice, minimization or preparation.

Deliberately rejected: prepared-component gates for ordinary building, silent
chemistry repair/defaults, automatic existing-H removal/repositioning and an
unnecessary engine/plugin redesign. Deferred: persistent geometry/count constraints
and broader preparation/optimization (#12/#11), broader fragments/rings (#71).
No new duplicate follow-up issue is needed. Molecular intent across import,
building, completion, preparation, analysis and export is documented in
[MOLECULAR_MODEL](MOLECULAR_MODEL.md).

## 0.17.0 - 2026-10-17 - Direct molecular modeling

Implemented under the [approved issue #74 plan](plans/issue-74-direct-molecular-modeling.md).
Delivered in [PR #75](https://github.com/ManuelSe/Neistra/pull/75) as stable
[v0.17.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.17.0);
[publication evidence](assets/direct-modeling/c5-publication.json) and
[issue close-out](https://github.com/ManuelSe/Neistra/issues/74#issuecomment-6226274182) are verified.

### Highlights and fixes

Direct atom/bond edits allow incomplete chemistry, unknown charges/orders,
covalently linked ligand/protein material and any successfully loaded format.
Navigation categories and preparation no longer disable unrelated editing. Bonded
orphan H derive unambiguous membership without artifact rewrites; new H inherit
their actual parent. All118 elements, absolute nullable charge, literal selected
atom/H deletion, same-entry bonds and unknown/aromatic orders are supported.

New molecule starts an honest generated entry at its first atom. Add atoms and six
existing fragments using pure nonpickable previews, six directions/six torsions,
Apply/Cancel and a compact inspection bar. Heavy anchors need no prepared terminal
H; terminal-H replacement remains available. Optional H completion defaults off
and failures retain the requested direct edit. Delete-last leaves an editable empty
entry. Advanced manual basic actions share the direct service and explicit target.

Drafts remain renderable independently of chemical export. Explicit removal of a
native inferred bond survives reload/Undo. Delayed replies cannot restore cancelled
previews or take over a newer selection/project visit. Unknown XYZ charges remain
unknown on new imports. MOL2 current output no longer reuses stale source types;
chemical export losses/refusals are explicit. Sparse-ID mmCIF model row serials and
PDB fixed-width overflow are handled without changing canonical data. Monotonic
atom/bond IDs also survive Undo/Redo of entry creation and later branching; higher
floors persist through existing generic history fields without another migration.

### Data, migrations, API and rollback

Stable **minor0.16.0 →0.17.0** adds substantial user-visible creation/building, beyond
a patch. Existing public schema/API shapes and legacy chemistry-edit contracts
remain; no incompatible persisted redesign requires a major. All five authoritative
versions advance consistently, with no dependency upgrades. Stable publication is
conditional on both complete release gates, not the issue's labels.

No new migration: Alembic0014; project/viewer/archive2, normalized/selection1.
Original bytes/source facts, unaffected records/coordinates, generic history and
reference reconciliation remain exact. Generated entries have nullable original/
source fields; native archives preserve empty entries, unknowns, all conformers and
versioned authored bond exclusions. New direct/create/preview routes are additive.
Chemical formats may require acknowledgement or refuse an unrepresentable graph;
SMILES requires assigned valid chemistry, and bond exclusions are not portable.

Actual tagged v0.16.0 reader qualification separates positive data/history/archive
retention from expected old aromatic-renderer/helper refusals. Unrestricted runtime
rollback is unsupported; back up full managed data and use matching client/server.
Never strip unknown/exclusion/draft data to force an older renderer to accept it.

### Verification, accessibility and performance

[C4 qualification](assets/direct-modeling/c4-verification.json) passes687Python,
248frontend and99native cases/13intentional skips, zero failures/flakes/retries;
Ruff/mypy68/lint/types/build/diff and the actual tagged preceding reader pass.
Ten native performance profiles and18screenshots are retained; diagnostic failures
and interrupted/pre-review results are clearly separated from final qualification.

[Final clean candidate](assets/direct-modeling/c5-candidate-gate.json) atb3238c0
passes all16release commands:693Python/248frontend/8supervisor/233native with47
intentional skips, zero failures/flakes/retries; frozen installs/fresh0014/static/
build/diff and actual tagged0.16.0 reader including recreated allocator floors.
Fifteen native performance profiles and clean/source/log evidence are retained.
[Full-diff local self-review](assets/direct-modeling/c5-local-review.md) records
resolved scientific/focus/allocator findings and is not independent approval.
[Exact released master](assets/direct-modeling/c5-merged-gate.json) at
`a6d62c85fbdefdf579fce68cf535285129364743` repeats every complete gate/count,
with clean trees and source equivalence. [Premerge audit](assets/direct-modeling/c5-premerge-audit.json)
verifies normal merge eligibility without bypass. Codex was requested but no
integration review returned at publication audit. Annotated exact tag, stable
release/notes, downloaded asset SHA256/CRC and 339 internal hashes are
[verified](assets/direct-modeling/c5-publication.json). Final documentation merge
and branch/clean-master audit live in the issue reply. See [verification](VERIFICATION.md).
Both themes, narrow320px layouts, expanded forms, keyboard/touch hit targets, real
100/200% browser zoom and scoped axe are covered. Existing performance budgets
remain; native movement also runs an authored1STP draft with bond overlay active.
These pinned Chromium/SwiftShader and emulation checks do not certify physical
phones, other browsers, interactive screen readers or arbitrary-size performance.

### Scientific limits, simplifications and follow-up work

Direct edits intentionally allow unusual valence and incomplete chemistry; warnings
are not certification of protonation, pKa/tautomers, geometry or force-field readiness.
Existing H and coordinates remain literal. Placement embeds only fixed small cap
templates, never the parent; clashes and unknown-radius fallback warn. Affected
stereo is cleared conservatively, and original labels describe source material.
Standalone H preparation, cleanup and residue mutation retain separate prerequisites.
The actual configured entry limit is not a throughput guarantee.

No canvas drawing or combining separate entries by explicit product choice. Six
existing fragments only; expanded catalogue/ring fusion remain[#71](https://github.com/ManuelSe/Neistra/issues/71),
peptide growth[#70](https://github.com/ManuelSe/Neistra/issues/70), preparation/CCD
[#12](https://github.com/ManuelSe/Neistra/issues/12)/[#52](https://github.com/ManuelSe/Neistra/issues/52).
Component names/subset export remain[#20](https://github.com/ManuelSe/Neistra/issues/20)/[#21](https://github.com/ManuelSe/Neistra/issues/21).
No new follow-up issue is required for the approved scope; assigning all elements
does not claim #71's broader building work complete.

MOL/SDF/SMILES may interpret absent H through format valence defaults, including
after explicit H deletion. A modeled export requires acknowledgement; native
archives retain the literal graph without implying a protonation specification.

## 0.16.0 - 2026-10-16 - Compact molecular editing

Released in [PR #72](https://github.com/ManuelSe/Neistra/pull/72) as stable
[v0.16.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.16.0), from verified
master `1ef42b1cc94c472a51a56e0420ea9b2df7cb3678`. Follow the
[approved plan](plans/issue-69-compact-molecular-editor.md).

### Added editing workflows

Edit beside Transform opens a compact nonmodal Atoms/Bonds/Fragments/Residues
panel. Canonical selection drives element/charge changes, heavy-atom deletion,
heavy-endpoint bond creation/breaking/order and six illustrated substitutions:
methyl, ethyl, hydroxyl, amino, carboxylic acid and phenyl. Select a terminal H;
there is no manual ID/coordinate form or hidden attachment mode. Complete standard
amino acids expose all 20 existing constrained template mutations and retain complete
result selection for successive operations. One edit produces one reversible
molecular command with monotonic identities and exact artifact Undo/Redo.

### Chemistry and hydrogen policy

Prepared connected ligand components inside standalone entries or complexes use
known orders/charges, one conformer, supported elements and usable coordinates;
protein, waters and unrelated atoms stay exact. Local valence reconciliation adds
actual explicit H within the same command. Hydrogen-free input may need one
explicit Prepare component hydrogens action before picking H. Show explicit H is
presentation only; cartoon needs an atomic Style to display atom detail.

Six fixed templates use deterministic bounded placement, preserving existing heavy
coordinates and validating generated distance/angle/overlap bounds. Geometry is
inferred and unoptimized, not protonation/pKa/tautomer or binding-pose validation.
Supported tetrahedral stereo follows fixed3D geometry in saved bond order; newly
created centers are marked inferred. Unspecified/conflicting source stereo, E/Z
decisions, aromatic direct changes and unsupported valence/coordination refuse.
Explicit side-chain crosslinks refuse template mutation. Protein mutation does not
implicitly prepare/protonate a protein. Full warnings/provenance remain available.

### Compatibility and rollback

**Minor0.15.0 →0.16.0** adds meaningful user-visible molecular building and an
additive API, beyond a patch fix. Public legacy routes, persisted schemas,
originals, archives/history/jobs remain compatible; no major break is introduced.
Complete supported workflows and release gates justify a stable minor, without a
prerelease suffix. All five authoritative versions advance consistently.

No new migration: Alembic0014; project/viewer/archive2, normalized/selection1.
Edited data uses existing generic history/actions. Actual tagged v0.15.0 reading,
save/reexport/archive import and new-command Undo/Redo pass on both final 0.16.0
candidate and exact released master. Back up full
managed data and restart matching client/server together. Qualified runtime rollback
needs no data stripping/schema downgrade; older0014 guards still apply. See
[compatibility guidance](DEVELOPMENT.md#selection-editing-compatibility-0160).

### Fixes, accessibility and performance

Preserve the focused camera across responsive viewer remounts; retain panel section
and owned focus. Capture project/revision/artifact/selection, preserve newer picks
and ignore other-project or previous-visit late replies. A previous visit cannot
clear a newer pending edit. Vendor popups clear the full measured launcher/header
area. Failed artifact reads offer explicit retry.
Native H/bond/residue/new-atom picking, keyboard/focus/notice hit testing,
light/dark320px layouts, actual100%/200%Chrome zoom and scoped axe are qualified.
These checks are distinct from manual screenshot review and do not certify
interactive screen-reader, physical-device or cross-browser support.

Only the affected entry reloads after topology changes; section/camera browsing
reuses artifact queries. Chemistry is bounded to256heavy/1,024resulting component
atoms, uses component RDKit projections and spatial context checks. These bounds
are not throughput promises. Existing native movement/surface/project budgets
remain unchanged.

### Verification

[C4 qualification](assets/molecular-editing/c4-verification.json):612Python,
235frontend,62broad browser passes/10intentional skips with no failures/retries;
Ruff/mypy (64 files)/lint/types/build/diff and actual tagged v0.15.0 reader pass. Scientific
stereo/graphs/H/geometry, reference reconciliation/branching allocation, originals,
archives/jobs/scenes/surfaces, async ownership and remounts are covered. Diagnostics
remain separate. [Final clean candidate](assets/molecular-editing/c5-candidate-gate.json) at `12a4375`
passes613 Python/236 frontend/8 supervisor/216 browser with46 intentional skips and no
failures/flakes/retries; every frozen-install/fresh 0014/static/build/diff command
and actual v0.15.0 reader passes against final 0.16.0 data. The initial mobile vendor
popup failure and cross-visit pending finding were repaired without weakening
checks. [Complete-diff local self-review](assets/molecular-editing/c5-local-review.md)
has no unresolved consequential finding and is not independent. Codex was requested;
no integration review returned at merge/publication audit. The [exact merged-master
gate](assets/molecular-editing/c5-merged-gate.json) repeats all commands, counts
and actual reader with zero failures/flakes/retries in 40.0 minutes. Annotated tag,
stable/latest release/notes and downloaded evidence ZIP SHA256/CRC/all 189 internal
checksums are [verified](assets/molecular-editing/c5-publication.json).
[Issue closeout](https://github.com/ManuelSe/Neistra/issues/69#issuecomment-6220230454)
records final documentation/cleanup audit. No new migration or version deviation.

### Deferred features and known limitations

Prepared closed components only; raw PDB/mmCIF chemistry is not guessed. C/N/O/S/F/
Cl/Br/I shortcuts, neutral divalent S and local charges-1/0/+1 are bounded, not a
full periodic table. H deletion is omitted because local saturation would restore
it; existing explicit removal tools remain. No Grow, ring fusion, arbitrary
catalogue, optimization, rotamer search or automatic protein-H policy is implied.

Terminal peptide growth is[#70](https://github.com/ManuelSe/Neistra/issues/70);
expanded fragment/element/ring-building qualification is[#71](https://github.com/ManuelSe/Neistra/issues/71).
Broader protein preparation remains[#12](https://github.com/ManuelSe/Neistra/issues/12),
CCD ligand assignment[#52](https://github.com/ManuelSe/Neistra/issues/52), component
names/classification[#20](https://github.com/ManuelSe/Neistra/issues/20) and subset
export[#21](https://github.com/ManuelSe/Neistra/issues/21). Source labels describe
the original molecule; review scientific warnings and use explicit cleanup tools
separately. The issue's complete speculative checklist is not claimed delivered.


## 0.15.0 - 2026-10-15 - Compact project navigation

Status: [released as v0.15.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.15.0)
through [PR #67](https://github.com/ManuelSe/Neistra/pull/67) on exact qualified master
`dccc5e6d2f3dc3d392144165ffd1f4237db4a2e5` (2026-10-15 Europe/Zurich).

### Added and changed navigation

Compact single-line entries retain selection, grouping, visibility, lock and entry
actions; Details exposes complete metadata and warnings. An independent desktop
split pane and mobile Entries/Components tabs keep expanded components from
displacing entries. Explicit Components browses without selecting; entry-name
activation selects and browses. Component/viewer selections keep the browse target
pinned. Session expansion/scroll survive entry switches and responsive remounts.

Direct category/component labels select exact canonical memberships. Disclosure,
shared visibility and full provenance Details are independent. Continuous virtual
scrolling reaches off-screen components by Up/Down/Home/End, preserving focus and
selecting full categories regardless of the mounted window. The artifact-keyed
index avoids repeated full-atom scans. Water and other solvent explicitly share
the existing Solvent switch.

### Fixes, accessibility and performance

Hidden-entry text preserves contrast, portal menus fit actual200% zoom, warnings
have explicit accessible descriptions, and loading/topology/project changes retain
correct focus ownership. Closing Details preserves a later focused tool. Qualified
200 grouped long-name entries and10,000 actual normalized components have32/44px
rows, bounded virtual DOM,240pxdesktop/320pxmobile layouts and light/dark actual
100/200% Chromium zoom. Automated keyboard/axe checks are distinct from manual
screenshot inspection; no screen-reader/device/cross-browser certification is claimed.

### Compatibility, migration and rollback

**Minor0.14.0 →0.15.0** adds meaningful navigation capability, beyond a patch fix.
No breaking public API or persisted contract warrants a major increment; complete
qualification supports a stable release. All five authoritative versions advance
together. Alembic stays0014, project/viewer/archive schemas2 and normalized/selection
schemas1. No new migration or endpoint/job/plugin change. Original molecular files,
coordinates, atom identities, classifications, history/scenes/surfaces and archives
retain their contracts. Only layout/collapse preferences persist in browser storage.

Final0.15.0 producer data passes the actual tagged v0.14.0 API/core reader,
including exact originals/coordinates, history/jobs/scenes/surfaces and archive
seed remapping. Runtime rollback to qualified0.14.0 needs no schema downgrade or
data stripping and restores the previous layout; earlier0014 guards still apply.
See [upgrade/rollback](DEVELOPMENT.md#compact-navigation-compatibility-0150).

### Scientific interpretation, limitations and follow-up work

Classification remains source/fallback/ambiguous evidence, not biological-function
or binding significance. Navigation never changes molecular state. The generated
O-only water fixture qualifies navigation, not solvent preparation. Existing surface,
interaction and chemistry limits remain. Browsing target/expansion/scroll are
session-only; visibility remains shared-category scope. Entry virtualization is
deferred after200-entry qualification; durable browsing has no approved requirement.
Duplicated headings/selection rows and per-component visibility were rejected as
proposed; direct labels and honest existing visibility deliver the accepted scope.
Mobile tabs replace the proposed split. No speculative follow-up issue is created.
Component override/extraction/export remain[#20](https://github.com/ManuelSe/Neistra/issues/20)/
[#21](https://github.com/ManuelSe/Neistra/issues/21); carbon defaults[#58](https://github.com/ManuelSe/Neistra/issues/58),
charge color[#64](https://github.com/ManuelSe/Neistra/issues/64) and ligand chemistry
[#52](https://github.com/ManuelSe/Neistra/issues/52) remain separate.

### Verification

[C3 qualification](assets/project-navigation/c3-verification.json):227frontend,
176integration +22domain Python (2overlap), static/build;51broad/25adjacent browser
passes with3/7intentional skips, no failures/retries. Repaired diagnostic findings
remain separate. [Complete clean candidate](assets/project-navigation/c4-candidate-gate.json) at
`9a176a1` passes557Python,227frontend,8supervisor and197browser/45intentional
skips in34.3m, with zero failures/retries; frozen installs/fresh0014/static/build/
diff pass. Actual tagged0.14.0 reader accepts final0.15.0 exact originals/coordinates/
history/jobs/scenes/surfaces/archive remapping. [Local complete-diff review](assets/project-navigation/c4-local-review.md)
is self-review, not independent; all consequential findings repaired. [Exact merged-master gate](assets/project-navigation/c4-merged-gate.json) repeats
every command/count and actual tagged-reader qualification, with197browser passes/
45intentional skips in34.2m and zero failures/retries. Annotated exact tag, stable
release/notes, downloaded archive SHA256 and132internal checksums are verified;
[publication](assets/project-navigation/c4-publication.json).
[Issue reply](https://github.com/ManuelSe/Neistra/issues/59#issuecomment-6179659377)
is verified; issue closed. Codex returned no independent review at merge/publication
audit; no required protection/approval bypass. Final documentation/master/cleanup
audit is maintained in that verified reply. [Approved plan](plans/issue-59-compact-project-navigation.md)
and [user guidance](PROJECT_NAVIGATION.md) retain dispositions and ownership.


## 0.14.0 - 2026-10-14 - Independent surface objects

### Highlights and changed workflows

Entry, captured-fragment and full-protein-context pocket surfaces are independently
named, selected as whole objects, highlighted, shown/hidden and removed. Multiple
surfaces may share an entry. The compact nonmodal Surfaces manager groups ownership
and edits existing themes/uniform color, opacity, solid/mesh and explicit atom-color
inheritance. Source-atom selection is explicit; pocket seeds are not surface membership.
Fragment replacement and pocket radius/seed replacement preserve identity. Repeated
creation creates distinct objects. Scenes, save/reload, Undo/Redo, duplication,
topology reconciliation and archive remapping preserve independent definitions.

### Persisted data, API, migration and rollback

This is a pre-1.0 **minor0.13.2 →0.14.0**, with documented persisted/API changes,
not a compatible patch. Project, viewer settings and portable archive majors become2;
normalized molecules and selections stay1; the route namespace remains `/api/v1`.
All five authoritative application versions advance together without dependency upgrades.

Back up the complete data directory before running Alembic0014. Migration converts
legacy native/singleton definitions in live state, checkpoints, scenes and retained
forward/inverse history, preserving original molecular bytes, warnings, timestamps,
revision/dirty state and jobs. New creation is atomic and revisioned; object PATCH/
DELETE is entry-owned. Legacy singleton POST commands return410 with guidance;
ordinary representation writes cannot create surfaces. General viewer updates
preserve objects and cannot bypass their commands. See [API](API.md),
[project schema](PROJECT_SCHEMA.md) and [upgrade/rollback](DEVELOPMENT.md#upgrading-independent-surfaces-0014).

Schema1 archives import and convert; exports are schema2. Actual tagged v0.13.2
readers reject schema2 archives cleanly. Downgrade refuses retained objects or empty
ordinary representation sets, including history; restore the complete pre-upgrade
backup rather than strip scientific state. Archives remain current snapshots and
omit Undo/Redo history. There is no preceding-reader round-trip claim.

### Scientific scope, accessibility and performance

Existing fragment/pocket geometry and native entry calculation paths are retained;
no new chemical assignment, surface profile, cavity/area/volume or export capability.
Pocket context remains the full current protein context, with captured cross-entry
seeds and explicit radius. Warnings and over-budget statuses remain visible.
Existing six color themes are supported. Ambiguous charge coloring is deferred to
[#64](https://github.com/ManuelSe/Neistra/issues/64), which must distinguish supplied
formal charge, partial charge and electrostatic potential scientifically. Carbon
color defaults [#58](https://github.com/ManuelSe/Neistra/issues/58) and a broader
browser redesign [#59](https://github.com/ManuelSe/Neistra/issues/59) remain separate.

C4 qualifies native GPU mesh pixels/whole-object marker buffers, actual mouse/touch
activation, keyboard/focus restoration, scoped light/dark axe,320px/long names and
real100%/200%Chrome zoom. Lazy input allocation, serial workers, individual cancellation,
retained-output accounting and established capacity/movement budgets pass.
Calculation2GiB/retained meshes1GiB bounds do not cap whole-browser or GPU memory.
Pinned Chromium/SwiftShader and Pixel 7 emulation do not establish physical-device,
cross-browser or hardware-GPU qualification. Native250k-atom reduced detail remains.

### Verification and review

The [approved plan](plans/issue-57-independent-surface-objects.md),
[C1](assets/surface-objects/c1-verification.json), [C2](assets/surface-objects/c2-verification.json),
[C3](assets/surface-objects/c3-verification.json) and [C4](assets/surface-objects/c4-verification.json)
record independently checked milestones, actual tagged producer/reader/backup
qualification and resolved diagnostic findings. C4 passes183 focused Python,
214frontend and10 final pointer/object/queue/access cases with2 intentional layout
skips; separate scientific/capacity/movement/zoom evidence is retained. [Complete clean candidate](assets/surface-objects/c5-candidate-gate.json) at`b6281bc` passes **556Python, 214frontend, 8supervisor, 190browser/44 intentional skips**, zero failures/flakes/retries; frozen installs/fresh0014/lint/types/build/diff all pass. Actual tagged0.13.2 upgrade/refusal/backup checks pass with final0.14.0. [Exact released-master gate](assets/surface-objects/c5-merged-gate.json) at`88e84b27a0fb6c4520333df236d788065fd7a788` repeats every command/count and actual tagged compatibility with zero failures/flakes/retries. Annotated exact tag, [stable release](https://github.com/ManuelSe/Neistra/releases/tag/v0.14.0), notes and downloaded evidence SHA256/internal checksums are verified; [publication](assets/surface-objects/c5-publication.json). [Issue reply](https://github.com/ManuelSe/Neistra/issues/57#issuecomment-6175474825) and feature cleanup are verified. Final documentation merge/clean-master audit is maintained in that reply. Local review was self-review; the Codex request returned no independent review at merge audit. See [surface guidance](SURFACES.md).

## 0.13.2 - 2026-10-14 - Viewer notification timeout

### Fixes and notification lifetime

Routine application notifications above the molecular viewer disappear after
10 seconds and can still be closed manually. Each replacement, including identical
text, receives a fresh lifetime; an obsolete callback cannot dismiss a newer
notice. Theme changes and viewer remounts retain the existing deadline.

Errors, warning-bearing import/ligand/protein edit summaries, and instructions to
inspect, retry, refresh, or reconcile movement remain visible until dismissed or
replaced. Presentation color is separate from lifetime; no warning text is
classified by string matching. Detailed scientific warnings, progress, viewer
failures, API retry controls, dialogs, job state, and vendor feedback retain their
existing lifecycles. Scientific calculations and supported chemistry are unchanged.

### Accessibility and limitations

Existing position, styling, wording, Close control, and status/alert roles remain.
Keyboard focus inside a notice defers automatic removal until focus leaves;
departure does not steal focus. Manual dismissal restores an appropriate connected
workspace target while respecting modal ownership. Browser timer throttling may
delay callbacks; ten seconds is the minimum ordinary lifetime, not a hard real-time
promise.

The approved interpretation retains one visible notification with independent
successive-emission lifetimes. Simultaneous stacks, queues/history, configurable
duration, animations, and timing every status display were excluded because they
add unrelated UI contracts or hide information with a different lifecycle. No new
follow-up issue is created. Ligand chemistry assignment remains separate #52.

### Data, API, archive compatibility and rollback

Patch **0.13.1 → 0.13.2** changes transient presentation only. All five application
version sources advance together without dependency upgrades. No new endpoint,
request/response field, molecular or project state, durable preference, or migration
is introduced. Alembic head remains 0013 and project/normalized/archive majors 1.
Original uploads, artifacts, coordinates, history, scenes, and jobs retain their
contracts. Rollback to qualified v0.13.1 requires no schema downgrade or data
stripping; reload the frontend to restore the earlier notice behavior.

### Verification and review

The [approved contract](plans/issue-56-viewer-notification-timeout.md),
[C1 evidence](assets/viewer-notifications/c1-verification.json), and
[C2 evidence](assets/viewer-notifications/c2-verification.json) record exact timing,
warning-producer, stale callback, cleanup, focus, actual native-state/network
invariance, and desktop/mobile light/dark accessibility checks. The focused browser
gate passes 39 workflows with three intentional layout skips; all 10 notification
workflows and 193 frontend tests pass. The [complete clean-candidate gate](assets/viewer-notifications/c3-candidate-gate.json)
at `494d533` passes **492 Python,194 frontend,eight supervisor,182 browser/44
intentional layout skips**, zero failures/flakes/retries, frozen installs/fresh0013/
lint/types/build/diff. [Actual tagged v0.13.1 reader](assets/viewer-notifications/c3-candidate-reader.json)
accepts final0.13.2 data/history/archives/jobs. [Local full-diff review](assets/viewer-notifications/c3-local-review.json)
reproduced/fixed stale-marker poisoning; no consequential finding remains and no
independent review is claimed. [Exact released-master gate](assets/viewer-notifications/c3-merged-gate.json) at
`c21de2e3f76241acb1705d7ec80aae9baf499bdf` repeats every complete command/count
with zero failures/flakes/retries; actual tagged v0.13.1 accepts final merged data.
Annotated v0.13.2/exact target, [stable release](https://github.com/ManuelSe/Neistra/releases/tag/v0.13.2),
notes and downloaded verification bytes/SHA256 plus72 internal checksums are
verified; [publication](assets/viewer-notifications/c3-publication.json).
Final documentation/cleanup audit is maintained in the verified issue reply.

## 0.13.1 - 2026-10-13 - Interaction corrections

### Highlights and fixes

- All six existing interaction types update their actual native geometry when
  combined, reordered or moved. Reuse attached line buffers and explicit current
  group counts so old endpoints, stale colors and undersized index capacity no
  longer misrepresent classifications or hide newly enabled markers.
- Contradictory observed acid H and supplied negative ASP/GLU side-chain charge
  now suppress affected ionic/H-bond assignments with a warning, implementing
  the existing conservative chemistry boundary.
- Exactly coincident clashes get a centered three-axis cross (0.15 Å half-length),
  preserving canonical endpoints. Interactions is the final viewer quick action.
- Type and Inter/Intra controls remain independent, cached and session-only.
  Preview/Cancel, committed edits, topology deletion and Undo/Redo retain their
  current-artifact and logical-visibility behavior.

### Scientific qualification and unchanged criteria

The fixed interaction-v1 profile and supported-chemistry boundary are unchanged.
Independent participants/endpoints, positive/negative/boundary cases and frozen
2REG choline geometry qualify the existing six types. Seven complete aromatic
ring contacts span four literature-identified residues; Asp45 at4.716 Å remains
outside Neistra's4.5 Å ionic cutoff. Manually supplied fixture chemistry is test
input, not a CCD assignment or preparation service. Neutral, ambiguous, modified,
missing-H and unsupported sites remain conservatively assessed with warnings.

### UI behavior and known limitations

Native buffers and marker pixels qualify each type in light/dark, all15 pairs,
all six together and independent scopes. Nonpickable patterned overlays retain
camera/selection and bounded keyboard/touch/zoom layouts. Geometric screening is
not binding energy; explicit donor H, warned protein conventions and a shared
Cartesian frame remain required. Metal coordination, symmetry/periodic images,
automatic preparation, editable profiles, persistent reports and new analysis
libraries remain outside scope. Raw ligand assignment stays in [#52](https://github.com/ManuelSe/Neistra/issues/52);
no duplicate or speculative follow-up issue was created.

### API, data, migration, compatibility and rollback

This is a **patch0.13.0→0.13.1**, restoring existing advertised behavior, without
new categories/endpoints or API/persisted changes. All five authoritative sources
advance to0.13.1; scientific dependencies remain pinned. No new migration;
head0013 and project/normalized/archive majors1 remain. Originals, immutable
molecular artifacts, retained history, scenes and jobs retain their contracts.
Interaction choices/results remain absent from portable current-state archives.
Actual tagged0.13.0 reader accepts final0.13.1 data/history/archives/jobs;
supported rollback needs no schema downgrade or data stripping,
but restores the old renderer and contradictory-acid typing defects. Restart
services and reload the workspace to reset transient derived caches; earlier
migration guards still apply.

### Verification and review

The [approved contract](plans/issue-55-interaction-corrections.md) and
[C1–C3 evidence](assets/interaction-corrections/c3-verification.json) distinguish
scientific/API facts from native buffers and actual marker pixels. C2 passes487
Python tests; C3 passes182frontend and44browser/6intentional layout skips, zero
failures/retries, with256 filter combinations, real100%/200%zoom,320px, scoped axe,
native touch, lifecycle and existing movement/measurement/surface regressions.
Pinned1010-atom analysis and cached-toggle budgets pass. Complete clean candidate at0b409a1 passes490Python,182frontend,8supervisor,
172browser/44intentional skips, zero failures/retries; frozen installs/fresh0013/
lint/types/build/diff and actual tagged0.13.0 reader pass. [Exact gate](assets/interaction-corrections/c4-candidate-gate.json).
Exact merged masterdfca45af3baac1e7395c6b39e73f93fc9651276f repeats every gate/count
and actual tagged0.13.0 reader. [Merged evidence](assets/interaction-corrections/c4-merged-gate.json).
Annotatedv0.13.1/exact target and stable [release](https://github.com/ManuelSe/Neistra/releases/tag/v0.13.1)
notes, downloaded verification archive and123internal checksums verified.
[Publication record](assets/interaction-corrections/c4-publication.json); issue55
reply verified and issue closed.
Review is local,
not independent unless a returned external review is explicitly recorded.
Known Alembic, lazy Mol* bundle and color-env advisories remain. Pinned Chromium/
SwiftShader and Pixel7 emulation do not establish arbitrary hardware/browser support.


## 0.13.0 - 2026-10-12 - Molecular interactions

### Highlights

- A compact network-icon control in the viewer menu bar independently toggles
  hydrogen bonds, hydrophobic contacts, π–π, cation–π, salt bridges and clashes,
  with separate Inter/Intra switches and scientific Help.
- Analysis reads immutable normalized artifacts and emits canonical participants,
  geometry, coverage and warnings. Molecule scopes follow covalent/source identity,
  including disconnected molecules within one entry and separate entries.
- Patterned, batched, nonpickable overlays preserve camera, selection, measurements
  and movement focus. Preview clears/pauses markers; Cancel restores cached results,
  while committed edits, Apply, Undo and Redo refresh current artifacts.

### Scientific criteria and supported inputs

Hydrogen-bond markers connect explicit donor H to acceptor heavy atoms, respecting
3.5 Å donor–acceptor /2.5 Å H–acceptor distances, ≥130° donor and applicable ≥90°
acceptor angles. Hydrophobic contacts require established nonpolar carbon sites.
Complete aromatic rings require planarity, distance, orientation and offset rules;
cation–π uses actual positive groups and directional geometry. Salt bridges use
opposite charged groups within 4.5 Å; resonance sites share a marker. Qualified
H-bond pairs are excluded from clashes even with H-bond display off, while salt
and H-bond classifications remain independently visible. Element radii and ≥0.4 Å
overlap define clashes with local covalent exclusions.

Prepared, validated ligand graphs and observed canonical amino-acid sites are
supported. Protein connectivity/side-chain charge conventions are warned analysis
assumptions; supplied contradictory charges, protonation or covalent modifications
prevent those assignments. Disulfides are not thiol donors. Missing/ambiguous
chemistry and unsupported sites remain unassessable. [Exact profile and preparation
limits](INTERACTIONS.md) are part of the delivered contract.

### UI behavior

Choices are transient per-project session state; renderer remounts retain them,
while project changes (including empty projects) and reload reset them. Opening
alone does no analysis. Type/scope/visibility switches reuse matching cached
results; new or changed artifacts debounce/cancel obsolete requests. Concise
Off/Analyzing/Paused/partial/unavailable/error states and explicit Retry remain
visible. Keyboard, touch, both themes, 320 px and real 100%/200% zoom are qualified.

### API, data, migrations and rollback

`POST /api/v1/projects/{project_id}/interactions` is additive in API v1. Requests
contain entry/artifact identities, `interaction-v1` and `workspace-cartesian`,
with no molecular payload retransmission or viewer export. One cancellable child
per API process is bounded by 100,000 atoms, 1 million candidate admissions,
20,000 records and 30 s; busy/limit/timeout failures publish no complete result.

This is a minor increment from 0.12.1: new public behavior and endpoint, with no
breaking existing API or persisted contract. All five authoritative versions are
0.13.0. No dependency upgrade or migration; Alembic remains 0013 and project,
normalized and archive contract majors remain 1. Originals, history, scenes and
jobs are unchanged; interaction results/choices are absent from archives. The
actual tagged v0.12.1 reader accepts final 0.13.0 producer data, retained history
and archives on both final candidate and exact merged master. Qualified rollback needs no schema downgrade
or data stripping; transient interaction state resets.

### Verification and review

The [approved feature plan](plans/issue-49-molecular-interactions.md) and
[C4 evidence](assets/molecular-interactions/c4-verification.json) record scientific
boundaries, native marker pixels/centroids/nonpickability, cache/preview/scene/
project lifetimes, cancellation/limits, accessibility/real zoom and host performance.
[Clean candidate evidence](assets/molecular-interactions/c5-candidate-gate.json)
passes **472 Python,179 frontend,8 supervisor,168 browser /44 intentional skips**,
zero failures/flakes/retries, frozen installs/fresh0013/lint/types/build/diff.
Final0.13.0 producer/actual tagged0.12.1 reader passes exact data/history/archives/jobs.
[Exact merged evidence](assets/molecular-interactions/c5-merged-gate.json) at
bf29b9a913be48dac95b8d9aa055a7310c21d5b2 repeats all commands/counts and actual
preceding-reader qualification. Annotatedv0.13.0/release/notes/downloaded evidence
bytes and issue reply are verified; [publication record](assets/molecular-interactions/c5-publication.json).
[PR#53](https://github.com/ManuelSe/Neistra/pull/53) preserves checkpoint history.
Review local, not independent; Codex requested without a returned review at merge.
Final documentation/cleanup audit is maintained in the linked issue reply.

### Limitations and deliberately deferred scope

Geometric screening does not predict binding energy. Explicit H/preparation is
required; analysis never adds atoms, guesses arbitrary ligand chemistry or
mutates source data. Canonical template/charge assumptions are visible warnings.
Raw PDB/mmCIF ligand CCD assignment is tracked in [#52](https://github.com/ManuelSe/Neistra/issues/52).
Automatic protonation/completion, configurable profiles, periodic/symmetry images,
metal coordination, durable analysis reports, new docking logic, and component
correction/extraction remain outside this approved slice. Pinned Chromium/SwiftShader
and Pixel 7 emulation establish host regression budgets, not physical-device or
arbitrary-system-size guarantees. Existing Alembic and lazy-bundle advisories remain.


## 0.12.1 - 2026-10-11

### Highlights and fixes

- Transform selection now uses its Move3d symbol with a hover/focus tooltip. The
  separate active strip contains camera, Apply, Cancel, More and warning/Help
  icons with accessible names. Guidance and scientific limits move into reachable
  nonmodal Help; More retains touch modes, depth, sensitivity, steps and zoom.
- Wide fine-pointer primary actions are 32 px; mobile widths or any coarse pointer
  retain 44 px targets. More/Help scroll below the primary strip; Apply/Cancel stay
  reachable through both themes, 320 px layouts and actual 200% browser zoom.
  Consequential errors and uncertain commit outcomes remain visible text.
- Repeated hold-Space camera drags retain canvas focus. Moving the mouse back from
  noneditable movement actions restores it; sliders, editable fields, unrelated
  controls and modals retain their own focus and native Space behavior. The
  Adjust view / Resume transform toggle remains the touch/keyboard alternative.
- Existing real-zoom qualification exposed an idle group-action focus race. Focus
  restoration now waits for the accepted project revision to render before
  resolving a remounted row, preserving later unrelated/project focus.

### Data, migrations and compatibility

Patch increment fixes released presentation/focus defects without a new public
capability or breaking data/API behavior. All five version sources advance to
0.12.1 without dependency changes. No new endpoint, schema, migration, scientific
math, history action or durable preference; head 0013 and contract majors 1 remain.
Original uploads, all conformers, unselected data, captured previews and submitted
jobs retain existing behavior. Navigation changes only the camera. Archives stay
current-state snapshots without portable history. Recent 0.11.0/0.12.0 archive
metadata joins the existing round-trip matrix; actual tagged 0.12.0 reader
accepts final 0.12.1 exact coordinates/originals, retained batch history,
save/reexport, archives and unchanged jobs. Complete candidate and exact merged
gates pass.
Rollback to the qualified 0.12.0 reader requires no schema downgrade/data stripping.

### Verification and review

The [approved correction contract](plans/issue-46-compact-transform-controls.md)
records exact commands/timings, diagnostics and scope decisions. Complete clean
candidate `f437c31767cd44be435d829ca4fb9ad033049214` passes **400 Python, 173 frontend, eight supervisor and
159 browser tests / 43 intentional layout skips**, zero failures/flakes/retries.
Frozen installs/fresh migration 0013/Ruff/mypy/web lint/types/build all pass.
Native first previews 145.0/37.6 ms, exact coordinate Cancel 18.1/19.7 ms and
longest tasks 130/0 ms pass unchanged 500/500/750 ms budgets; each case
retains six ownership cycles, first/latest two frames per 40 submissions, max one
active update, exact restoration and no molecular requests. Surface regeneration
is measured separately.

Coverage includes natural repeated Space without injected canvas focus, guarded
mouse return, latest-plane translation, exact transaction/history, interrupted
input, direct Help/More switching and focused Escape, true CDP touch, both themes/
scoped axe, 44 px mobile/320 px targets and actual 100%/200% Chrome zoom with
primary-action hit testing. Historical 0.12.0 tests manually refocused the canvas;
that missed natural-focus defect is now covered. Review findings were reproduced
and corrected before qualification. Full-diff review is local, not independent.
[PR #50](https://github.com/ManuelSe/Neistra/pull/50), exact merged
`39d5c7b4c142ffb6d327f3ed0eebbc4ce8eb4cda`, annotated tag/
[release v0.12.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.12.1), downloaded
verification bytes and the
[issue correction reply](https://github.com/ManuelSe/Neistra/issues/46#issuecomment-6112208278)
are verified. Exact merged qualification repeats the candidate counts and budgets;
commands and publication audit are linked from the contract.

### Limitations and scope decisions

Movement remains unconstrained and can distort bonds or create clashes; no repair,
minimization or docking validation. Qualification uses pinned Chromium/SwiftShader
and emulated Pixel 7, not physical-device or universal browser certification.
Existing Alembic and lazy Mol* bundle advisories remain. Space is fixable, so new
Shift/Ctrl shortcuts are rejected to avoid existing pan/translation conflicts.
Gizmos, durable/custom bindings, gesture transfer and broader device certification
remain deferred from the original contract; no speculative follow-up issue.



## 0.12.0 - 2026-10-11

### Viewer transformation workflow

- Start Move selection from a clearly separate viewer bar or the existing Transform
  inspector. Captured atom/hidden counts, Apply and Cancel remain above the viewer;
  More holds sensitivity, touch/keyboard Rotate/Translate/Depth, steps and limits.
- Mouse left drag always rotates; right or Ctrl-left drag translates in the current
  screen plane, independent of secondary-tool preferences. Defaults reset each session.
- Hold unmodified Space on the movement canvas for native camera orbit/pan/zoom;
  releasing it resumes positioning using the updated view. Adjust view / Resume
  transform provides the approved touch/keyboard alternative. Explicit toggle and
  held Space combine without losing the preview or captured selection.

### Input lifecycle, accessibility and fixes

- Native buttons/fields/disclosures/modals retain Space. Focus departure clears
  held Space; blur, hidden documents, modal takeover, phase exit and remount clear
  navigation. Valid previews and latest camera survive responsive remounts.
- Ownership changes end the gesture at its accepted pose/camera. Old held-pointer
  continuations and compatibility releases cannot leak into picking; pre-session
  native navigation keys are released at handoff; fresh drags
  resume. Selection clearing, implicit focus and styling remain suspended.
- Secondary tools scroll independently so primary actions remain reachable. Keep
  touch controls at least 44 CSS px, theme contrast, named status/focus and real
  200% zoom behavior. Existing viewer errors now sit clearly in the header stack;
  the styling palette fits available viewport space alongside the taller header.

### Scientific behavior, data and compatibility

- Preserve the existing proper rigid all-conformer/multi-entry transform, carried
  centroid pivot, complete hidden membership, unchanged unselected state/originals,
  no-op preservation, single atomic Apply/undo/redo and exact Cancel. Preview and
  camera changes do not submit jobs, refetch molecular projections or commit data.
- No API, history vocabulary, persisted preference, archive or database change.
  Migration head remains 0013; contract majors remain 1. The actual v0.11.0 reader
  checks final 0.12.0 coordinates, original hashes, retained batch history,
  save/reexport, current-state archives (without portable history) and unchanged jobs.
- Minor SemVer increment adds public functionality without incompatible data/API
  changes. All five authoritative versions agree; no unrelated dependency update.

### Verification and review

The [approved issue #46 plan](plans/issue-46-viewer-transform-toolbar.md) records
checkpoint commands, diagnostics/corrections and release evidence.
C1–C4 qualify native perspective/orthographic navigation/updated-plane movement,
exact state/history, interruption, true emulated touch, both themes/scoped axe,
actual 100%/200% zoom, inspected screenshots, scientific/archive/migration checks
and actual preceding-release readers. Clean candidate `545d3553557a8b442b45e9b37a14259751360aba` passes the complete
release gate: **398 Python, 169 frontend, eight supervisor and 155 browser tests /
43 intentional skips**, zero failures/flakes/retries; frozen installs/fresh0013,
Ruff/mypy/lint/types/build pass. Exact merged `427c050b32c5ae361c7c9da042616a5266600dcd` repeats the same complete
gates; final actual 0.11.0 reader qualification passes. [PR #47](https://github.com/ManuelSe/Neistra/pull/47), annotated
tag/[release v0.12.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.12.0), downloaded verification bytes and
[issue closeout](https://github.com/ManuelSe/Neistra/issues/46#issuecomment-6102912003) are verified. Exact commands/timings and native
performance are linked from the plan; final cleanup audit is maintained in the reply.

C4 native first preview 144.5/26.7 ms, exact Cancel 14.2/14.7 ms and longest task 125/0
observed ms pass unchanged 500/500/750 ms budgets. Six ownership cycles per case,
two rendered frames per 40-frame burst, one active update, exact restoration and
zero molecular requests pass. Surface restoration 18.9 ms/full regeneration 1074 ms
are separate. Review is local, not independent; Codex was requested without a returned review.

### Deferred scope and known limitations

Continuous transfer of an already-held drag is deferred; fresh gestures avoid
jumps. Gizmos, pivot markers, custom/durable bindings, scientific constraints and
broader-device certification are outside this issue; no speculative follow-up.
Restarting movement to adjust the view and removing depth/touch/keyboard/numerical
capabilities were rejected because they lose state or useful existing workflows.

Movement remains unconstrained: it can distort crossing bonds or create clashes,
without minimization, chemistry repair or docking validation. Qualification uses
pinned Chromium/SwiftShader and emulated Pixel 7, not physical-device certification.
Existing Alembic and lazy Mol* size advisories remain; historical migration
restrictions for older pocket/visibility schemas still apply.

## 0.11.0 - 2026-10-09

### Highlights and gestures

- Select atoms and open **Transform → Move selection**. Primary drag rotates;
  secondary/Ctrl drag translates in the screen plane. Explicit Rotate/Translate/
  Depth modes, sensitivity and named steps serve keyboard and touch users.
- Capture the complete canonical selection across entries, including hidden
  targets. Rotation uses the captured centroid carried by accumulated translation;
  all entries/conformers receive the same proper world-space rigid transform.
- Hold camera orientation/target during movement; wheel/named zoom remains usable.
  Responsive viewer remounts preserve the temporary pose and held camera.

### Apply, Cancel and fixes

- Multiple drags create one atomic Apply and one undo/redo command. Pointer release
  ends only the drag. Cancel/Escape restores exact captured coordinates; no-op
  preserves revision, artifacts, timestamps, history and redo.
- Task/selection/project changes discard unapplied movement with feedback. Closing
  the inspector alone retains it; dialogs/drawers own their focus and Escape.
- Conflicting/ambiguous requests block replay until captured-project reconciliation.
  Late results cannot revive previews or leak feedback into another project.
- Bounded first/latest rendering avoids queued stale frames. Selected-atom mesh
  cues avoid first-use impostor shader stalls. Surfaces/pockets suspend and restore;
  measurement values visibly pause, then recalculate from authoritative state.

- Restore focus to the replacement structure row after direct membership actions,
  coordinated with menu teardown and guarded by the captured project.

### API, persisted data and compatibility

- Additive `POST /api/v1/projects/{project_id}/selection-transform` accepts a finite
  proper rotation matrix, affine translation, captured selection and expected
  revision. Reject invalid whole batches before writes; numerical endpoints remain.
- No new migration: head remains **0013**; project/normalized/API/archive majors
  remain **1**. Reuse existing coordinate forward/inverse action vocabulary.
  No persisted session/draft or new job type; original uploads, connectivity,
  unselected state and immutable submitted job inputs remain unchanged.
- Applied state survives save/reload/API restart, molecular exports at their
  existing format precision, and exact current-state archives. Archives omit
  portable history. Actual **v0.10.0** reader qualification covers retained batch
  undo/redo, transformed artifacts, save/reexport, archive import and unchanged jobs.
  Readers predating pocket/visibility retain existing limitations; do not strip data.

### Verification and review

The [approved issue #4 plan](plans/issue-4-interactive-selection-transform.md)
records exact checkpoint evidence, both projections, hidden multi-entry targets,
lifecycle/conflict cases, light/dark scoped axe, keyboard/touch, actual 100%/200%
Chrome zoom and inspected screenshots.

Clean corrected candidate `74ced0225ac6520311de8fa5b4726274bf4c8b91` passes the complete README/DEVELOPMENT release gate: **398 Python, 164 frontend / 37 files, 8 supervisor and 138 browser tests / 42 intentional layout skips**, zero failed/flaky cases or configured retries (22.9 minutes). Frozen uv/pnpm installs, fresh migration through 0013, Ruff, mypy (54 files), frontend lint/typecheck, production build (3388 modules) and diff check pass.

Native ordinary 1STP protein-fragment/ligand first preview **132.2/42.6 ms**, exact coordinate Cancel **11.3/14.8 ms**, longest task **115 ms** pass unchanged budgets (preview/Cancel <500 ms, task <750 ms). Each 40-frame burst renders two frames, max active one, exact restoration and zero preview requests. Surface coordinate Cancel **14.1 ms** and regeneration **1056.5 ms** are accounted separately. Actual v0.10.0 reader accepts 0.11.0 data and retained undo/redo, save/reexport and archive import.

Final full-diff review covers proper matrix/atomic batches, canonical copied targets/all conformers/no-op/history, immutable provenance, numerical-preview ownership (D-081), membership/menu focus teardown (D-082), async/context failures, camera/queue/remount lifecycle, surface/measurement/visibility behavior, accessibility/performance, compatibility, versions and approved scope. All consequential findings are corrected and qualified. Review is **local, not independent**. Existing Alembic/bundle advisories and scientific/emulated-device limits remain. No migration or speculative follow-up issue is needed.

Published through [PR #43](https://github.com/ManuelSe/Neistra/pull/43) and [release v0.11.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.11.0) on `4ed61264d9006f81ca528bf42c0c21594121a55b`. The exact merged gate repeats **398 Python, 164 frontend, 8 supervisor and 138 browser tests / 42 intentional skips**, zero failures/flakes/retries. Annotated tag target and downloaded verification-report bytes are verified. [Issue closeout](https://github.com/ManuelSe/Neistra/issues/4#issuecomment-6085403742) records final cleanup. Codex review was requested without a returned review; the completed review is local, not independent.

### Scientific limitations and deferred scope

Movement is manual and unconstrained; partial selections can distort crossing
bonds and create clashes. Missing bond records do not prove safety. No repair,
minimization, preparation, scoring, alignment or docking is implied.

A pivot fixed at the original world location is rejected in favor of the
translated centroid; separate Exit is redundant with Apply/Cancel. Optional pivot
markers, extra launchers and live Euler-field synchronization are deferred to keep
one coherent workflow. Specialized manipulators, persisted drafts, physical-device
and cross-browser certification remain outside scope. No speculative follow-up
issue is created. Qualification uses pinned Chromium/SwiftShader and Pixel 7
emulation; performance is a host regression gate, not a universal guarantee.
Existing lazy Mol* chunk and Alembic configuration advisories remain.


## 0.10.0 - 2026-10-09

### Highlights

- Move complete structures into existing groups, between groups or back to
  Ungrouped. Select entries, open a row's Actions menu and choose **Move to group…**,
  **Remove from group** or **Add to new group**. Desktop grip handles perform the
  same batch command; keyboard and touch use named explicit controls.
- Scope is captured at activation and includes highlighted structures hidden by
  filters. A partial atom selection still moves its complete entry and remains
  unchanged. Duplicate stored names get distinct destination display labels.

### Membership and sorting semantics

- Empty groups remain reusable after moves, ungrouping and final-entry deletion.
  Filtered rows keep group headings accessible; heading counts show matching rows.
- Each changed batch makes one undoable command; same-destination actions make
  no revision/history/timestamp change and preserve redo. Locked entries can move.
- Existing name/type/atom-count/modified sorts retain deterministic ties.
  There is no persisted manual insertion order; undo restores derived placement.

### Fixes

- Response-derived dirty flags preserve entry timestamps through reads and
  checkpoint saves. Membership preserves Modified-sort keys (D-072/D-073).
- Late membership success/conflict feedback, refetch and focus stay with the
  captured project when users switch workspaces (D-074).

### Persistence and compatibility

- The revisioned `POST /api/v1/projects/{project_id}/group-membership` endpoint is
  additive. It rejects invalid whole batches and stale revisions before writes.
- No new migration: head remains 0013 and API/project/normalized/archive schema
  majors remain 1. Existing `group_id`, EntryGroup records and `entries.group`
  action payloads retain their shape. Archives remap IDs and capture current state;
  undo history remains local. Empty destinations and original bytes round-trip.
- Organization preserves molecular artifacts, modified-date entry timestamps,
  viewer state and job provenance. Dirty state remains checkpoint-derived (D-072/D-073).
- Reverting this feature to 0.9.0 needs no data stripping or schema downgrade.
  Existing limits for readers predating pocket/visibility support still apply.

### Verification and review

The [approved issue #9 plan](plans/issue-9-structure-group-membership.md) records
checkpoint evidence for atomicity/history/restart/archive tests, component/viewer
instrumentation, native desktop dragging, Pixel 7 explicit workflows, light/dark
scoped axe and real 100%/200% zoom. Clean candidate qualification passes
**379 Python, 134 frontend, 8 supervisor and
115 browser tests / 41 intentional layout skips**, with zero failed/flaky cases
in the final run. Exact merged qualification also passes the same complete gate on
`cad24628d9221fef26f667eae4275ab23438841f`; the annotated tag and
[release](https://github.com/ManuelSe/Neistra/releases/tag/v0.10.0) are verified. The
[published verification report](https://github.com/ManuelSe/Neistra/releases/download/v0.10.0/neistra-0.10.0-verification.json)
records both gates and exact evidence. Earlier diagnostic failures
are separate from passing release evidence.
Local review is identified accurately; it is not claimed as independent review.

### Scientific limitations and deferred scope

Grouping is organization, not molecular classification, extraction, preparation
or validation. It preserves coordinates, atom identity, selection, camera,
representations, surfaces and job inputs. Pixel 7 evidence is emulation, not
physical-device or cross-browser certification. The existing lazy Mol* chunk-size
advisory and Alembic configuration deprecation remain.

Automatic empty-group deletion is rejected so destinations stay reusable.
Manual order, saved sort/filter preferences, live tab synchronization, touch drag,
keyboard drag simulation and group lifecycle management are deferred. Nested,
multiple and automatic membership are out of scope. Component naming/classification
remains #20; extraction/subset export remains #21; no speculative follow-up is created.

## 0.9.0 - 2026-09-15

### Highlights

- Create a saved protein pocket view from captured ligand or site atoms through
  **Surface options → Pocket…**. Choose a receptor, set a 2–12 Å radius (5 Å
  default), and Apply. Use selection explicitly replaces captured seeds.
- Keep the existing compact palette: no permanent pocket row or layer list.
  Remove works with no selection; scenes retain alternate views.
- Fragment and Pocket have independent Cancel/Retry actions while sharing one
  bounded worker queue. Hidden seeds supply current coordinates without becoming
  visible.

### Scientific definition and limits

Pocket-v1 computes the complete current protein molecular surface with native
physical radii, a 1.4 Å probe, 0.5 Å grid and 36 probe positions. It keeps whole
triangles whose centroids are within the radius of any captured seed center.
Vertices, normals, winding, colors and picking retain receptor ownership.
Cut edges stay open; disconnected and empty patches are valid.

Supplied protein hydrogens contribute regardless of atomic display settings.
Separately classified ligands, water, ions and cofactors are excluded from receptor
context. Atomic hiding does not reshape the pocket; isolation filters owner
triangles without truncating calculation context. No alignment, preparation,
automatic cavity detection, volume/area/scoring or binding significance is implied.

### Fixes and lifecycle

Seed/receptor coordinate previews suppress obsolete pockets; cancel restores
committed geometry and commit regenerates from current coordinates. Already-applied
coordinate commits avoid duplicate invalidation. Current selection, colors and
camera do not silently retarget saved seeds. Topology/entry deletion prunes seeds
reversibly across owners and scenes; the last seed clears the pocket. Empty protein
context retains valid seed intent and still permits removal.

### Persisted data, migration and compatibility

Migration **0013** adds nullable pocket definitions at every documented live,
checkpoint, scene and forward/inverse settings path. Back up the database and
artifacts before upgrading. Downgrade to 0012 refuses any non-null retained pocket
before writing; removing the live view does not erase history. Restore a pre-upgrade
backup when a lossless downgrade refuses.

The revisioned selection-pocket-surface API provides exact no-ops and undo/redo.
Archives remap all exported entry/scene seed references and derive an imported
checkpoint. D-035/D-069 preserve current-state archives; command history is not
portable. API/project/archive/normalized majors remain 1. Prior archives default
null; older readers are unsupported for pocket-bearing archives. Original bytes,
normalized scientific artifacts, supplied conformers and warnings remain intact.

### Verification

C3 qualification passes 124 frontend tests and 30 pocket API tests, plus the full
focused browser matrix (33 passed / 9 intentional layout skips). The final UI
review retest passes three workflows / one layout skip. Native geometry, actual
colors/picking, hidden-seed coordinate dependencies, migration paths, archives,
light/dark accessibility and actual browser zoom are covered.

Clean candidate `18d8cf3` passes the complete gate: **366 Python, 125 frontend,
8 supervisor and 104 browser tests / 40 intentional layout skips**, frozen installs,
fresh migration 0013, lint/type/build and clean-tree checks, with zero failures or
flaky browser cases. The exact merged-master gate remains required before tag and
publication. Final commands, commits and results are recorded in the
[feature plan](plans/issue-36-pocket-surfaces.md) and release verification attachment.

### Scope decisions and follow-up work

This is the approved seed-centered, protein-only, one-pocket-per-receptor slice.
Automatic cavity discovery/ranking, custom nonprotein context, multiple managed
pocket layers, mesh export and analytical metrics remain deferred or rejected as
claims for this feature. They require separate scientific/product work; no
speculative follow-up issues were created. Classification #20 and coordinate-subset
export #21 remain separate.

The release is a **minor** increment: additive visible functionality, an additive
revisioned endpoint and a nullable persisted setting, with existing behavior and
prior-project/archive readers preserved in the new application. It does not require
a major or prerelease increment.


## 0.8.0 - 2026-09-14

### Highlights

- Hide or show arbitrary selected atom detail with one compact sixth tile. Mixed
  selections use Hide; Show restores prior styles. Polymer and surface geometry,
  selection, camera and measurements remain independent.
- Apply an atomic representation or Reset to reveal its target in the same saved
  command. Hidden atoms remain selectable through hierarchy, queries and visible
  polymer/surface picks; atom labels and incident atomic bonds are hidden.
- Generate larger whole-protein fragment surfaces with coordinated resource limits
  and staged native allocation accounting. Reuse immutable geometry inputs and
  allocate worker buffers only for calculations that are actually needed.

### Fixes and performance

Raise effective atom capacity to 100,000, padded grid cells to 64 million, mesh
allocation to 512 MiB, retained output to 1 GiB, accounted working buffers to 2 GiB
and calculation deadline to 120 seconds. Retain one worker and the existing
250,000-atom parent-entry degradation. Cancellation, retry and truthful fallback
remain available; limits are allocation policies, not browser/GPU heap ceilings.

Pinned whole 6VXX (23,694 atoms) and 1AON (58,870 atoms), plus a synthetic 100,000-atom
case, render within the approved desktop/Pixel 7 emulation gates. Qualification,
process memory and exact timings are in [Performance](PERFORMANCE.md); no physical
phone or arbitrary-hardware performance guarantee is implied.

### Persisted data, migration and compatibility

Migration **0012** defaults `selection_hidden_atoms` to `[]` in live entries,
checkpoints, scenes and retained forward/inverse commands. Back up before upgrade.
Downgrade to 0011 is allowed only when **every retained mask is empty**; showing
current atoms does not erase history. Refusal validates all retained locations
before writing. Otherwise restore the pre-upgrade backup.

The revision-checked, multi-entry `selection-atom-visibility` API supports exact
Hide/Show with no-op preservation. Generic settings updates cannot change masks.
Topology deletion prunes references reversibly; new atoms do not inherit hiding.
API/project/archive/normalized schema majors remain 1. New readers accept older
archives with absent masks; older readers are unsupported for visibility-bearing
archives. Original bytes, coordinates, bonds, conformers and warnings are unchanged.
Visible export remains entry-based. This additive user-visible capability warrants
a minor release; all five application version sources advance to 0.8.0.

### Verification

The [approved plan](plans/issue-38-selection-visibility-capacity.md) records exact
checkpoint, complete candidate and merged-commit evidence and publication audit.
Tests cover native incident bonds and unchanged polymers/surfaces, all/partial/
mixed hiding, hidden-atom reselection, cached projections, reload/history/scenes/
archives, every retained migration path, memory boundaries and cancellation.
Both themes, 44 px targets, keyboard interaction, Pixel 7 emulation and actual
100%/200% browser zoom are qualified. Full release gates remain mandatory before
publication; their final counts and commits are recorded with the release.

### Scientific limitations and deferred requests

The molecular-v1 algorithm remains unchanged: selected-fragment context, physical
radii, 1.4 Å probe, 0.5 Å grid and 0.45 opacity. Cut boundaries may create artificial
faces. There is no silent resolution reduction, chemistry repair or unlimited
allocation. Atom hiding does not reshape surfaces. Context-aware pocket patches
follow under approved [#36](https://github.com/ManuelSe/Neistra/issues/36), after
this release. Classification (#20), subset export (#21), adjustable profiles and
automatic cavity discovery remain outside this scope; no speculative issues added.


## 0.7.0 - 2026-09-12

### Highlights

- Add or remove selected atoms from one durable fragment-surface membership per
  entry, directly in the compact Style selection palette. Mixed counts and
  on-demand scientific help keep repeated styling quick.
- Keep atom/polymer representations, existing entry surfaces, selection colors
  (including carbon-only), hydrogen preferences and their resets independent.
  Memberships survive selection changes, saves, undo/redo, scenes and archives.
- Generate fixed-profile molecular surfaces asynchronously in a cancellable worker.
  Reuse geometry for color changes, hide stale geometry during coordinate previews,
  and regenerate for committed coordinates, membership and visibility changes.

### Fixes

- Preserve the application camera across asynchronous empty-scene rebuilds;
  dispose renderer state across cached project switches.
- Retain saved intent on cancellation or resource/worker failure, with explicit
  line fallback and Retry. Report rendering failure accurately if lines also fail.
- Prune deleted atoms reversibly; newly added atoms do not inherit membership.
- Preserve committed coordinates and active previews across visibility/style
  rebuilds without mutating application inputs; avoid redundant measurement
  rebuilds during camera updates and quadratic surface membership counting.

### Persisted data, migration and compatibility

Migration **0011** adds `selection_surface: null` defaults to live entries,
checkpoints, scenes and retained forward/inverse commands. Back up managed data
before upgrading. Downgrade to 0010 is allowed only when **every retained surface
value is null**; removing a visible surface does not erase history or scene values.
Otherwise restore the pre-upgrade backup. Refused downgrades leave state intact.

API/project/archive/normalized schema majors remain 1. The additive
`POST /api/v1/projects/{id}/selection-surface` action is revision-checked and atomic
across entries; no-ops do not create history. New readers accept older archives,
with absent memberships defaulting to null. Older readers are not supported for
new surface-bearing archives. Original uploads, normalized coordinates, bonds,
conformer data and scientific warnings are unchanged by styling. Application
version metadata advances consistently in all five authoritative sources.

### Scientific interpretation and limits

The fixed profile uses selected atoms alone, native physical radii, a 1.4 Å probe,
0.5 Å resolution and 0.45 opacity. Partial residues/cut boundaries can produce
artificial faces: this is **not a patch computed from the surrounding molecule**.
Visibility/isolation and full-projection hydrogen classification filter rendering
without changing membership. Entries do not fuse; entry and selection surfaces can
coexist and overlap. No repair, capping, protonation or conformer resolution occurs.

Limits: one worker per viewer; 20,000 effective atoms; four million padded grid
cells; 64 MiB mesh allocation per surface; 128 MiB retained selection meshes; a
30-second calculation deadline. The existing 250,000-atom parent-entry degradation
remains. These are bounded work/allocation policies, not browser/GPU heap ceilings.

### Verification

The [approved plan](plans/issue-30-selection-surfaces.md) records checkpoint,
full candidate and exact merged-commit gates, review and publication evidence.
Coverage includes analytic geometry, real WebGL element/carbon colors and picking,
partial residues, explicit H, coordinate invalidation, cancellation/retry, upload
failure, per-entry failure isolation, persistence/archive round trips, every
migration retention path, warning/original-byte invariance, keyboard/touch targets,
both themes and actual 100%/200% zoom. Performance and process-memory evidence is
in [Performance](PERFORMANCE.md). Qualification uses pinned Chromium/SwiftShader
and Pixel 7 emulation; physical devices and other engines are not claimed.

### Deferred and rejected requests

Context-aware selected surface patches are tracked in
[#36](https://github.com/ManuelSe/Neistra/issues/36), because they need a separate
scientific contract for context, boundaries and triangle ownership. Adjustable
profiles and additional algorithms are deferred pending need. A generic layer
manager is rejected as unnecessary complexity for this workflow. Classification
expansion (#20) and subset export (#21) remain separate; no mesh export, chemistry
repair or speculative profile/layer follow-ups were added.


## 0.6.1 - 2026-09-11

### Highlights

- Replace the large styling dialog with a compact non-modal palette that stays
  open while selecting atoms and rotating the molecule.
- Apply seven illustrated representation choices and eight color swatches in one
  activation. Preserve All atoms / Carbon only behavior, independent resets and
  explicit custom-color Apply behind Custom….
- Keep hydrogen controls compact and distance expansion/help initially collapsed.
  A live atom count, mixed states, concise feedback and a sticky close header make
  repeated styling easier. Touch controls are at least 44×44 px; narrow/zoomed
  layouts scroll within the palette.

### Fixes

- Capture the selection at command activation and suppress outdated success
  feedback after selecting another target; attribute previous-target errors.
- Serialize palette mutations, reject stale eligibility results, close across
  project switches and preserve outside workspace interaction and focus.
- Constrain the palette to the viewport and track toolbar/panel resizing without
  clipping it to the molecular canvas.

### Persisted data, migration and compatibility

No new migration, public API, project/archive schema or molecular data change.
Migration head remains 0010. v0.6.0 projects and archives remain compatible;
older supported archives retain their existing defaulting behavior. Original
uploads, coordinates, connectivity, chemistry warnings, scenes, history and
appearance assignments retain their established semantics. Only application
version metadata advances to 0.6.1 in all five authoritative sources.

### Verification

The [approved feature plan](plans/issue-34-compact-selection-styling.md) records
checkpoint gates, full candidate/released-commit gates and delivery references.
Coverage includes frontend components, real WebGL carbon/element colors,
explicit-H bounds, hidden-entry expansion, pending-request targeting, live picking
and orbit, persistence/archives, light/dark accessibility, touch sizes and actual
100%/200% zoom. Existing performance budgets remain unchanged. Screenshots and
usage are in [Selection styling](SELECTION_STYLING.md).

### Limitations and deferred work

This is an interface improvement, not a new chemistry or rendering capability.
Expansion still assumes a common Cartesian frame. Hydrogen preferences target
explicit selected H and use available connectivity; they do not infer attached
hydrogens, repair chemistry or determine protonation. Carbon-only assignments
retain the existing explicit element-override semantics. Qualification uses pinned
Chromium/SwiftShader and Pixel 7 emulation, not physical devices or other browsers.
General instructions moved into disclosures; scientific constraints remain
available. Presets, hover previews and new algorithms were deliberately deferred
because they are unnecessary for this workflow correction. Selection-specific
surfaces remain existing follow-up #30; no additional speculative issues were made.


## 0.6.0 - 2026-09-11

Status: [released as v0.6.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.6.0) from verified commit
`b747f0cccdb575d38022d4b42bfb7e8fa2e1c849` (PRs #31 and #32). Detailed evidence:
[feature plan and delivery closeout](plans/issue-29-selection-appearance.md).

### Highlights

Style selection now supports distance expansion, independent solid colors, and
local non-polar-hydrogen preferences in the existing molecular workflow.

### Added

- Expand around selected atoms with a positive cutoff (default 4 Å), to matching
  atoms or complete residues. Retain seeds and orphan matches, with cancellation
  and stale-result protection. Hidden project entries participate without
  becoming visible.
- Set/reset durable solid colors on exact selected atoms using Mol* overpaint.
  Choose All selected atoms or Carbon atoms only; the latter restores native
  element colors on other selected atoms, retaining unrelated assignments.
- Set Show/Hide/Use entry setting for explicit selected hydrogens. Mixed states,
  loading failures, empty targets and master-switch dependencies are explained.
- Reuse existing atomic styles, Backbone and Cartoon; keep each property's reset
  independent. Retain settings through history, duplication, scenes and archives.

### Fixes and display semantics

- Preserve the last valid camera while disposable Mol* scenes rebuild, preventing
  a transient zero-radius camera from reaching scene persistence.
- Local hydrogen preferences override the entry nonpolar setting; master
  hydrogen, component, entry visibility and isolation remain upper bounds.
  Classify on full projected connectivity before any subset filtering.
- Use indexed property membership lookups for selection summaries. Appearance
  changes reuse artifact caches and do not mutate molecular data or selection.

### Scientific limitations

Distance expansion assumes a shared Cartesian frame and supplies no alignment,
periodic geometry, contact classification or binding-site inference. Hydrogen
preferences target explicit selected H, never hydrogens implicitly attached to
selected heavy atoms. Polarity follows the pinned Mol* N/O/S/F/Cl/Br/I-neighbor
convention and available connectivity; there is no chemistry repair, generation
or protonation analysis. Continuous cartoon/surface color boundaries follow
atom-associated primitives. Ligand focus uses heavy atoms when local hydrogen
preferences exist.

### Migration and compatibility

Alembic 0010 defaults both appearance collections in live, checkpoint, scene and
retained command settings. Back up the managed directory, stop API/worker, and
upgrade before restarting. Downgrade refuses loss of non-default appearance in
any retained state, including history. See [migration guidance](DEVELOPMENT.md).

API v1, project/archive/normalized schema 1, immutable originals, scientific
artifacts, `.molweave.zip`, Python modules, plugin identifiers and `MOLWEAVE_*`
configuration remain compatible. Supported older projects and archives remain
readable; older applications are not guaranteed to read new appearance data.
This additive user-visible feature is a minor increment from 0.5.0 to 0.6.0.

### Accessibility and performance

Qualified integrated keyboard workflows and scoped axe checks in both themes on
desktop Chromium and Pixel 7 emulation, plus actual 100%/200% desktop browser zoom.
The established 1STP readiness, interaction, long-task and artifact-request budgets
remain release gates. No cross-browser, hardware-GPU or large-system throughput
certification is implied. The existing lazy Mol* bundle advisory remains.

### Verification

Checkpoint evidence includes domain, API, history/restart, migration/downgrade,
legacy archive, topology, component and real-WebGL tests. Pixel checks verify
actual color application/reset, selected C–H disappearance, polar O–H retention
and master/local precedence for explicit protein and ligand fixtures. The final candidate passed the complete README/DEVELOPMENT release gate:
237 Python tests, 80 frontend tests, eight supervisor tests, and 73 browser
workflows (39 documented layout skips), plus frozen setup, migrations, lint, type
checks and build, including the carbon-only amendment. The same complete gate
passed on the exact merged release commit. An initial
29 ms timing-budget excursion was followed by three passing unchanged isolated
checks and a passing fresh complete gate; no performance limits were relaxed.
Executed results and publication evidence are recorded in the feature plan.

### Deferred work

Selection-specific surfaces are deferred to [#30](https://github.com/ManuelSe/Neistra/issues/30)
for a defensible subset/context geometry, persistence and resource-limit contract.
Existing entry surfaces remain supported. Entry-wide controls were rejected as a
substitute for local controls. Extra color schemes, opacity, labels, presets,
overlays, live previews and duplicate menus are outside this approved scope.
Ligand designation, component classification and subset export remain #11, #20
and #21.

### Neistra presentation since the preceding numbered release

Includes the previously merged Neistra rebrand (PR #28): Sparked N identity,
“Shape molecular structure.” welcome, coordinated themes, responsive controls and
human-facing diagnostics. Private JavaScript packages use Neistra names; persisted
formats and backend identifiers remain compatible. The rebrand itself retained
0.5.0; this release's new version belongs to the selection-appearance feature.

## 0.5.0 - 2026-08-09

Status: released as annotated tag
[`v0.5.0`](https://github.com/ManuelSe/MolWeave/releases/tag/v0.5.0)
from [PR #26](https://github.com/ManuelSe/MolWeave/pull/26), closing
[issue #1](https://github.com/ManuelSe/MolWeave/issues/1)

### Highlights

- Added a durable **Show non-polar hydrogens** preference beneath the existing
  master **Show hydrogens** control, providing all, polar-only, and none modes.
- Applied the mode consistently to protein and ligand projections, inherited
  and exact-selection atomic styles, and surfaces while preserving molecular
  state, original uploaded files, camera, selection, picking, and isolation.
- Added reversible history, checkpoint/reload recovery, named-scene and archive
  persistence, explicit-connectivity scientific fixtures, and responsive
  keyboard-accessible controls.

### Added

- Additive typed `components.nonpolar_hydrogens` state in backend and frontend
  viewer settings, defaulting to `true` for existing projects and archives.
- One centralized effective-mode projection to Mol* for Line, Thin/Thick
  sticks, Ball and stick, Space filling, and Surface layers, including exact
  selection-specific targets.
- Checksum-locked synthetic protein PDB and ligand MOL fixtures with one
  explicit C-bound hydrogen and one explicit O-bound hydrogen each, plus
  unit, integration, migration, component, and real-WebGL qualification.

### Hydrogen display semantics

- With both controls enabled, every explicit hydrogen allowed by the current
  structure and representation is shown. Disabling only non-polar hydrogens
  retains explicit hydrogens bonded to N, O, S, F, Cl, Br, or I and hides
  carbon-bound hydrogens. Disabling the master control hides all hydrogens while
  preserving the dependent preference for later re-enabling.
- Polar-only uses the pinned Mol* 5.11 `non-polar` ignore variant and projected
  bond connectivity. It does not persist a second chemical classification or
  infer attachment from coordinates, atom names, or application component
  labels.
- The existing all/none master setting, application-owned molecular state, and
  disposable Mol* projection architecture were already present and are reused.
  The issue's suggested toggle was adapted to MolWeave's existing Components
  controls rather than adding a separate settings system.

### Scientific limitations

- This is presentation filtering, not hydrogen generation, bond inference,
  protonation or tautomer assignment, pKa estimation, donor/acceptor analysis,
  hydrogen-bond detection, chemistry repair, or docking preparation.
- Atom labels remain independent. Aggregate ligand focus uses heavy atoms in
  polar-only and none modes as a deterministic navigation simplification, not
  as an application-owned polarity classification.
- Automated WebGL evidence covers explicit-connectivity protein and ligand
  fixtures in pinned Chromium/SwiftShader. It does not claim ambiguous or
  missing-bond behavior, every format, cross-browser equivalence, hardware-GPU
  behavior, WebXR, or subjective molecular aesthetics.

### Persistence and migrations

- Alembic `0009` adds the default to live entry, checkpoint, and named-scene
  viewer JSON. Downgrade removes it only while all stored values are `true`;
  otherwise downgrade stops with instructions to re-enable non-polar
  hydrogens, preventing silent preference loss.
- Undo/redo, reload and checkpoint recovery, named-scene application, and
  portable archive export/import preserve the exact setting. Molecular atoms,
  bonds, coordinates, conformers, artifacts, warnings/inferences, and original
  uploaded bytes remain unchanged.

### Accessibility and performance

- Both controls are named native pressed buttons. The dependent control stays
  discoverable with an explained disabled state while the master hides all
  hydrogens; desktop and Pixel 7 keyboard, viewport, overflow, and scoped axe
  workflows pass.
- Toggling rebuilds disposable Mol* representations while restoring camera and
  canonical selection. Repeated changes reuse the artifact-keyed structure
  query; qualification observes one normalized-structure request before reload.
- No incremental-rendering, new large-system latency/GPU-memory budget, or
  screen-reader access to individual WebGL atoms is claimed. Existing reduced-
  detail and manual accessibility boundaries remain in force.

### Verification

- Checkpoints passed Ruff, strict mypy across 50 source files, ESLint,
  TypeScript, all 65 Vitest tests, production build, 27 persistence/migration
  tests, and 17 focused scientific/integration tests.
- Fresh Alembic `0009` browser qualification passed all 6 applicable issue
  workflows with 4 intentional cross-layout skips in 50.6 seconds, covering
  all three modes, protein and ligand behavior, every required representation,
  durability, molecular/original invariance, hydrogen-free input, transient
  state, request reuse, accessibility, and responsive bounds.
- The complete gate passed frozen installs, Alembic `0009 (head)`, Ruff,
  strict mypy across 50 source files, all 209 Python tests, ESLint, TypeScript,
  all 65 Vitest tests, all 7 supervisor tests, the production build, and all 46
  applicable desktop/mobile Playwright workflows with 34 intentional layout
  skips in 9.1 minutes.
- The build keeps Mol* lazy at 966.42 KiB gzip and the initial application at
  154.84 KiB gzip. Complete local diff review findings were fixed and their
  affected frontend/configuration/WebGL checks rerun; no consequential finding
  remains. This review is not claimed as independent.

### Compatibility and deferred work

- This is a backward-compatible minor release from 0.4.0 to 0.5.0. `/api/v1`,
  `ProjectStateV1`, `ProjectManifestV1.schema_version`, archive schema version
  1, and `NormalizedStructureV1.schema_version` remain unchanged. Valid v0.1.0
  through v0.4.0 producer archives remain readable; missing additive fields
  retain all-hydrogen behavior. Older releases do not promise forward import
  of v0.5.0 archives.
- Per-selection and per-representation hydrogen modes and polarity-aware label
  suppression remain deferred pending demonstrated demand and precedence/UI
  design. No speculative follow-up issue is created for them.
- Hydrogen-bond analysis, protonation, pKa, and donor/acceptor analysis remain
  separate scientific workflows; docking preparation remains outside core.
  A new backend chemistry endpoint, persisted inferred attachment, and normalized
  bond rewriting were rejected as unnecessary or scientifically expansive.

## 0.4.0 - 2026-08-09

Status: released as annotated tag
[`v0.4.0`](https://github.com/ManuelSe/MolWeave/releases/tag/v0.4.0)
from [PR #24](https://github.com/ManuelSe/MolWeave/pull/24), closing
[issue #7](https://github.com/ManuelSe/MolWeave/issues/7)

### Highlights

- Added durable representation styling for any exact canonical selection from
  the existing viewer, hierarchy, sequence, inspector, query, or saved-
  selection paths.
- Added five atomic presentation choices—Line, Thin sticks, Thick sticks, Ball
  and stick, and Space filling—plus Backbone and Cartoon for compatible exact
  complete polymer residues.
- Added one accessible **Style selection** workflow with reset, reversible
  history, project/scene/archive persistence, and unchanged camera, current
  selection, picking mode, coordinates, topology, and original uploads.

### Added

- A typed `selection_representations` field in application-owned viewer
  settings and one revisioned project-level apply/reset endpoint that updates a
  multi-entry selection atomically.
- Exact disposable Mol* bundle layers that preserve entry-level presentation,
  component/hydrogen/isolation visibility, independent surfaces, and
  two-selected-endpoint atomic bond boundaries.
- Fixed compatible Thin/Thick stick profiles, authoritative complete-residue
  protein/DNA/RNA validation, frontend availability reasons, topology-deletion
  reconciliation, and scene/history restoration.
- Desktop and Pixel 7 qualification for mixed protein/ligand/residue/ion/water
  styling, exact covalent boundaries, normalized-query reuse, nonblank WebGL,
  keyboard operation, focus restoration, axe, and responsive bounds.

### Styling and replacement semantics

- Atomic and polymer presentation are two independent replacement channels.
  Applying a style removes selected atoms only from other styles in that
  channel, so atomic detail can coexist with polymer context without arbitrary
  layer ordering.
- Reset removes the exact selected atoms from both channels and reveals the
  applicable inherited entry-level representations. Same-style records merge
  and each entry is bounded to seven selection-specific records.
- Backbone and Cartoon reject partial residues, unsupported material, missing
  trace atoms, and mixed-invalid multi-entry requests without partial changes.
  Atomic styles retain exact atom membership and never expand a target across
  a covalent boundary.

### Scientific and viewer boundaries

- Styling changes presentation only; it is not chemistry, structure
  preparation, ligand designation, bond-order interpretation, contact/clash
  analysis, or a modification of molecular artifacts.
- Space filling uses Mol* element-radius rendering. Thin and Thick sticks are
  fixed visual profiles and do not encode bond order, confidence, energy, or
  chemical type.
- Selection-specific layers use element coloring and full opacity. Current
  component and hydrogen visibility plus isolation can hide assigned atoms
  without deleting their durable styles.
- Mol* remains a disposable renderer. Canonical atom identity, validation,
  commands, scenes, archives, camera, and selection remain application-owned.

### Accessibility and performance

- The focusable launcher exposes unavailable reasons through `aria-disabled`;
  the named dialog provides semantic selection counts/groups, pressed/busy
  states, adjacent polymer reasons, and announced outcomes.
- Desktop and Pixel 7 automation covers keyboard application, Escape focus
  restoration, viewport containment, horizontal overflow, and scoped WCAG 2.2
  axe rules. WebGL molecular colors and subjective readability remain within
  the documented manual inspection boundary.
- Styling reuses the artifact-keyed normalized-structure query: repeated
  applications make no per-style structure request. Disposable rebuilds retain
  camera and selection; the existing 250,000-atom reduced-detail behavior and
  lazy Mol* bundle remain unchanged.

### Verification

- Pure domain/schema, API/service, migration, archive, edit-reconciliation,
  viewer-projection, adapter, component, and real-WebGL tests cover assignment
  algebra, compatibility, exact targets, one-revision history, scene/reload,
  immutable originals, camera/selection invariance, accessibility, and query
  reuse.
- Checkpoints passed Ruff, strict mypy, ESLint, TypeScript, up to 61 Vitest
  tests, production builds, 21 focused integration tests, and an affected
  browser matrix with all 11 applicable desktop/mobile workflows passing.
- The complete gate passed frozen installs, Alembic `0008 (head)`, Ruff, strict
  mypy across 49 source files, 201 Python tests, ESLint, TypeScript, 61 Vitest
  tests, 7 supervisor tests, the production build, and all 40 applicable
  desktop/mobile Playwright workflows with 30 intentional cross-layout skips
  in 9.3 minutes.
- The build keeps Mol* lazy at 966.43 KiB gzip and the initial application at
  154.58 KiB gzip. The complete `origin/master...HEAD` review found no
  consequential scope, scientific, persistence, migration, archive,
  accessibility, performance, dead-code, or compatibility issue.

### Compatibility and migrations

- This is a backward-compatible minor release from 0.3.0 to 0.4.0. `/api/v1`,
  `ProjectStateV1`, `ProjectManifestV1.schema_version`,
  `NormalizedStructureV1.schema_version`, and archive schema version 1 remain
  unchanged.
- Alembic `0008` adds an empty selection-representation list to live entry,
  checkpoint, and named-scene viewer JSON. It refuses downgrade while any
  assignment is non-empty, preventing silent data loss; reset those styles
  before an intentional downgrade.
- Valid v0.1.0 through v0.3.0 archives remain readable; a v0.3.0 archive that
  omits the additive field defaults it to empty. v0.4.0 archives preserve
  assignments and original bytes. Older releases do not promise forward import
  of v0.4.0 archives.

### Deferred and follow-up work

- Selection-specific colors, opacity, labels, surfaces, same-channel layering,
  advanced add/remove controls, and presets remain deferred until their
  precedence, editing, persistence, and large-structure behavior are designed.
  No speculative advanced-presentation or preset issue was created solely for
  this release.
- Hydrogen filtering remains covered by issue #1, ligand-of-interest state by
  issue #11, component classification overrides by issue #20, and component
  subset export by issue #21.
- A copied Maestro layout/assets/terminology, a duplicate Ribbon choice,
  context-menu duplication, automatic nearby-component presets, and a duplicate
  Molecule granularity were rejected as proposed. Existing MolWeave hierarchy
  and selection paths provide the bounded workflow instead.

## 0.3.0 - 2026-08-06

Status: released as annotated tag
[`v0.3.0`](https://github.com/ManuelSe/MolWeave/releases/tag/v0.3.0)
from [PR #22](https://github.com/ManuelSe/MolWeave/pull/22), closing
[issue #2](https://github.com/ManuelSe/MolWeave/issues/2)

### Highlights

- Added an expandable per-structure hierarchy for protein, DNA, RNA, other
  polymers, ligands, water, solvent/additives, ions/metals, other heterogens,
  and explicitly unclassified material.
- Added deterministic source-aware component identities and conservative
  classification provenance without making the disposable Mol* viewer an
  authority for molecular state.
- Category and individual component actions now produce the same canonical
  atom selection used by the viewer, inspector, sequence, measurements, saved
  selections, and applicable editing paths.

### Added

- Optional normalized source entity, subchain, polymer-type, and tabulated
  residue-kind facts retained at the macromolecular adapter boundary.
- A typed, read-only `ComponentHierarchyV1` projection on the existing lazy
  structure response, with complete disjoint membership and surfaced fallback
  or ambiguity warnings.
- Hierarchy-owned projection for existing Protein, Ligands, Solvent, and Ions
  visibility settings plus aggregate visible-ligand focus.
- Desktop and Pixel 7 workflows for exact membership, modifier selection,
  camera neutrality, explicit focus, saved-selection reload, durable
  visibility, accessibility, viewport bounds, query reuse, and real WebGL.

### Fixed

- Newly added atoms and hydrogens in a standalone single-residue ligand retain
  that residue, so regenerated component membership does not split them into
  an unclassified component. Ambiguous multi-residue edits still avoid
  inventing membership.

### Scientific behavior and limitations

- Source entity/subchain/polymer facts take precedence. Documented residue and
  element rules are conservative fallbacks; unsupported evidence remains
  visible as unclassified with warnings.
- `ligand` is a putative non-polymer/cofactor class, not a validated binder,
  ligand-of-interest designation, substrate, inhibitor, docking input, or
  functional claim.
- Source component boundaries remain authoritative across explicit covalent
  links because PDB/PDBx connectivity can be incomplete. Detection organizes
  normalized identity; it does not validate or prepare chemistry.
- Durable component labels or reclassification, individual style/visibility,
  ligand-of-interest state, and arbitrary subset extraction/export are not
  included.

### Verification

- Domain, adapter, scientific, integration, archive, API, component, and
  browser evidence covers all ten categories, exact complete membership,
  coordinate-stable IDs, topology regeneration, source/fallback ambiguity,
  immutable originals, and legacy normalized artifacts.
- Checkpoint gates passed Ruff, strict mypy, ESLint, TypeScript, 56 Vitest
  tests, the production build, 35 focused integration tests, and 8 applicable
  hierarchy Playwright workflows with 8 intentional cross-layout skips.
- The complete v0.3.0 release-gate result is recorded in
  `docs/VERIFICATION.md` and the approved issue plan.

### Compatibility and migrations

- This is a backward-compatible minor release from 0.2.1 to 0.3.0.
- `/api/v1`, Alembic head `0007`, `ProjectStateV1`,
  `ProjectManifestV1.schema_version`, `NormalizedStructureV1.schema_version`,
  and archive schema version 1 remain unchanged.
- There is no database, project, selection, scene, job, browser-storage, or
  archive-schema migration. New normalized source fields are optional, and old
  artifacts or archives derive a conservative fallback hierarchy without
  rewrite. Archive round trips retain producer provenance through 0.2.1.

### Accessibility and performance

- Native disclosures and named pressed-state buttons expose counts,
  provenance, and warnings semantically. Keyboard, axe, focus restoration,
  responsive bounds, and horizontal overflow are covered in both layouts.
- The hierarchy reuses the artifact-keyed normalized-structure query and
  derives membership in linear passes plus deterministic sorting. Component
  instance lists remain unmounted until their category is expanded.
- The known large Mol* dependency remains lazy; no hierarchy interaction adds
  a repeated structure request.

### Deferred, rejected, and follow-up work

- Durable component names and classification overrides require a focused data,
  command, archive, and conflict-resolution design and are tracked separately.
- Component subset extraction/export requires an explicit product decision on
  boundary bonds, metadata, provenance, and lossy formats and is tracked
  separately.
- Selection-specific styling remains with issue #7; ligand-of-interest state
  remains with issue #11. Per-component style/visibility controls, speculative
  confidence badges, automatic primary-ligand selection, and docking-specific
  behavior were rejected from this release.

## 0.2.1 - 2026-08-06

Status: released as annotated tag
[`v0.2.1`](https://github.com/ManuelSe/MolWeave/releases/tag/v0.2.1) from
[PR #17](https://github.com/ManuelSe/MolWeave/pull/17)

### Highlights

- Primary mouse and touch activations in the molecular viewer now update
  transient canonical selection without implicitly reframing or resetting the
  camera.
- Unmodified empty-space activation clears a non-empty selection while
  already-empty and modified-empty activation are no-ops.

### Fixed

- Removed primary, modified-primary, and primary-equivalent trigger bindings
  from Mol* camera-focus and representation-focus behavior.
- Preserved Atom, Residue, Chain, and Structure picking plus replace,
  Ctrl/Meta/Shift add, and Alt subtract semantics.

### Interaction behavior

- Mol* remains responsible for hit testing and its click-versus-drag threshold.
  Camera orbit, pan, zoom, secondary behavior, and a drag beyond that threshold
  remain unchanged.
- Focus selection and Fit all visible remain explicit application actions and
  continue to change the camera when invoked.
- Viewer clicks remain transient: they do not issue project commands, mutate
  molecular data, change artifacts or revisions, or refetch normalized
  structures.

### Verification

- Direct interaction tests inspect both configured Mol* focus behaviors,
  exhaust Primary/Trigger activation with every supported modifier, retain
  secondary camera bindings, and cover empty-space policy.
- All 54 frontend unit/component tests pass, together with ESLint, TypeScript,
  and the production build.
- A dedicated real-WebGL matrix passes 2 applicable desktop/mobile workflows
  with 2 intentional cross-layout skips. It covers all seven representations,
  four granularities, modifiers, exact camera invariance, empty clearing and
  no-ops, drag behavior, explicit focus, durable-state equality, request counts,
  and Pixel 7 touch activation.
- Existing viewer-control and synchronized-selection regressions pass 6
  applicable workflows with 6 intentional cross-layout skips.
- The complete release gate passes: frozen Python and JavaScript installs,
  Alembic `0007 (head)`, Ruff, strict mypy across 46 source files, 182 Python
  tests, ESLint, TypeScript, 54 Vitest tests, 7 supervisor tests, the production
  build, and 35 applicable desktop/mobile Playwright workflows. Playwright
  intentionally skips 25 cross-layout cases and completed in 8.3 minutes.
- The production build retains the known non-blocking lazy Mol* chunk warning:
  Mol* is 966.15 KiB gzip and the initial application chunk is 151.14 KiB gzip.

### Compatibility and migrations

- This is a backward-compatible patch release from 0.2.0 to 0.2.1.
- `/api/v1`, Alembic head `0007`, `ProjectStateV1`,
  `ProjectManifestV1.schema_version`, `NormalizedStructureV1`, and archive
  schema version 1 are unchanged.
- There is no database, project, molecular, selection, scene, browser-storage,
  API, or archive-schema migration. Archive round trips retain 0.1.0 and 0.1.1
  provenance and add explicit 0.2.0 producer compatibility evidence.

### Scientific, accessibility, and performance implications

- No atom identity, hierarchy, coordinates, topology, chemistry,
  classification, warning, or inference behavior changes.
- No new control or screen-reader object model is introduced; existing named
  toolbar, inspector, sequence, and selection-summary alternatives remain.
- No new network request or molecular projection is introduced. Removing
  unintended focus animations reduces work on ordinary selection clicks.
- Real-WebGL qualification remains bounded to the repository's pinned
  Chromium/SwiftShader desktop and Pixel 7 projects.

### Deferred and follow-up work

- Molecule/Component picking is not added; issue #2 owns the stable component
  identity and hierarchy model required for that capability.
- Box selection, new context behavior, a second application gesture detector,
  cross-browser qualification, and WebXR remain outside issues #5 and #6.
- No new follow-up issue is required unless qualification identifies a distinct
  device- or gesture-specific defect outside the approved contract.

## 0.2.0 - 2026-08-06

Status: released as annotated tag
[`v0.2.0`](https://github.com/ManuelSe/MolWeave/releases/tag/v0.2.0) from
[PR #15](https://github.com/ManuelSe/MolWeave/pull/15)

### Highlights

- Added an always-visible viewer toolbar with synchronized Atom, Residue,
  Chain, and Structure picking controls on desktop and a compact labelled
  picker on narrow layouts.
- Added Fit all visible, Focus selection, and aggregate Focus visible ligands
  camera actions without opening the advanced inspector or display drawer.

### Added

- Generic typed viewer operations for fitting rendered content and focusing
  canonical `(structure_id, atom_id)` references.
- Context-aware, keyboard-reachable unavailable states with accurate focus and
  hover explanations.
- Real-WebGL desktop and Pixel 7 coverage for synchronized picking, camera
  snapshots, durable-state invariance, accessibility, and responsive bounds.

### Changed

- Focus selection and camera reset moved from the expandable display drawer to
  one stable quick-action surface. Camera reset is now named Fit all visible to
  describe its rendered-scene behavior.
- Persistent success/error notices pass pointer input through to underlying
  application controls except for their own dismiss button.

### Verification

- All 51 frontend unit/component tests pass, including focus-target,
  viewer-adapter, toolbar, structure-loading, and selection-invariance cases.
- The focused viewer-controls matrix passes 5 applicable real-WebGL workflows
  with 5 intentional cross-layout skips; release-hardening passes 5 applicable
  accessibility/responsive/performance workflows with 1 intentional skip.
- Focused archive round-trip coverage passes for both 0.1.0 and 0.1.1 producer
  provenance while retaining exhaustive project, molecular, scene, selection,
  artifact, and original-byte assertions.
- The complete release gate passes: frozen Python and JavaScript installs,
  Alembic `0007 (head)`, Ruff, strict mypy across 46 source files, 181 Python
  tests, ESLint, TypeScript, 51 Vitest tests, 7 supervisor tests, the production
  build, and 33 applicable desktop/mobile Playwright workflows. Playwright
  intentionally skips 23 cross-layout cases and completed in 7.9 minutes.
- The production build retains the known non-blocking lazy Mol* chunk warning:
  Mol* is 965.86 KiB gzip and the initial application chunk is 151.14 KiB gzip.

### Compatibility and migrations

- This is a backward-compatible minor release from 0.1.1 to 0.2.0.
- `/api/v1`, Alembic head `0007`, `ProjectStateV1`,
  `ProjectManifestV1.schema_version`, and `NormalizedStructureV1` are unchanged.
- There is no database, project, molecular, selection, scene, browser-storage,
  or archive migration. Valid 0.1.0 and 0.1.1 archives remain importable;
  0.2.0 archives retain manifest schema version 1.
- Picking mode, toolbar state, and ordinary camera navigation remain transient
  and are not written to projects, commands, checkpoints, scenes, or archives.

### Scientific and accessibility limitations

- Focus visible ligands frames all currently rendered atoms already classified
  as ligand by normalized application state. It does not infer, reclassify,
  rank, or designate a ligand of interest; ambiguous and unknown components are
  excluded.
- Individual atoms in the WebGL canvas are not exposed as screen-reader
  objects. Named controls, pressed/selected state, unavailable reasons,
  selection summaries, and inspector/sequence alternatives remain available.

### Deferred and follow-up work

- Per-ligand choice and broader component identity/reclassification remain with
  issues #2 and #11; this release deliberately aggregates all visible
  classified ligands.
- Durable picking mode, global picking shortcuts, active-ligand guessing, and
  changes to viewer click/drag/orbit semantics remain outside issue #3.

## 0.1.1 - 2026-08-05

Status: released as annotated tag
[`v0.1.1`](https://github.com/ManuelSe/MolWeave/releases/tag/v0.1.1) from
[PR #13](https://github.com/ManuelSe/MolWeave/pull/13)

### Highlights

- Mol* now initializes its opaque Canvas3D background from the persisted
  MolWeave light or dark workspace theme.
- Theme consistency is protected across lazy startup, structure loading,
  topology replacement, responsive viewer remounts, and same-profile project
  restoration in another page.

### Fixed

- Fixed restored dark mode displaying Mol*'s light default because the former
  initialization callback ran before Canvas3D existed.
- Buffered theme changes that occur during lazy viewer startup are reapplied to
  the mounted renderer without rebuilding molecular structures.

### Verification

- Focused frontend tests, lint, type-checking, and production build pass.
- A dedicated desktop Chromium workflow verifies real WebGL corner-pixel
  luminance and state invariants for every approved lifecycle boundary.
- Archive round-trip and safety suites verify required semantic-version
  provenance, unchanged schema rejection, and 0.1.0 import compatibility.
- The complete release gate passed: frozen dependency installation, Alembic
  `0007 (head)`, Ruff, strict mypy, 180 Python tests, ESLint, TypeScript, 45
  Vitest tests, 7 supervisor tests, the production build, and 30 applicable
  desktop/mobile Playwright workflows. Playwright intentionally skipped 20
  cross-layout cases and completed in 7.6 minutes.
- The production build retains the existing lazy Mol* chunk warning; Mol* is
  about 965.86 KiB gzip and the initial application chunk is 150.15 KiB gzip.

### Compatibility and migrations

- This is a backward-compatible patch from 0.1.0 to 0.1.1.
- `/api/v1`, Alembic head `0007`, `ProjectStateV1`,
  `ProjectManifestV1.schema_version`, and `NormalizedStructureV1` are unchanged.
- There is no database, project, molecular, selection, scene, browser-storage,
  or archive migration.
- Valid 0.1.0 archives remain importable. Archive application version is
  validated producer provenance; schema version governs structural
  compatibility.

### Known limitations

- Real viewer lifecycle regression coverage is intentionally desktop Chromium
  with pinned SwiftShader WebGL; the approved fix adds no cross-browser theme
  matrix.
- Existing molecular, scientific, performance, and demonstration-plugin
  limitations documented for v0.1 remain unchanged.

### Deferred and follow-up work

- System-derived, custom, per-project, per-scene, or per-structure viewer themes
  remain outside issue #8.
- New routing/open-in-new-tab controls and unrelated camera, viewer-style, and
  grouping requests remain outside this patch.
- No follow-up issue is required for the approved scope unless release review
  identifies a distinct defect.
