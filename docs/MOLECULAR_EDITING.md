# Molecular editing

## Check and correct a site

In **Ligand information**, expand **Chemistry**. For larger reports,
filter by atom name or ID. **Locate** frames a visible site without changing selection. **Edit charge**
and **Edit order** open the corresponding editor control. You can also
select one atom or both bond endpoints in **Edit molecule**. The ligand
view lists up to 200 sites, prioritizing conflicts. Select individual
atoms to inspect sites beyond the list.

Enter an absolute formal charge (including zero) or choose a bond order
to keep that assignment. Choosing unknown deliberately leaves the value
open and may prevent a calculation. **Use automatic** releases a choice.
Use **Undo** and **Redo** to revisit the prior decisions and geometry.

For example, with prepared 3TDA, designate PN0 A503 and change H181 on
C18 to carbon. Inspect the resulting three H and the updated drawing
and mass in the same ligand panel. A display setting may hide explicit
H. Local maintenance uses the available evidence and reports unsupported
sites. Deleting an H suppresses automatic replacement at its parent.
Add or complete H to resume maintenance. Review warnings at ambiguous
sites before using the model for calculations.


The compact reliability and geometry workflows follow the
[issue #147 contract](plans/issue-147-structure-editor-reliability.md).
The direct atom/bond workflow follows the
[issue #92 contract](plans/issue-92-automatic-hydrogen-editing.md), extending the
[issue #74 foundation](plans/issue-74-direct-molecular-modeling.md).

Select atoms, open **Edit molecule** beside **Transform selection**, and use
**Atoms** or **Bonds**. Direct editing works on incomplete normalized structures
regardless of input format, navigation classification, component boundaries or
conformer count. Covalent ligand/protein links within an entry are editable.
Select current canonical atoms in one unlocked entry; finish active movement
before editing. Selection, camera and molecular state remain separate.

Element shortcuts cover C/N/O/S/F/Cl/Br/I; **Advanced atom details** offers
all 118 recognized element symbols and absolute integer charge assignment, including
**Set charge unknown**. The source retains unknown values. The editor can
use an inferred working charge or order. The q± shortcuts need a displayed
charge. Element assignment keeps the selected atom's identity. Substitution
at terminal H can move the site along its original bond direction to fit
the new element. **Delete selected atoms**
removes selected atoms and their incident bonds, plus terminal H whose sole
canonical neighbor is a deleted heavy atom. Hidden H follow the same rule.
Ambiguous bridging H and missing connectivity are not guessed. Explicit H deletion
does not immediately refill its parent or infer a charge change. Deleting the
last atom retains an empty, saveable entry.

In **Bonds**, select any two distinct atoms in one entry, including H, using a
native bond pick or additive atom selection. Create, break or assign unknown,
single, double, triple or aromatic order. Broken aromatic graphs and unusual
valence are allowed as draft states. No proximity, closed-component or whole-
molecule sanitization test blocks these direct operations. **Break bond** can
also remove native inferred display connectivity absent from authoritative bond
records; its exclusion persists across reload and Undo/Redo.

Direct edits preserve unrelated records, coordinates, original uploaded bytes and
source facts. They invalidate computed chemistry descriptors, clear affected
unjustified stereo labels and attach review warnings. Disconnected bond stereo remains; bond labels in an edited connected graph are
conservatively cleared because remote substituent priorities can change. Unaffected
local tetrahedral tags remain.
An unvalidated draft is not a protonation, preparation or optimized-geometry claim.
Source labels/properties can describe the original rather than modified chemistry.
Viewer projection displays drafts independently of chemical-format export.

**+H** immediately adds exactly one hydrogen to one selected heavy atom using
bounded C/N/O/S rules. There is no count, geometry or orientation configuration,
completion launcher or hydrogen-policy preference. The atom's charge and the new
H publish together; unsupported requests leave the molecule unchanged. See the
[finite chemistry table](SCIENTIFIC_LIMITATIONS.md) and the +H details below.

The editor's H icon uses the same **Show non-polar hydrogens** toggle and
**Use entry hydrogen setting** reset as selection styling. It targets selected
existing H plus existing H directly bonded to selected heavy atoms, including
hidden H, without changing molecular selection. All→Polar, Polar/Mixed→All and
Reset apply only to that target. These are appearance commands with Undo/Redo;
no atoms or bonds are created. The master Show hydrogens setting, atomic
representations, entry/component visibility, isolation and explicit atom hiding
remain independent gates; a master-off explanation stays visible.

Use **New molecule** in the project browser or empty-project view to name an entry
and choose its first element/charge. Carbon/zero defaults are visible; unknown
charge is explicit. The first atom starts at the origin and becomes focused and
selected only while its response still owns the active project visit/selection.
Creation is one Undo/Redo command. There is no original-file download for a
structure created in the application. Closing while creation is pending prevents
a late UI takeover; a result already stored remains in its original project.

In **Atoms → Add atom**, choose the added element and absolute charge (or unknown),
then **Preview atom**. This attaches to one selected atom with automatic local H
maintenance.
For an empty entry, choose **Target entry** explicitly and preview its first
atom at the origin. Deleting the last atom leaves that entry available for rebuilding;
there is no fallback to another loaded entry. The advanced inspector can also add
an explicitly positioned disconnected atom; its target must be chosen explicitly.

In **Fragments**, select a heavy atom to attach methyl, ethyl, hydroxyl, amino,
carboxylic acid, phenyl, cyclopropyl, cyclobutyl, cyclopentyl, cyclohexyl or
methoxy, or select a terminal explicit H to replace it. Terminal H
replacement needs an explicit heavy parent, but not complete charge/order chemistry.
The parent stays fixed; supported local H may be added, removed or repositioned. Replacement consumes H identity
and maps it to the new root; ordinary element assignment instead retains identity.
All new records inherit their anchor's valid residue membership and alternate-site
label; terminal-H replacement prefers that H's alternate label.

A cyan, nonpickable **Placement preview** shows proposed atoms/bonds. The panel
collapses to a compact inspection bar at the bottom of the workspace so the
proposal stays visible. Preparing, readiness, warning count and partial H status
remain visible on that bar. **Details** opens the full reports before deliberate
Apply; **Placement tools** restores inputs and warnings;
**Inspect placement** returns to the bar without recomputing. Use **Next
direction** to cycle six local directions and **Rotate fragment** for six60-degree
turns. **Apply placement** recomputes and saves one command; **Cancel placement**
discards the proposal without an artifact/history/allocator change. Selection,
project visit, revision/artifact, input or tool/movement changes invalidate
it. Ghosts are not molecular atoms and cannot become canonical operands. Normal
canvas/camera gestures and explicit Transform remain available.

The eleven fixed methyl-capped templates are embedded (ETKDGv3, seed690,
at most200 iterations); the parent is never embedded or minimized. Proper rigid
transforms retain template geometry. Six torsions compare distance to retained
material, with deterministic first-best ties, followed by a user turn offset.
Each conformer gets new coordinates without moving retained points. Overlap and
unoptimized geometry warn rather than block the requested draft. This is not
proof of favorable geometry, protonation or force-field readiness.

**Geometry** captures the exact current selection for existing move/rotate and
Quick or Advanced minimization setup. Opening setup does not execute a calculation.
A changed project, selection or artifact requires opening it again. Existing
movement or unapplied minimization must finish or be cancelled first.

**Rotate bond** accepts two endpoints of a supported ligand's known nonaromatic,
acyclic single bond with nonterminal sides. Choose the moving endpoint and relative
angle, then preview. The qualified summary shows fixed→moving axis orientation,
signed degrees and complete moving/fixed counts, including hidden H. Each conformer
uses its own axis. Both axis atoms, the fixed graph side and disconnected spectators
remain exact. Zero/full-turn or unchanged rotations create no command. This does
not assign stereochemistry or provide bond-length/angle authoring.

Ordinary atom, fragment and bond edits automatically maintain changed/new heavy
sites and immediate canonical neighbors. Supported local H can be added, removed
or moved; unrelated sites are not recursively completed. Assigned charge remains
fixed except for an explicit charge edit or the documented +H transition. Unknown,
protected, unsupported, stereo-ambiguous or geometrically unusable sites keep the
requested direct draft with warnings and expandable **Automatic hydrogen details**.
Every conformer of a site must succeed. Original source facts remain unchanged.
New XYZ imports keep unknown charges. Preparation, protonation-state prediction,
minimization and broader building remain separate work.

Each edit publishes one immutable artifact/history command. Undo/Redo restores
exact molecular state; monotonic IDs are not reused after branching. Warnings
persist in entry Details. Locks, revisions, artifact ownership, valid references,
finite coordinates and aligned conformers remain required. The application entry
atom limit applies; the helper's256-heavy-atom limit is not a direct-edit limit.
No database or top-level schema migration is introduced (Alembic0015;
project/viewer/archive2, normalized/selection1). Native archives preserve drafts,
unknowns, generated/empty entries and conformers exactly. Chemical exports explain
representational defaults/losses or refuse a graph the format cannot represent;
SMILES requires assigned valid chemistry. Native bond exclusions are not portable
in chemical files. MOL2 types derive from the current draft with a review warning.
Use native archives for exact draft persistence. The actual v0.16.0 reader retains
data/history/archives but its old aromatic renderer/helpers can refuse drafts;
unrestricted runtime rollback is not supported. Back up complete managed data.
See [compatibility guidance](DEVELOPMENT.md#direct-molecular-modeling-compatibility-issue-74).

In **Residues**, pick exactly one complete amino-acid residue and click one of
the 20 replacement names. Selecting only an atom, multiple residues or an
unsupported residue explains the restriction; there is no default residue or
typed ID. The current amino-acid name is unavailable as a no-op. The result uses
the existing pinned PDBFixer/OpenMM template service: retain present backbone
N/CA/C/O IDs and coordinates, preserve chain identity and unrelated records,
allocate new side-chain identities and expose template/terminal/clash warnings.
Deliberately cut retained backbone/peptide bonds and authored exclusions remain
cut, with a specific warning; incompatible N/CA/C/existing O elements refuse
mutation atomically. Retained nonstandard topology is preserved and reported.
A narrowly qualified newly required proline side-chain closure may be inferred,
unless explicitly excluded; its measured, unoptimized geometry is warned about.
After Undo leaves only part of a residue selected, **Select whole residue** is an
explicit recovery action for the current target. It does not mutate, create
history or silently expand a newer selection.
The complete result residue becomes selected, so another mutation needs no
reselection. Undo/Redo restores exact molecular state; ordinary transient
selection reconciles surviving IDs. Protein mutation does not invoke the
small-molecule H policy, choose rotamers or determine protonation. Explicit
side-chain crosslinks (including disulfides and ligand attachments) are refused
before template replacement. Resolve modified-residue chemistry separately. No Grow action
is implemented.

The panel stays nonmodal: canvas selection/camera gestures remain available and
outside controls retain focus. Open it by keyboard to focus its stable dialog
container, Tab through named controls, and Escape while it owns focus to return
to Edit. A submitted edit focuses the stable container before disabling pending
actions, avoiding focus loss as topology changes. Responsive remounts retain the
current section, owned keyboard focus and camera; project changes reset the session.
Camera retention is transient presentation state, separate from molecular artifacts.
A failed affected-artifact read disables edits and offers Retry molecule; it does
not undo a successful server command or overwrite newer selection.
Opening Style, Surfaces, Interactions or active movement hands off tool ownership
without restoring an outgoing tool over the new one. Active movement temporarily
replaces the launchers with its own controls; numeric preview blocks chemistry.

Submitted Apply remains owned by the application across closure, responsive
remounts and project visits; closing hides it without cancelling its computation.
**Applying**, **Saved**, **Not applied** and specific errors appear on the active
surface. A rejected placement requires **Prepare preview again** and a later new
Apply; it is never replayed automatically.

After a lost response, **Check edit status** can confirm saved/not-applied state.
A missing receipt remains unknown. **Review current state** refreshes the affected
structure and history, or verifies its absence. Explicit **Continue editing current
state** acknowledges uncertainty before a new deliberate edit; it neither retries
nor undoes the earlier operation, which may still arrive. Positive pending work
keeps the guard. Changed context or failed storage requires review/recovery again.
Unreadable edit identity information has the same per-project acknowledgment path,
including in an empty workspace; unavailable storage keeps writes paused. Small
session metadata retains the uncertainty, without promising durable execution.

Viewport-bounded placement responds to resize/zoom and observed notices, keeping
the heading/Close action reachable. Scientific limits and full operation warnings
are available in labelled disclosures; persisted entry Details remains the durable
warning source. Touch controls/launcher use44px targets. H display is presentation
only and local H preferences/isolation/exact hiding can still hide an atom.

MOL/SDF/SMILES may interpret missing H through format valence defaults, even after
explicit H deletion. Modeled exports require acknowledgement of this limitation;
no H is added to canonical records. Use native archives to preserve the literal
draft rather than treating a chemical format as a protonation specification.


## Appearance of added atoms (issue #92 C3)

Committed atoms/fragments inherit the heavy attachment atom's explicit
representation and color overrides. H inherit their actual parent's appearance,
including H generated on a new fragment. A terminal-H replacement uses that H's
heavy parent. Element-color assignments still color each new element by element;
custom colors stay custom. First/disconnected atoms use entry defaults.

Molecule and appearance save as one reversible command, including pruning removed
H references. Visibility/isolation, local H preferences, independent surfaces and
named selections remain separate. Old named scenes remain snapshots. Existing
unsupported partial polymer assignments produce a warning and use entry defaults
for the added atoms rather than blocking the molecular edit. Placement previews
retain their distinct temporary appearance.

## One-click H addition (issue #92 C2)

**Add hydrogen (+H)** in Atoms adds exactly one H to one selected heavy atom using
bounded C/N/O/S rules. Canonical bonds count, including hidden H. Supported examples
include NH3 to NH4+, H2O to H3O+ and ordinary symmetric sulfide to sulfonium.
Unsupported valence/charge, unknown/protected local identity and unresolved stereo
report a concise error without changing the molecule. Charge and H addition form
one Undo/Redo action; the parent remains selected. Inspect operation warnings for
charge changes and unoptimized geometry. This is explicit building, not pKa or
physiological-state prediction. Later site edits can reconcile the new ordinary H.

## Bond hydrogens

The Bonds panel provides create/break icons, order −/+, a current-order indicator
and an **Aromatic bond** toggle. Stepping is bounded to single/double/triple and is
disabled for unknown/aromatic orders; turning aromatic off assigns single.
**Advanced bond details** retains unknown or explicit order assignment and optional
preview. Aromatic assignment permits a draft; it does not repair aromatic chemistry.
All ordinary direct controls use automatic local H maintenance. There is no policy
selector, including in Advanced. Existing clients retain omitted/preserve,
complete_if_possible and reconcile_if_possible HTTP policies and standalone
count/completion operations under their original semantics.

For automatic aromatic authoring, ordinary neutral carbon with consistent
single/aromatic heavy edges and one to three heavy neighbors uses provisional
trigonal coordination: total attached H is three minus heavy-neighbor degree.
A fresh ethane single→aromatic edit changes three H to two at each carbon;
partial six-ring endpoints become H1, and substituted/fused degree-three carbon
has H0. Authored aromatic bonds and fixed heavy coordinates remain. The report
and persisted warning name this local assumption; aromaticity remains unvalidated.
Charged/unknown/protected or unsupported heteroatom/mixed-order sites retain H
with diagnostics. This adds no ring repair, protonation or optimized geometry.

Enable **Preview changes before applying** for an optional inspect/Cancel/Apply
workflow. Nonpickable H ghosts, movement lines and removal crosses are transient;
the original model stays unchanged until Apply. Reports name added/removed/moved H
IDs and skipped sites. Source/protection uncertainty, unsupported aromatic/resonance
chemistry, ambiguous stereo and conformer failures retain the requested bond draft
with diagnostics. Use explicit atom/charge/bond drafting, coordinate tools or separate preparation
where appropriate for skipped sites. Ideal H
geometry and contact warnings are not minimization, protonation or preparation.
