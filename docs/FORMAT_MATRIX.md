# Supported Format Matrix

Status: Neistra

| Format | Extensions | Import behavior | Export behavior and notable loss |
|---|---|---|---|
| PDB | `.pdb`, `.ent` | Gemmi hierarchy; models become conformers; alternate locations, occupancy, B factor, author numbering, insertion codes, and `CONECT` connectivity retained. Bond order remains unknown. | Writes models, hierarchy, coordinates, charge, and `CONECT`; warns for metadata, known bond order/aromaticity, and stereochemistry loss. Rejects PDB serial/coordinate field overflow. |
| PDBx/mmCIF | `.cif`, `.mmcif` | Requires PDBx `_atom_site`; models/conformers and hierarchy retained. Enumerates categories represented only by the immutable original. | Preferred macromolecular output; writes `_atom_site` and `_struct_conn`. Producer-specific and unsupported source categories are not reconstructed. |
| SDF | `.sdf` | RDKit strict parsing; each record becomes a separate entry; scalar properties and conformers retained where provided. | Writes one record per conformer and scalar properties. |
| MOL | `.mol` | RDKit V2000/V3000 parsing with coordinates, charges, connectivity, and stereo. | Writes V3000 when atom/bond counts exceed V2000 limits; one active conformer; warns for hierarchy/metadata loss. |
| MOL2 | `.mol2` | RDKit chemistry plus source SYBYL atom types; Tripos and Corina fixtures cover aromatic and carboxylate typing. | Existing deterministic writer retains explicit source types when mapped and emits `un` for unknown bond order; warns for unsupported hierarchy/metadata/stereo semantics. |
| XYZ | `.xyz` | Elements and coordinates are native. Absent formal charges remain unknown with a warning; no assumed canonical SMILES is retained. Optional RDKit distance/radii connectivity inference is recorded; inferred bond order remains unknown. | Writes elements and active coordinates only. Connectivity, bond order, charge, names, stereo, and multiple conformers produce explicit warnings where present. |
| SMILES | `.smi`, `.smiles` | Each non-comment line is an entry. Optional fixed-seed ETKDGv3 generation adds hydrogens and 3D coordinates and records inference; UFF cleanup is used only when parameterized. | Writes canonical isomeric SMILES and title. Coordinates, atom names, hierarchy, metadata, and multiple conformers produce warnings where present. |

All text inputs must be UTF-8. The registry selects import adapters by safe
filename extension and export adapters by declared format name. General
crystallographic CIF without PDBx `_atom_site` is rejected rather than treated
as a biomolecular mmCIF.

### Recorded connectivity

For new PDB/mmCIF imports, **Infer missing connectivity** (enabled by default)
records supported observed standard-amino-acid template bonds and conservative
peptide links in the normalized model. Inferred edges have unknown order and
explicit provenance. Sequence, chain, TER, alternate-site and all-conformer
distance checks prevent speculative peptide links. Missing atoms, unknown ligand
graphs, nucleic-acid connectivity and metal coordination are not completed.
For PDB, the same option also connects existing H and D to supported
heavy-atom parents in standard amino acids. The parent must be supported by
same-residue geometry across all models, compatible alternate locations and
the residue's available attachment sites. Names can corroborate or veto an
assignment. Unsupported or ambiguous hydrogens remain unbonded with a warning.
Supplied connections stay in the graph, with warnings for suspect protein
hydrogen connections. Disabling inference retains supplied connectivity only.
XYZ retains its separate coordinate-based inference behavior.

The stored current graph controls bond display and coordinate minimization. Existing
projects and native archives are never repaired on load; original source bytes
cannot restore edited connectivity. Old sparse graphs therefore remain sparse.

## Batch And Limits

- 100 MiB per structure file.
- 500 MiB per multipart request.
- Warning above 250,000 atoms per resulting entry.
- Hard rejection above 1,000,000 atoms per resulting entry.
- Filenames are reduced to safe display basenames and never become storage
  paths.
- A complete batch is validated before any original, normalized artifact, entry,
  or command is committed.

Blocking export warnings require explicit acknowledgement before artifact
generation. The immutable original is the only lossless record of unsupported
source categories or producer-specific fields.

## Authored drafts

Successfully loaded structures remain directly editable regardless of format or
component classification. Native project archives preserve incomplete chemistry,
unknown values, empty/generated entries and authored native bond exclusions exactly.
Chemical output is a separate boundary: MOL/SDF/MOL2 unknown-charge defaults and
MOL/SDF unknown-order defaults require explicit acknowledgement. SMILES requires
assigned, valid chemistry. Broken aromatic graphs or writer field overflow can
produce a typed refusal; use a native archive for the draft. Source bytes stay exact.
Modeled MOL2 types derive from the current element/order rather than stale source
SYBYL types, with a blocking review warning. Chemical formats cannot preserve native
bond exclusions; other viewers may infer removed connectivity. SDF writes separate
conformer records without native conformer identity/relationship guarantees. PDB
cannot distinguish assigned neutral from unknown charge and refuses field overflow.
MOL/SDF/SMILES can interpret absent H through valence defaults, including after
explicit H deletion. Modeled output requires acknowledgement of that interpretation;
native archives preserve the literal graph without a protonation claim.

### Fixed-topology trajectory adapter (#245)

These pairings support project import and playback. Extract a recorded
frame to export a static structure. No trajectory writer is provided.

| Topology | XTC | DCD | Identity and connectivity |
| --- | --- | --- | --- |
| Single-model ASCII PDB | Coordinates and box in nm converted to Å, recorded ps | Å, header-derived time | File order including alternate sites, explicit element columns and CONECT edges, optional reviewed adjacency |
| ASCII Amber PRMTOP | Same XTC conventions | Same DCD conventions | Fixed-width particle slots, atomic numbers and indexed bonds. Water H–H constraints stay separate. |

Select the topology used to write the simulation. Matching counts cannot
verify particle order. Unmapped extra particles, missing element evidence,
changing counts and truncated records fail validation. Coordinates are
decoded on demand. A successful record scan cannot guarantee the contents
of every compressed frame. The adapter limits each source to 1,000,000
particles and 4,194,304 frames. XTC supports raw small systems and bounded
compressed records. DCD currently accepts regular little-endian CHARMM
32-bit records with float32 positions. Fixed atoms and extra dimensions
are unsupported. Time uses the header step convention and AKMA conversion
where available. Verify the producer's units. Cell angles in OpenMM DCD
use cosines. Other producers require separate cell verification before
periodic operations. A missing or unusable cell cannot support imaging.

GRO/XTC and PSF/DCD are the next candidates. GRO needs residue and serial
rollover handling and explicit element ambiguity reporting. PSF needs
variant-specific atom types and connectivity tests. TPR requires versioned
binary topology coverage. TRR adds precision and optional coordinate blocks.
Amber NetCDF requires unit and dimension validation. Ordinary mmCIF sorting
and multi-model PDB conformer import do not certify simulation order or a
shared clock. All six extensions and multi-model PDB remain outside the
verified paired reader until their identity and recovery cases pass.

### Trajectory storage and recovery

Browser uploads and drops are copied into server storage. Open the **Settings**
gear or **Configure storage** in the importer to add up to 32 absolute
folder paths outside the application data tree. Choose dedicated folders.
All users with access to this installation can browse those folders and read
eligible files. Save to return to the import without losing selected files.
The local standalone launcher needs no shell changes. Network installations
require local operator configuration. An existing `NEISTRA_TRAJECTORY_ROOT`
takes precedence over the saved registry and makes settings read-only.

Use **Browse** to choose an authorized folder and file. Each source can be
copied or linked independently. Defaults are Copy for topology and Link for
recordings. The dialog shows the total size of managed copies. A linked
file stays external. Keep it immutable. Removing a folder blocks linked reads
without removing files. Restore the same folder or explicitly locate a
matching source. A different SHA-256 requires a new entry. Redirects such
as symlinks are unsupported. The browser pages through up to 100,000
directory entries. Use smaller directories for larger collections.

Budget the sum of copied file sizes for import and again for each project
archive and launcher backup, plus space for ordinary project data and
metadata. Allow temporary upload space for an entire incoming ZIP as well
as space for restored files. Check free space on both volumes. A 95 GB
managed recording alone can therefore require another 190 GB during
restore. The server retains published exports. External files travel
separately and need explicit relinking after archive import. Keep a
backup of those originals. A pre-0021 installation cannot edit the new
project store. Restore its matching backup to roll back.

### Frame access

Initial validation hashes the sources and scans record boundaries with
progress. Warm opens verify the grants and load offset and timing columns
from `trajectories/indexes` in the server data directory. The cache keeps
up to 512 MiB and 1,024 finished tables. It is safe to clear while the
server is stopped. A cold request rebuilds missing or damaged tables.
Larger files can take longer to index. Retry interrupted requests and
locate the original files if the identity check fails.

Frame packets contain a little-endian uint32 padded header length,
space-padded UTF-8 JSON and interleaved little-endian float32 XYZ in Å
ordered by source particle. The header carries zero-based index, source
IDs, optional ps and step, optional row-major box in Å, warnings and
access mode. The browser retains at most 64 MiB and 256 packets, plus up
to two transfers. Forward and reverse lookahead follows signed playback
stride. Smoothing neighbors are consecutive samples.

### Pairing and locating recordings

Open **Import structures** and choose **Import trajectory**, or drop a
topology and recording onto the workspace. A browser drop stages a copy.
Choose **Browse** for server files. Validate, check counts, connectivity
and atom order, then import. Equal counts do not prove matching order.
Change just the incorrect file to choose a replacement. Revalidation
retains previously staged files. Cancellation discards
pending files and leaves any existing entry intact.

The film icon in the Project Browser selects the active trajectory. Show
an excluded entry before opening its player. Row highlighting, atom
selection and static reference visibility remain independent. For moved
files open **Trajectory files** in the entry menu or **Locate file** in
Details. Verify every slot before saving. Changed content needs a new
import. When a recording is unavailable the stored initial structure is
still available, with a recovery action in the player.

### Reviewing trajectory connectivity

Open **Connectivity** while importing a PDB. Disable recovery to use only
supplied CONECT edges. PRMTOP always uses supplied topology. In automatic
mode check the supplied and inferred counts and unresolved residues after
validation. To correct a ligand, use **Add ligand reference**. Paste a
single SDF, MOL2 or SMILES and list one particle number per reference atom
in reference order. Count from 1 in simulation order, including explicit
hydrogens. The map must cover one whole residue with compatible elements
and supplied edges. Reference text and mappings are saved with the project.
The limits are 16 references, 256 particles each and 64 KiB total ASCII
text, with a 2,048-character limit per SMILES.

Recovery retains explicit edges, tries local residue templates and bundled
component definitions, checks supplied mappings, then considers geometric
evidence for small unknown organic residues. It never assigns chemical
bond orders. Templates require matching atom identities and sampled lengths.
Polymer links require chain continuity and compatible distances. Unresolved
crosslinks, ambiguous mappings and unsupported coordination can prevent
molecular imaging. Use a matching bonded topology when available.

Distances use Å and minimum images for available periodic cells. Check the
first, middle and last frames of up to eight evenly distributed segments.
Template lengths must lie within 0.73–1.23 times the sum of covalent radii.
Peptide and phosphodiester links require 1.15–1.55 and 1.40–1.85 Å respectively.
Geometric inference considers at most 128 particles per residue and 262,144
candidate pairs overall. It requires at least two sampled frames. Candidate
bonds must stay within 0.75–1.14 times the radius sum, vary by at most
0.25 Å and respect coordination limits. Other contacts must exceed both
1 Å and 1.30 times the radius sum. These conservative heuristics can miss
bonds or mistake persistent contacts for bonds. Verify provisional results.

The graph remains fixed through playback, extraction, relink and archive
restore. Original files are unchanged. Existing recordings retain their
original connectivity. To repair one, import the pair as a new entry.

### Playing a trajectory

Choose the film icon for an included recording. The dock shows the
presented frame. The slider can move ahead while buffering. Choose the
frame number to jump to an exact sample or its ns label to enter a time
in ps. Time jumps need strictly increasing timestamps and stay within
the recorded interval. Approximate times come from the DCD header.
Step and FPS are independent of simulation time.

Set inclusive Start and End in **Playback settings**. Frames 3 through
10 at step 3 play 3, 6, 9. Reverse traverses that grid backwards.
Ping-pong changes direction without repeating endpoints. Every frame
waits for each draw. Real time may skip samples. With focus on the dock,
Space plays or pauses, arrows step and Home and End move to the grid
endpoints. Pause before closing the tab to save a settled sample.
Reopening restores visible entries paused. If saving fails, reopen the
player and check the last saved choices before exporting.

Under **Playback settings → During playback**, choose **Fast · atom
points** to temporarily draw atoms as points instead of ribbons, bonds
or spheres. Only the playing entry changes. The dock shows **Fast · points**
while active and **Full** when full styles return. Pause or seek to
inspect bonds and secondary structure. Restoring styles on large scenes
can take a second or more. **Full styles** is the default when opening a
player. The choice lasts until the player closes or switches recordings.
Both modes use the same samples and respect the same visibility settings.

### Display transforms

Pause and open **Display transforms**. Choose one periodic operation,
optionally fit to a fixed frame, then center. These operations affect
displayed coordinates. The recorded positions remain unchanged.

- **Make whole** follows the reviewed molecular graph. Incomplete PDB connectivity
  can prevent imaging. Use matching PRMTOP data where available.
- **Wrap molecules** places each molecular centroid inside the primary cell.
  **Reimage solvent** places whole water and ion components near the geometric
  centroid of the solute.
- **Unwrap continuously** follows nearest molecular centroid displacements
  across all intermediate samples, even with a playback step. Sparse sampling
  can hide larger displacements. A distant seek can require substantial replay.
- **Show cell** draws all twelve edges in the transformed coordinate system.
  Missing, singular or excessively skewed cells can prevent these operations.
- **Align on** uses an unweighted proper rotation and translation. Choose
  backbone (N, Cα, C, O), Cα, protein heavy atoms or the current entry's
  selected atom IDs. Use at least three noncollinear atoms. Capture the
  reference by frame number. The reference stays fixed during playback.
- **Center on** translates the selected geometric centroid to the origin
  after fitting. Select atoms from just one component for molecular centering.

Use Reset and Apply transforms to return to recorded coordinates.

Repeated or decreasing recorded steps or times restart continuous
imaging. Repeated placeholder steps also trigger this conservative
reset, even with increasing timestamps. Missing step metadata alone
does not force a reset.

### Smoothing

Set **Average frames** in Playback settings to an odd number from 1 to
33. One disables smoothing. At each end of the selected interval or
contiguous recording, the window shrinks equally on both sides. Exact
jumps outside the interval use one sample. The average never wraps at
a loop and is independent of playback Step. No interpolation is used.

For periodic recordings the viewer makes molecules whole and resolves
crossings before fitting, centering and averaging. It uses the central
sample's molecular images even if the mean centroid falls just outside
the cell. Widely spaced samples can hide jumps. Ambiguous nearest
images, incomplete connectivity, invalid cells and mixed periodicity
can prevent averaging. The time and displayed box refer to the central
sample. Pause keeps the displayed mean. **Show recorded frame** bypasses
averaging and transforms. **Restore display** reapplies the previous
choices in the current player.

### Inspect a trajectory

Open the eye control beside the player to change component visibility.
The count shows atoms hidden by these switches. **Show all** followed by
**Apply visibility** includes solvent and ions. Existing local masks, hydrogen
rules and representation choices still apply. Only recognized lipid templates
receive a separate switch. Use selection styles for other molecules.
Selection, styling and display settings survive reopening a trajectory project.

Inspect distances, angles and torsions on the displayed coordinates.
For expensive geometry, use **Find contacts** in Measurements or **Pause and
refresh surface** in the surface manager. Moving a contributing entry,
including a pocket seed, invalidates its results. Refresh after the last
frame finishes drawing. Contacts use Cartesian distances in the current
display, without searching neighboring periodic images. The usual contact
limits still apply, including 100,000 input atoms. Exclude recordings from
the workspace to resume static interaction inspection.

### Consecutive segments and editable copies

Use **Add segment** or drop a topology and multiple trajectory files.
For independent simulations, import each pair separately. Review file order,
frame counts and warnings before confirming a combined run. Remove or reorder
files before importing, or keep all frames with the indicated breaks.
Steps and times are checked on both sides of each boundary. A missing
clock, insufficient precision or conflicting cadence starts a separate span.
Use frame numbers when global time navigation is unavailable. Unwrapping
and averaging restart within each span. Replacing a source requires matching
content in its original slot. One recording supports up to 1,024 files of
coordinates and 4,194,304 total frames. Switching files starts a decoder
and can briefly interrupt playback.

**Extract frame** pauses at the displayed sample. Check the recording,
segment and frame numbers and choose **Extract recorded frame**. The new
entry contains every particle in simulation order, including hidden solvent.
Its coordinates come from the recorded frame even when the view is fitted,
centered or averaged. The original stored with the editable copy is a
normalized molecular document. Periodic molecules may be split. Check
connectivity, charges and bond orders before modeling.

### Using frames in spatial operations

Distance selections pause playback. Wait for a sample on each visible
recording. A change of frame while the query runs retires its result.
Properties shows the displayed coordinates, including any averaging.
Minimization requires static inputs. Extract the recorded frame, then
exclude recordings before automatic context discovery or explicitly
choose only static participants.
