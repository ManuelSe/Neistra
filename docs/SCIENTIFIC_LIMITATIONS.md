# Scientific Limitations

Status: Neistra scientific limits; originally documented for MolWeave v0.2.0.

Neistra reports known uncertainty but does not replace specialist
structure preparation or validation software.

Notification timeout applies to routine confirmations. Errors, warning-bearing
import/edit summaries, and action-required movement guidance remain visible until
dismissed or replaced; detailed scientific warning records and panels are unchanged.
Hiding a confirmation does not change or validate molecular data.

## Simulation trajectories

- A fixed particle count cannot establish atom order. Supply the simulation
  topology in the exact order used by the writer. Check the source of the
  time step and cell angles. Missing time and unusable cells disable the
  corresponding controls.
- Geometric centers weight particles equally. Fits minimize squared distances
  on the selected IDs. Use a stable, non-collinear set. A mobile pocket can
  change the apparent motion elsewhere.
- Periodic reconstruction needs connectivity and meaningful cells. A jump
  larger than the nearest-image range between stored samples can be ambiguous.
  Unwrapping cannot reconstruct an unobserved path. Inspect a recorded frame
  when the display changes unexpectedly.
- Display averaging is a visual aid. The mean can distort bonds and hide
  transient conformations. The displayed box and time refer to the central
  sample. Distances and contacts on an averaged structure can differ from
  the mean of separately measured values.
- A recorded snapshot preserves the source coordinates and available
  connectivity. Verify image placement, charges, bond orders and chemical
  state before using the copy for modeling. Playback does not prepare a
  structure or infer equilibrium, free energies or statistical significance.

See [supported files and transforms](FORMAT_MATRIX.md#fixed-topology-trajectory-adapter-245).

## Automatic direct-edit hydrogen maintenance

Automatic direct-edit hydrogen maintenance (issue #92 C1) is bounded local
building, not preparation or protonation prediction. Unsupported/protected sites
retain the requested draft with diagnostics, including per-site conformer and
budget failures. Heavy deletion cascades only through explicit canonical terminal
H connectivity; hidden rendering is irrelevant, and historical orphan or ambiguous
bridging-H cleanup is not inferred. Explicit H deletion does not infer a compensating
charge change. See [operation intent](MOLECULAR_MODEL.md#automatic-direct-edit-maintenance-issue-92-c1)
and the [approved contract](plans/issue-92-automatic-hydrogen-editing.md).

## One-click hydrogen addition

One-click +H (issue #92 C2/C5) uses a finite C/N/O/S state table.
All conformers must establish consistent supported stereo; mirrored/disagreeing
configurations or incomplete assessment refuse atomically. Legacy additive helpers
and direct drafts retain their separate warning semantics. Sulfur is restricted
to ordinary single-bond states; higher charge, hypervalent S, conjugated charge
transitions and undetermined sulfur stereo refuse. Valence-deficit filling is
one explicit building step, not proof of complete chemistry. A conventional charge
change does not predict pKa, physiological protonation or a favorable geometry.
Generic RDKit sanitization can admit states outside this operation's profile and
is not used as its sole scientific admission criterion.

## Molecular interactions

Transient `interaction-v1` analysis is geometric screening, not binding energy.
It requires explicit donor H and chemical evidence; missing coordinates, uncertain
charges/orders, incomplete template sites, alternate locations and unsupported
metal coordination are reported. Analysis-only protein templates do not prepare
the structure. Raw PDB/mmCIF ligands receive no name/distance-based chemistry
assignment. Scope uses connectivity/source molecule instances in the current
workspace frame, without periodic/symmetry images. Incomplete covalent exclusions
suppress within-molecule clashes. Fixed thresholds and display/visibility rules
are documented in [Interactions](INTERACTIONS.md). These results are transient;
archives and history are unchanged. Known covalent modifications override residue
name conventions; unsupported modified template sites and contradictory water
charges are skipped with warnings. Disulfides are not unprepared thiol donors.
CCD assignment remains [follow-up #52](https://github.com/ManuelSe/Neistra/issues/52).

Interaction targets filter complete qualified participant groups; selecting one
ring atom or donor touches its whole participating site without qualifying partial
chemistry or expanding molecular selection. Counts describe records, not unique
residue partners. Detected and native-installed shown counts have distinct meanings;
shown does not certify unoccluded pixels. Nonclash contacts with coincident marker
endpoints remain detected with unchanged scientific evidence but have no drawable
line and do not count as shown. Details retain canonical participant selection and
explain why Focus is unavailable. No minimum-distance cutoff is introduced; the
existing coincident-clash cross is preserved. Input-coverage counters are conservative
typed/radius-bearing atom summaries, not per-category eligible-site/pair percentages.
Known warning IDs identify observed sites only. Salt-bridge evidence uses nearest
charge-site separation even though the marker joins charge-group centers. The
inspector labels that quantity separately from H···A, donor···acceptor, centroid
distances and clash overlap. No thresholds, classifications or preparation policy
change with target or appearance controls.

Native interaction drawing separately admits at most 500,000 conservatively
estimated line segments. The complete overlay is refused atomically if it exceeds
that display budget; detected contacts, exact metrics and participant selection
remain available. A valid nearest charge-site distance can coexist with a very long
charge-group-center marker, so the 20,000-record analysis ceiling does not guarantee
drawing admission. No detector cutoff, endpoint substitution, pattern coarsening or
partial scientific result is introduced. The segment ceiling is not a peak-memory
or reference-host latency guarantee.

## Macromolecular Formats

- PDB and PDBx/mmCIF connectivity does not establish reliable ligand bond
  order. Imported connection bonds therefore use `order: null`.
- Alternate locations are distinct atom records with their identifiers and
  occupancies. Neistra does not choose or optimize one alternate state.
- Multiple PDB/PDBx models become conformers only when every model has identical
  atom identity. Mismatched topology is rejected instead of flattened.
- The normalized model covers core hierarchy and coordinates, not every
  PDBx/mmCIF category. Unmodeled category names are reported and their bytes
  remain in the immutable original.
- PDB fixed-width serial and coordinate limits can prevent PDB export; use
  PDBx/mmCIF when that occurs.

## Small Molecules

- RDKit sanitization defines accepted valence/aromaticity for SDF, MOL, MOL2,
  XYZ, and SMILES. A producer accepted by another toolkit may be rejected with
  a structured parse error.
- MOL2 is not fully standardized. Source SYBYL types are retained when they map
  one-to-one; generated types are deterministic heuristics and are not a
  force-field assignment.
- Resonance-equivalent MOL2 bond placement may canonicalize during RDKit
  import. Tests assert chemical equivalence and retained source typing, not
  byte-identical bond arrays.
- XYZ never contains connectivity or bond order. Optional connectivity is a
  distance/radius inference; its bonds remain marked inferred with unknown
  order.
- SMILES 3D coordinates and added hydrogens are deterministic ETKDGv3/UFF
  inferences, not experimental conformations or an energy-ranked ensemble.
- Zero coordinates are retained with a warning when a supported source has no
  coordinates and generation was not requested.

## Ligand Editing

- RDKit sanitization is the v0.1 authority for edited valence, aromaticity, and
  formal charge. Neistra rejects edits that RDKit cannot sanitize; this is not
  a comprehensive quantum-chemical or tautomer/protonation-state assessment.
- Explicit hydrogen addition uses RDKit valence inference. It does not choose a
  biologically correct pH, protonation microstate, tautomer, metal coordination,
  or solvent environment. Added atoms and coordinates are marked inferred.
- Bond rotation only accepts an acyclic single nonterminal bond and a selected
  atom set exactly equal to one component after cutting it. It does not search
  conformers, avoid all clashes, or optimize the resulting torsion.
- MMFF and UFF cleanup operates on the current coordinates and reports the
  chosen method and convergence. Explicitly requested unavailable parameters
  fail; `auto` may try MMFF then UFF. A converged local minimum is not evidence
  of the correct conformer or binding pose.
- Local cleanup fixes atoms outside the requested set. Whole and local cleanup
  can change stereochemical perception or reveal close contacts; Neistra
  compares stable-atom stereo assignments and surfaces structured warnings but
  does not silently claim preservation.
- Stable atom and bond IDs describe Neistra project identity, not source-file
  serials. Deleted IDs leave gaps and newly allocated IDs are never reused.

## Selection-driven small-molecule editing (issue #69 C1)

The legacy selection-edit HTTP helper accepts prepared, connected, closed ligand components with
known charges/orders and usable single-conformer geometry, including eligible
components inside complexes. It rejects uncertainty before RDKit's low-level
conversion defaults. Raw PDB/mmCIF ligand chemistry is not automatically repaired.
Existing protein/ligand inspector endpoints retain their scientific contracts.

Local H inference does not determine pH, tautomer, metal coordination or an
optimized pose. Unsupported aromatic changes, non-divalent S, radicals,
unrepresented stereo and covalent component boundaries reject. Initial H
preparation may be necessary. Fixed heavy atoms mean degenerate input can make H
generation fail; it is not silently re-embedded. Generated distance/angle/overlap
screens and supported tetrahedral orientation handling are documented in
[Molecular editing](MOLECULAR_EDITING.md); they do not certify preparation.
C2 adds six bounded fragment templates and endpoint-based bond actions.
Template-only ETKDGv3 seed690 and six fixed torsions do not optimize an environment;
ring fusion, wider element/catalogue chemistry and E/Z decisions remain unsupported.
Some bond breaks cannot saturate at fixed coordinates without clashes/angle
failures and reject atomically. See the editing guide for exact placement rules.
C3 compact mutation delegates to the existing protein service, with exactly one
complete residue operand and a complete transient result selection. It does not
extend template eligibility, automatically reconcile protein H or add Grow.

## Protein Editing

- Neistra pins PDBFixer 1.12 source commit
  `94cfa4c0ca551cdc5f13320f9a658efd59f2b881` and OpenMM 8.4.0 for v0.1
  protein templates and hydrogen placement. A dependency upgrade is a
  scientific change that requires fixture and regression review.
- Standard amino-acid mutation accepts only the 20 canonical residue names.
  It preserves the existing `N`, `CA`, `C`, and `O` coordinates and uses the
  pinned template for missing side-chain atoms. It does not select or optimize
  a rotamer, preserve a nonstandard side chain, or assert that the result is a
  favorable conformation.
- Template mutation and hydrogen addition require an unambiguous single-model
  polymer mapping. Alternate conformers, duplicate target atom names, or
  missing required backbone atoms are rejected instead of being guessed.
- Hydrogen addition uses PDBFixer's residue templates at the requested pH.
  It does not determine experimental protonation microstates, resolve ligand or
  metal coordination, optimize a hydrogen-bond network, add missing heavy
  atoms, or guarantee a force-field-ready system. Neistra surfaces the
  resulting uncertainty.
- Unsupported residues are retained for generic deletion and coordinate
  movement but are reported and excluded from template-based mutation or
  hydrogen inference. Terminal residues are also reported because template
  capping and protonation may require specialist preparation.
- Severe-clash warnings are a deterministic Cartesian screen for distinct
  atom pairs closer than 0.4 angstrom, including bonded pairs. This intentionally catches obvious
  overlaps; it is not a van der Waals, symmetry, bonded-geometry, or
  force-field validation.
- Chain rename changes authored/display labels while stable normalized identity
  remains intact. Residue renumbering changes authored sequence numbers and
  clears insertion codes. Neither operation performs sequence alignment,
  resolves author-label ambiguity, or changes polymer chemistry.
- Atom and residue deletion and movement are reversible project commands, but
  movement is an unconstrained Cartesian transform. These operations can
  create broken polymers, distorted bonds, clashes, invalid chirality, or
  chemically unreasonable structures.
- Neistra does not build missing loops, choose alternate locations, add
  caps, assign force-field parameters, solvate, neutralize, optimize side
  chains, minimize proteins, or perform a complete structure-preparation
  protocol.

## Conversion And Viewing

### Automatic component classification

- Component detection organizes current normalized identity; it does not
  validate chemistry, prepare a structure, or establish experimental function.
- Source entity/subchain/polymer metadata takes precedence when present.
  Tabulated amino-acid/nucleotide/water/buffer/sugar facts, common monatomic
  ion elements, and legacy coarse component values are documented fallbacks.
  Remaining uncertainty is exposed as `unclassified` with warnings.
- `ligand` means a putative non-polymer or cofactor component. It does not mean
  ligand of interest, validated binder, active compound, substrate, inhibitor,
  or docking input. Component classification itself does not rank or designate
  ligands. The separate [exact designation contract](#exact-ligand-designation-and-disposable-depictions-158)
  qualifies complete instances and persists deliberate or eligible single-instance intent.
- `solvent` means a recognized buffer, crystallization agent, or other additive
  fallback. It is not a claim about biological solvent relevance.
- PDB/PDBx connectivity can be incomplete. Source residue/entity boundaries
  therefore take precedence over graph connectivity: a covalently linked
  ligand remains separately selectable, and one residue is not split solely
  because recorded bonds appear disconnected.
- DNA, RNA, hybrid/PNA/saccharide/other polymers, sugars/branched material,
  ions/metals, and unknown material remain distinct categories where evidence
  supports them. Every atom remains accessible even when no narrow class is
  justified.
- Durable user labels and classification corrections, per-component styling or
  persisted visibility, and arbitrary component extraction/export are not
  implemented by component classification. Extraction requires explicit
  boundary-bond and file-format semantics. Exact ligand-of-interest state is
  provided independently under the designation contract above.

- No normalized conversion is assumed lossless. Export warnings enumerate known
  coordinate, conformer, hierarchy, metadata, connectivity, charge, and stereo
  losses; blocking losses require acknowledgement.
- The original upload remains the source of truth for fields not modeled by
  `NormalizedStructureV1`.
- Mol* renders application-owned representation, component, label, and camera
  settings. Viewer state is a disposable projection; named scenes store typed
  Neistra settings and never Mol* snapshots.
- Focus visible ligands is a camera-navigation aid, not ligand designation or
  chemical perception. It frames rendered atoms in application hierarchy
  `ligand` components, subject to entry, ligand-group, hydrogen, and isolation
  visibility. Water, solvent, ions, polymers, heterogens, and unclassified
  components are excluded. Mol* does not classify focus targets; use the
  surfaced provenance, warnings, and original upload when specialist
  interpretation is required.
- Mol* requires WebGL. Unsupported or disabled WebGL produces an explicit error;
  it does not affect stored molecular state.
- At or above 250,000 atoms, Neistra substitutes line rendering for surfaces
  and suppresses dense atom/residue labels with a visible reduced-detail
  notice. The threshold is not a performance guarantee; browser, GPU,
  representation, and topology still determine interactivity.

### Hydrogen display

- The selection styling H control targets existing normalized element-H atoms
  selected directly or connected by one recorded bond to a selected heavy atom.
  Heavy seeds exclude H/D/T; element-D/T targeting remains outside this control.
  Isotope metadata on element H is preserved. Recorded unknown-order or inferred
  edges count as current graph adjacency; absent edges are never inferred from
  distance. This is display targeting, not new validation of covalent chemistry.
  Bridging H is included once and no recursive expansion is performed. Missing
  source data or stale selection/artifacts refuse the action rather than produce
  a partial target. The visible molecular selection is unchanged.
- The viewer has three effective presentation modes: all explicit hydrogens,
  polar-only, and none. The master **Show hydrogens** setting wins over the
  preserved **Show non-polar hydrogens** preference when disabled.
- Polar-only uses the pinned Mol* `non-polar` ignore variant. It retains an
  explicit hydrogen only when projected bond connectivity associates it with
  N, O, S, F, Cl, Br, or I. Carbon-bound hydrogens and hydrogens without that
  qualifying connectivity are hidden. This element set and connectivity rule
  are a fixed display convention for this release, not a polarity calculation.
- Toggling either setting changes no atom, bond, coordinate, conformer,
  artifact, warning, inference, or original uploaded byte. It never adds
  missing hydrogens, infers bonds, assigns protonation or tautomer states,
  repairs chemistry, or identifies hydrogen bonds.
- The mode applies to inherited and exact selection-specific atomic styles and
  surfaces. Atom labels are independent: enabling atom labels does not override
  geometry filtering or make a hidden hydrogen representation visible.
- Focus visible ligands uses heavy atoms outside all-hydrogen mode. This is a
  deterministic navigation simplification, not evidence that every hydrogen
  shown or hidden by Mol* was independently classified by Neistra.
- Automated qualification uses small explicit-connectivity protein and ligand
  fixtures in pinned Chromium/SwiftShader. It does not establish behavior for
  missing or ambiguous bonds, every file-format convention, other browsers,
  hardware GPUs, WebXR, or chemically prepared systems.

### Selection-specific representations

- A style assignment changes presentation only. It does not mutate coordinates,
  topology, components, residue chemistry, original bytes, artifact identity,
  selection membership, picking granularity, or camera state.
- Atomic styles target exact canonical atom IDs. Exact Mol* bundles disable
  parent-bond inclusion, so an atomic representation does not imply that a
  covalently connected atom outside the selection is part of the target.
- Backbone and Cartoon accept only the exact complete atom set of supported
  protein, DNA, or RNA residues with required trace atoms. This conservative
  rule avoids displaying a partial residue as a complete polymer trace. It
  does not infer missing atoms, repair residue classification, prepare a
  polymer, or validate secondary structure.
- Atomic and polymer styles are independent replacement channels. A selected
  atom can retain one style in each channel; applying another style replaces
  only same-channel membership. Reset removes its requested channel(s)
  for the target so entry-level styles become visible again. The default resets
  both channels. Polymer-only reset preserves atomic hiding. Independent
  entry-level surfaces are never subtracted by these replacements.
- Thin and Thick sticks use uniform tube/cap radii of 0.22 and 0.36 Å with the
  native sphere/bond provider. Rounded atom joints also represent isolated atoms;
  mixed elements do not introduce physical-radius bulges. Native multiple-bond
  subsidiary cylinders retain their smaller radii and aromatic notation.
  “Thick” is a visual distinction, not a bond-order,
  confidence, contact, or chemical-type assertion.
- Selection-specific layers use element base coloring and full opacity. Existing
  local uniform/carbon coloring overrides and independent surface objects remain
  available. New local opacity/thematic controls, presets, same-channel overlays,
  component overrides/export, ligand designation and docking semantics are not
  added by this correction. Component and hydrogen visibility plus active isolation
  can hide assigned atoms without deleting their durable assignment.

## Selection And Spatial Queries

- The canonical identity is `(structure_id, atom_id)`. Viewer projections are
  disposable and map Mol* source indices through an explicit ordered normalized
  atom-ID vector. Projection writers that filter or reorder atoms must update
  that vector.
- Residue, chain, and structure selections are materialized as atom-reference
  sets. Alternate locations and symmetry copies can therefore collapse to the
  same canonical identity when they represent the same normalized atom.
- Distance selection uses current Cartesian coordinates without periodic
  boundary conditions, crystallographic minimum-image handling, alignment, or
  unit-cell transforms. Separate structures are compared in their current
  shared project frame; unaligned coordinates can make cross-structure results
  scientifically meaningless.
- Spatial work runs outside the UI thread, but the v0.1 worker uses a direct
  seed-by-candidate calculation rather than a spatial index. Very large queries
  may take time and allocate substantial worker memory even though the
  interface remains responsive.

## Measurements And Contacts

- Distance, angle, and signed dihedral values use the active normalized
  conformer's Cartesian coordinates in angstroms and degrees. They do not apply
  periodic boundaries, crystallographic symmetry, alignment, or unit-cell
  transforms.
- Degenerate angles and dihedrals are rejected rather than assigned an
  arbitrary value. The signed dihedral convention is matched between the
  Python reference implementation and the browser.
- Close-contact detection uses a SciPy `cKDTree`, excludes explicit normalized
  bonds, and returns deterministic pairs within one structure. It does not infer
  missing bonds, classify clashes or hydrogen bonds, include symmetry mates, or
  compare separate structures.
- Contact thresholds are user-supplied geometric cutoffs, not
  element-specific van der Waals validation. Results require scientific
  interpretation.

## Coordinate Transforms And Superposition

- Transforms are Cartesian rigid matrices in the current shared project frame.
  Degree rotations compose X, then Y, then Z. They do not use camera axes,
  crystallographic fractional coordinates, symmetry, periodic boundaries, or
  minimum-image conventions.
- Whole-entry rotation defaults to the active-conformer centroid. Selected-atom
  rotation can use the selected scope centroid, entry centroid, or an explicit
  finite Cartesian pivot. The same matrix is applied to the requested stable
  atom IDs in every conformer.
- Free selected-atom transforms can create distorted bonds, invalid chirality,
  clashes, or chemically unreasonable geometry. They remain unconstrained
  placement tools; use the M6 ligand rotation/cleanup operations for their
  narrower validation and force-field reports. The M7 protein editor adds
  limited template operations and warnings, not full protein preparation.
- The strict superposition service uses a proper float64 Kabsch fit over active-conformer
  coordinates. It requires equal, unambiguous protein hierarchy identities,
  at least three matches, and non-collinear geometry. Reported RMSD is the
  post-fit value over those matched active coordinates.
- Backbone matching supports compatible `N`, `CA`, `C`, and `O` identities.
  This service does not guess a sequence alignment, repair missing residues, match
  ligands by graph isomorphism, accept reflection-only solutions, or silently
  pair atoms by selection order.
- A protein fit is applied to every atom in every conformer of the moving
  entry. The reference entry and immutable original uploads are unchanged.

These limitations and all per-structure warnings remain visible without
preventing retrieval of the original bytes.

### Workspace protein alignment

Quick Align compares observed protein residues. Gemmi uses a global BLOSUM62
alignment with affine gaps. Missing coordinates remain missing. The automatic
path first tries at least 30% identity among paired columns and at least 50%
mapping coverage on each side. For weak support or a failed fit it can try
Biopython combinatorial extension on C-alpha traces. Similar folds and
repeated sequences can support multiple placements. For gapped sequence
alignments, forward and reverse traceback sample competing placements.
Other equally scoring paths may go undetected. Inspect correspondence
and use explicit pairs when needed. A good fit alone cannot establish
homology, ligand affinity or a preferred biological assembly.

Chain scores support a one-to-one assignment with unmatched chains allowed.
Near-equivalent assignments require a choice. The structural method needs
at least 16 paired C-alpha positions. It checks fragment coverage and
distance-weighted support, and refuses competing registers with materially
different placements. See [structural criteria](plans/issue-274-structural-correspondence.md).

The final proper rigid fit acts on the whole mobile. Whole-protein fits
require at least eight retained residues (16 for structural correspondence),
at least half of both proteins and at least half the candidate atom pairs.
The maximum accepted whole-protein RMSD is 5 Å. These heuristic limits
can exclude short chains or real large domain changes. Optional rejection
refines the fit using a distance cutoff in Å. Mapping coverage counts paired
residues over all observed protein residues on each side. RMSD is over
retained active-conformer atom pairs. Check local support separately.

Regional fits can use smaller sets with a warning. Pocket membership uses
the inclusive Cartesian heavy-atom radius around the chosen reference
ligand, without periodic images. A mobile need not have a ligand. A local
fit can worsen overlap elsewhere. No independent domain motions are applied.
The original files remain immutable. Archives retain aligned coordinates
under the existing format. The local command log holds the fit receipt and
Undo history.

## Generic Jobs

- A job input is the entry's normalized artifact at submission time, not a
  promise that it is prepared for a particular method. Plugins must validate
  protonation, charge, bond orders, missing atoms, cofactors, metals, alternate
  conformers, search regions, and units for their scientific domain.
- Wall time, output count/size, and optional platform CPU/address-space limits
  are operational safeguards, not scientific convergence criteria.
- Worker loss produces `worker_lost` and never retries automatically. Partial
  native-library work may have occurred, but the parent publishes no result
  until the plugin returns and every artifact passes validation.
- The demonstration translation/statistics job tests infrastructure only. It
  is not docking, scoring, minimization, preparation, or evidence of physical
  plausibility.
- Importable outputs must be valid `NormalizedStructureV1` artifacts. Neistra
  validates representation and provenance, not whether a pose, score, energy,
  or ranking is scientifically correct.

## Selection appearance and neighborhood expansion

Style selection expands around active-conformer coordinates in included
entries, retaining display-hidden atoms without revealing them. It uses inclusive
Euclidean distance and assumes entries already share a meaningful Cartesian
frame. It performs no alignment, periodic-image search, contact classification,
or binding-site inference. Residue mode completes matching residues and retains
matching atoms without residue membership.

Color follows atom-associated primitives; continuous cartoon and surface geometry
does not provide atom-shaped color boundaries. The hydrogen styling target includes
existing selected element-H atoms and element-H endpoints one recorded graph edge
from selected heavy atoms. This expansion does not change the global molecular
selection. Polar H is unaffected by a nonpolar preference. Full-projection Mol* connectivity
owns display polarity using the established polar-neighbor convention. No hydrogen
generation, protonation assignment or chemistry repair occurs. Master hydrogen,
component and isolation bounds still apply. Fragment-surface science and capacity are described below.

## Selection fragment surfaces

Selection surfaces use only effective member atoms. Partial residues and cut bonds
can expose artificial faces and change cavities relative to a complete molecule.
No context patch, capping, repair, protonation, alternate-conformer resolution,
periodic transform, assembly generation or cross-entry fusion is performed.
Existing parse/conformer warnings remain authoritative. The fixed native Mol*
molecular-surface profile uses physical radii, a 1.4 Å probe and a 0.5 Å grid;
coordinates and chemical topology remain unchanged. Resource-limit line fallback
is explicitly labelled and must not be interpreted as a computed surface.


The increased #38 capacity preserves this same molecular-v1 profile. It admits
100,000 effective atoms, 64 million padded grid cells, 512 MiB mesh output/chunks,
1 GiB retained outputs and 2 GiB accounted active calculation buffers, with a
120-second deadline and one worker. These are independent bounds: a dispersed
or complex 100,000-atom selection can still exceed grid/mesh/working limits.
There is no automatic coarsening, residue truncation or geometry substitution.
Pinned whole-protein fixtures and a labelled synthetic lattice qualify specific
cases; they do not establish physical-phone performance or a browser/GPU memory
ceiling. Detailed current evidence belongs in PERFORMANCE and the feature plan.

## Protein pocket geometry (issue #36)

The pocket-v1 renderer computes the complete current protein component, including
supplied protein hydrogens, with the same native physical radii, 1.4 Å probe,
0.5 Å grid and 36 probe positions. Separately classified ligands, water, ions and
cofactors do not provide context. It then retains whole triangles whose centroids
are within the radius of a captured seed center, in the existing Cartesian frame.
No caps, interpolated closure faces, chemistry repair, alignment, periodic context,
conformer resolution or inferred preparation are introduced. Vertex positions,
normals, winding and receptor atom ownership remain those of the full surface.

This is a proximity view, not automatic cavity discovery, a volume/area measurement
or evidence of binding. The cutoff may leave jagged open boundaries, disconnected
pieces, or no triangles. Empty output is explicitly explained. Atomic Hide and H
detail preferences do not reshape protein context; entry/protein visibility hides
the view and isolation filters displayed owner triangles only. Colors and modified molecular picks
belong to receptor atoms, not seed atoms. Fragment surfaces retain their different
selected-atom context and may coexist with pockets.

The pocket-v2 lining profile subtracts same-entry seed atoms before field
construction, including supplied H. It retains a triangle if a single seed
within the radius faces its outward side and the open segment to its centroid
does not hit the full receptor mesh earlier. Occluders count on either side.
Degenerate triangles and seeds on the mesh cannot establish visibility.
A surface exposed to solvent may be visible. Recesses around corners can
be absent. Results depend on the input alignment, grid and finite mesh.
Use the display for spatial inspection only.

The recessed control recovered broad wall depths within one 0.5 Å grid
interval. On prepared 3TDA and the two local controls, independent sampled
ray checks covered 450 retained triangles across 3.5, 5 and 7 Å. Another
450 proximity samples included 75 excluded by facing or occlusion.
These are sampled consistency checks on the same underlying mesh.
The geometry does not establish binding energetics or volume.

All fragment/pocket objects share one worker and the released capacity bounds. Temporary full
geometry, crop marks/remapping, seed index and compact output count toward active
allocation; only the compact patch and receptor identity mapping are retained.
Pocket failure/cancellation retains intent without substituting fragment geometry.
Durable pocket definitions capture stable seed references and a radius; the compact
Pocket control does not discover sites. Coordinate previews suppress obsolete
patches. Excluding a seed suspends its dependent pockets. If current protein context disappears,
retain valid seed intent and explain unavailable context; do not choose a replacement
receptor. Originals, supplied conformers and warnings remain unchanged.

## Structure organization

A group is organizational membership of complete entries. Grouping a partially
selected structure does not extract those atoms or change the selection. Names
such as “receptor” or “ligand” express user organization, not a classification,
preparation or validation result. Membership changes preserve scientific data,
viewer presentation and job provenance; component extraction and subset export
remain separate work (#20/#21).

## Interactive movement

Move selection is unconstrained manual positioning. It applies one proper rigid
world transform to the exact captured multi-entry selection in every conformer,
around the active-conformer centroid carried by translation. This preserves
distances within the target, without constraining its relationship to unselected
atoms. Partial selections may distort crossing covalent bonds or introduce clashes.
Known crossing bonds are counted from normalized records; missing records do not
prove chemical safety. The operation neither minimizes nor repairs chemistry and
does not establish suitability for docking or preparation.

Hidden selected atoms move with visible targets; visibility is never a filter for
scientific targeting. Previews leave authoritative coordinates untouched and never
enter exports, archives or jobs. Original uploads, connectivity, charges, metadata,
warnings and previous job inputs remain unchanged. Surfaces and measurements pause
during preview and restore from the appropriate committed coordinates. See
[transform workflow](TRANSFORMS.md) for gesture, cancellation and history semantics.

## Interaction correction evidence (#55)

The supplied-chemistry and frozen2REG qualification fixtures establish defined
interaction-v1 behavior, not universal chemistry support or equilibrium geometry.
Frozen choline chemistry is explicit test input, not automatic PDB ligand typing.
Cation–π evidence covers the four literature-identified aromatic residues; separate
complete Trp rings produce multiple records. A reference contact outside Neistra's
fixed cutoff remains absent:2REG Asp45 has nearest charge-site distance4.716Å,
so it is not a salt bridge under the4.5Å profile. CCD assignment remains#52.

Contradictory observed acid H and supplied negative ASP/GLU side-chain charge
are skipped for ionic and H-bond assignments, with a structured warning. This
conservative correction does not infer a new protonation state or modify uploads.


## Independent surface appearance and source selection (issue #57)

Object identity is independent of residue/atom ownership used for themes and
modified molecular picking. Whole-object activation changes neither molecular
selection nor scientific state. Select source atoms explicitly selects current
entry content, captured fragment atoms, or full pocket protein context; seeds are
not pocket membership. Overlapping geometry uses the native foremost hit; the list
provides deterministic access to obscured and zero-opacity objects.

Solid/mesh mode uses the same geometry and fixed profile. Independent colors,
opacity and atom-color inheritance change presentation only. No surface charge,
partial-charge or electrostatic-potential contract is inferred from existing atom
fields. A focused scientific follow-up is required before offering charge colors.

All surface kinds now use a combined calculation across included units, rather
than separate entry-unit shells. The fixed physical radii, 1.4 Å probe, 0.5 Å grid
and 36 probe positions remain; grid spacing never silently coarsens. Fragment and
pocket admission remains at most 100,000 effective atoms; whole entries admit
fewer than 250,000. The normalized-parent ≥250,000 reduced-detail rule still
applies before extraction. Worker-output/allocation bounds include display
ownership and mesh-line/isolation buffers across every kind. They do not cap total
browser memory or GPU memory. A saved object can exceed rendering
limits; status retains and explains it. Hiding/removing it releases runtime work.


### Issue #69 qualification refinements

Selection edits reject unspecified potential stereo and supplied tetrahedral tags
that conflict with 3D coordinates. Final tetrahedral tags are perceived in actual
serialized bond order; newly created centers are inferred from fixed geometry,
with explicit provenance/warnings. A CIP-label change need not mean spatial
inversion. E/Z building remains unsupported. The compact mutation route refuses
explicit side-chain crosslinks rather than losing a disulfide or ligand connection;
legacy editor behavior is unchanged. An atomic representation is needed to see
explicit H; toggling H display never creates atoms or enables cartoon atom detail.


## Geometry-aware additive hydrogen building (issue #77)

The retained additive HTTP operations use operation-specific requirements, independently of legacy
prepared-component eligibility. Automatic local counts cover C0, N0/+1, O0/-1/+1,
S0 divalent and neutral halogens. Known incident canonical bonds count across
navigation boundaries. Aromatic contexts must be complete, specified and within
budgets; no arbitrary cut/cap or remote-unknown default is used. Legacy HTTP Add N H
can build with unknown chemistry, without interpreting it as neutral or complete.

Ideal coordination and approximate bond lengths are unoptimized proposals. Proper
rotations preserve retained geometry; existing atoms/H never move. Underdetermined
orientation, angle mismatch and sub0.6angstrom contacts with retained or proposed atoms warn.
A new configuration lacking retained geometric evidence skips automatic completion;
explicit preview records a placement choice. Current affected stereo follows 3D
geometry after consistent H representation, with warnings for changed/cleared tags.
Different conformers may prevent a universal tag. Source facts are not rewritten.

Partial completion and unchanged/unresolved results are normal, explicit outcomes.
Successful completion does not choose pH, tautomer/protonation state, force field,
energetic favorability, or full preparation. See MOLECULAR_MODEL.md for how drafts,
chemical interpretation, preparation, analysis and export differ.


### Isotope/radical protection evidence

Import now retains narrow source isotope/radical protection facts in extensible
normalized annotations. These do not supply complete canonical isotope/radical
modeling. Chemical exports warn and require acknowledgement when protected facts
cannot be reproduced; native archives and original uploads preserve the evidence.
Missing evidence is not evidence of ordinary H. Automatic local bond-H
reconciliation skips uncertain mappings and protected sites. Full isotope/
radical authoring/export remains follow-up work under the issue #81 plan.


### Local bond-H reconciliation

The separate reconcile_if_possible policy can remove/move ordinary endpoint H;
Complete H/Add N H remain additive. It requires assigned supported charges/orders
and usable source/generated identity evidence. Unknown/protected states and
aromatic reconciliation skip conservatively. Fixed collinear heavy neighbors in
substituted alkyne-to-alkene drafts cannot define an automatic trigonal plane;
manual H/coordinate choices remain available. Potential new tetrahedral identity
requires complete bounded context and retained geometric orientation. No isotope,
radical, protonation or stereo choice is inferred from absent H alone.

Every accepted site succeeds in all retained conformers. Other sites may succeed
independently while unresolved sites retain their literal H state and the requested
bond edit. Ideal local geometry and approximate lengths can still distort angles or
clash in a fixed environment; no heavy atom moves and no minimization/preparation
is performed. Source identity facts are protection evidence, not full canonical
isotope/radical authoring/export (#83). #82 owns context minimization; #71 owns
broader building. Use matching current client/API for continued authoring; older
runtime retention does not implement or enforce the new policy.

## Selection minimization — amber-local-v1 (issue #82)

[Selection minimization](MINIMIZATION.md) requires complete existing supported
chemistry, explicit H and the separately locked Linux native environment. It uses
ff14SB proteins, GAFF1.81/AM1-BCC organics and optional complete neutral TIP3P waters.
Only selected active-conformer coordinates vary; all included unselected atoms,
including H, stay exact. Preparation/protonation/repair remains a separate action.
Unknown/contradictory fields, unsupported standard states/termini, adducts,
crosslinks, inorganic ions/metals, unsupported cofactors and unqualified parameter
or mapping outputs refuse
the whole calculation. Known protein charge groups cannot compensate one another;
assigned local valence/aromaticity must be compatible with the explicit-H state.

The initial organic profile is conservative about native bond representations.
GAFF components must contain carbon and cannot be explicitly classified as inorganic
ions; noncarbon molecules require a separate qualified model. Complete canonical
water uses TIP3P. Charged organic components remain eligible. For example, native
two-single carboxylate output is not yet qualified as preserving
the supplied canonical representation and refuses. A successful positive ammonium
case does not establish all anionic/charged-ligand coverage. No silent parameter
extrapolation, force-field fallback, automatic chemistry choice or partial model.

Local convergence means the independently checked largest movable gradient
component is at most10kJ/(mol nm), with finite energy/forces, consistent mapping,
fixed mask and stereochemistry. It does not certify a global/native conformation,
binding pose, physiological microstate, clash elimination, complete preparation or
experimental force-field accuracy. Energy is the declared full local model's
objective, including fixed contributions, not a binding/solvation energy. Residual
close pairs use a0.6Å screen rather than a universal clash definition.

Isolated models use nonperiodic NoCutoff. Environment models use a12Å nonperiodic
cutoff,10Å LJ switch, reaction-field dielectric78.3 and no dispersion correction.
Complete chosen chains/components remain intact;12Å discovery does not crop them.
Native bonded terms, exclusions/1–4 scaling and dynamic neighbor handling remain.
Explicit TIP3P has unconstrained native internal distance terms, including an
auxiliary H–H engine term; no new canonical bond is made and general flexible-water
accuracy is not promised. No periodic solvent, counterions or long-range PME.

The prepared1STP benchmark preserves the full159-residue chain and all901 observed
heavy rows, with explicitly modeled terminal residues/H and disclosed generated
stereo repair. Neutral32-atom CCD biotin is a chosen benchmark state, not pH
prediction or anionic-biotin qualification. Eight translated full chains plus
ligand measure18,208-atom operational capacity, not an oligomeric pose. See
[fixture provenance](../tests/fixtures/minimization/README.md). Bounded native timing/
RSS/cancellation evidence and actual tagged preceding-reader retention do not
establish portability to other hardware/platforms or equivalent old authoring.

## Interactive minimization (issue #89)

Automatic context is a bounded discovery policy, not a physical accuracy guarantee:
12Å proximity to complete mandatory selected components, nonrecursive, whole chains/
components, visibility independent, no truncation or implicit capping/repair. The
qualified environment Hamiltonian retains its existing cutoff/switch/reaction-field
settings. Unknown required context refuses the whole calculation. Final acceptance
checks newly relevant omitted context as well as captured dependencies.

Interactive iteration-limit acceptance is explicitly nonconverged. Finite full
forces, a meaningful objective decrease and geometry/mapping/stereo/fixed-row checks
exclude specific failure modes, not every poor local structure. The severe-new-
overlap screen uses the disclosed0.6Å nonbonded criterion; it is not a general
clash-free or chemical-quality certificate. Residual gradient stays visible and
strict convergence remains available. Historical or abnormal results cannot gain
eligibility through the new acknowledgement.

Conservative cache reuse preserves the current charge-generation input dependency;
changed organic geometry cannot silently reuse earlier AM1-BCC charges. Legacy
identity recovery proves only strictly matched preserved-source facts, never infers
ordinary identity from coordinates or names. It does not broaden isotope/radical,
metals/adduct or unsupported residue/organic coverage.

[OpenFF feasibility](OPENFF_FEASIBILITY.md) is documentation, not an accuracy or
performance benchmark against AMBER. Fixed-only cost profiling does not remove
production terms or establish a realized speedup. Model changes/term elimination
require separate qualification in#101/#102. Prepared neutral biotin and translated
protein copies remain explicit benchmark assumptions, not a physiological binding
microstate or biological assembly. Running live fixtures cover30 and1166 selected
protein heavy atoms; no universal latency promise is made at the2000-movable cap.


## Compact toolbar and quiet shortcut execution (issue #93)

The0.24.1 toolbar correction changes setup access and panel visibility, not the
quick or prepared-AMBER physical models or validity boundaries. Ctrl+M still needs
the owning active client to validate/publish a usable coordinate result; reload,
inspection and abandoned sessions do not resume automatic publication. No extra
progress/results panel opens automatically. Errors and consequential warnings
remain visible through existing notices, and full scientific reports remain
explicitly inspectable in Jobs. Temporary chemistry, approximate repair, unchanged
fixed/inactive rows and local-improvement/convergence limits remain those documented
in MINIMIZATION.md; toolbar uniformity is not additional scientific qualification.


## Structure editor reliability and qualified additions (issue #147)

Side-chain mutation preserves retained authored bonds, orders, IDs and exclusions,
including deliberate backbone/peptide cuts. A specific warning identifies an
unresolved backbone; incompatible N/CA/C/existing O elements refuse before template
computation. Existing missing-O behavior and single-conformer template admission
remain. A new PRO N–CD closure is narrowly permitted for ARG/GLN/GLU/LYS sources
when the source template does not require it, the pair is absent and unexcluded.
Its inferred provenance and measured unoptimized distance are explicit. Excluded
closure remains open; reverse retained topology is preserved with disagreement
warnings. This does not repair geometry or qualify protein preparation.

Affected-bond diagnostics inspect every retained conformer with the existing
extreme-distance thresholds (<0.4 or >3.0 Å), cap details at 100 and report complete
counts. Finite coordinates with nonfinite derived lengths refuse atomically.
Protein overlap still checks active-frame all-pair strict <0.4 Å existence, now with
exact bounded-memory spatial queries and the predecessor's explicit-axis float64
norm arithmetic. This is an overlap predicate, not an element-aware clash model
or a universal linear-time/capacity claim.

Ligand bond rotation uses the chosen fixed→moving axis independently in each
conformer, reducing finite degrees modulo a turn before trigonometry. Axis endpoints,
fixed material and disconnected spectators remain exact; coordinates alone change.
Affected all-conformer diagnostics and result-size limits still apply. Huge finite
angles have the periodic meaning of the actual representable float. No-op rotation
returns diagnostics without publication or altering original metadata. Rotation
neither assigns stereo nor optimizes strained conformers.

The five added neutral fragments use the existing seeded fixed-template builder:
cyclopropyl C3H5, cyclobutyl C4H7, cyclopentyl C5H9, cyclohexyl C6H11 and methoxy CH3O
as final attached groups. Internally validated transient placement ownership retains
their actual generated H coordinates through automatic reconciliation in every
conformer. Existing fragments retain their established reconciliation. Proper local
matrices, mapping, graph and ordinary C/O/H chemistry are checked; there is no
client-supplied bypass or runtime rigid-fit inference. Parent-site H still follows
ordinary policy. Represented displacement error above 1e-8 Å produces a bounded,
conformer-specific precision warning; it is a reporting threshold, not physical
admission. Collapsed generated rows, nonfinite geometry or extreme internal bond
lengths refuse. No ring fusion, arbitrary fragment library, new bond-length/angle
or stereochemistry authoring, isotope/radical schema, rotamer search, chemistry
assignment or comprehensive preparation is included. See the
[scope dispositions](plans/issue-147-structure-editor-reliability.md#requirement-disposition).


### Provisional aromatic carbon H in automatic authoring (issue #147 correction)

Automatic H maintenance alone supports a narrow authored-sp2 carbon assumption,
including incomplete aromatic chains/rings. Ordinary unlabelled nonradical C with
assigned charge zero, consistent single/aromatic heavy edges, at least one aromatic
edge and degree one through three targets total attached H = three minus heavy
neighbor degree. Existing trigonal-planar placement is approximate and unoptimized;
all heavy coordinates and authored bonds remain fixed. Warnings and inference
provenance explicitly disclose the assumption. A complete H-operation report does
not validate aromaticity, choose protonation or certify preparation.

Do not round fractional aromatic bond-order sums: fused degree-three aromatic
carbon has H0 even when three aromatic edge orders sum to4.5. Unknown/charged or
protected identities, heteroaromatic sites, incompatible alternates, mixed ordinary
multiple/unknown/contradictory edges and excessive degree retain H with diagnostics.
Whole-site/all-conformer staging and existing resource/protection gates remain.
Legacy reconcile_if_possible and additive completion retain their prior boundaries.
No global aromatic perception, ring repair or implicit bond/charge assignment is
introduced. Each edited edge revisits its endpoints; the local degree rule does
not rely on subsequent full-ring interpretation to repair previously skipped sites.

The compact H display control independently reuses selection styling's exact-H
appearance command, effective All/Polar/Mixed state and inheritance reset. It only
affects existing graph-targeted H preferences; master visibility, isolation and
explicit hiding remain separate. It does not create H or change molecular chemistry.


## Measurements and close contacts

Distance, angle and signed torsion use explicit ordered canonical participants and
current complete finite coordinates in the existing Cartesian frame. Source facts
that indicate missing coordinates make geometry unavailable even when placeholder
numbers exist. Viewer and shared measurements use canonical atom coordinates;
contact reads additionally require exact agreement with the active conformer.
Cross-entry geometry assumes entries share a meaningful frame; no alignment, periodic boundary, symmetry
image, preparation or energy calculation is performed.

Distinct coincident atoms have distance0. Nonzero collinear angle legs give0/180°;
a zero angle leg or collinear torsion plane has unavailable geometry. Partial angle
or torsion targets never produce a smaller-kind readout. Every coordinate/model/
placement/minimization preview pauses saved and draft geometry. Invalid saved
references remain recoverable records, with their native drawing omitted.

Native saved geometry retains ordered loci in grouped public representations, with
one full-text layer. Display anchors use current native atom centers: distance
midpoint, angle vertex, torsion central-bond midpoint. These anchors change text
placement only. Names, units and signed values remain application formatted; an
installed label can still overlap or be occluded. Radius-dependent text scaling is
disabled; font quality is retained. Exactly collinear0/180° angles have no unique
arc plane: the native sector/arc can collapse and emit a non-invertible-matrix
warning while the numerical angle, full label and vertex anchor remain valid.
These warnings are retained. Coincident distance0 can have a label without a
nonzero-length line. Native qualification checks finite position/center attributes;
it does not establish every possible GPU attribute on every host.

Close contacts are sorted within-entry nonbonded pairs with inclusive minimum and
cutoff. The declared float64 predicate uses `max(math.hypot(dx,dy,dz), max(abs(delta)))`
and inclusive comparisons. A single-point infinity-norm tree query is a candidate
superset; the predicate determines final membership. All recorded bonds exclude
pairs regardless of order certainty. Missing/nonfinite geometry rejects the whole
operation, including zero/one-site inputs. Finite extreme coordinates can exceed
the index's numerical range and are refused explicitly. Active conformer and
canonical atom coordinates must agree exactly, including nondefault active frames;
a disagreement refuses the complete read rather than guessing which frame to use.
No alignment, tolerance or source-coordinate rewrite repairs that ambiguity.

The viewer uses minimum0.5Å, default cutoff2Å and maximum cutoff10Å; API/core
minimum0 retains coincident nonbonded pairs. Proximity alone does not establish a
chemical clash, bond, interaction energy or new interaction family. Capacity,
response-size, deadline and sampled resident-memory refusals discard the entire
search. These limits qualify the measured portable workload rather than every
admitted source shape or all-host latency. See [API limits](API.md#measurements-and-close-contacts).

## Exact ligand designation and disposable depictions (#158)

A designation records one complete observed instance within one entry, with stable
intent, canonical atom membership, origin and assessed source. Instance identity
and chemical interpretation are separate qualifications. Complete observed source
membership can remain selectable when formula, molecular weight, charge or 2D
chemistry is unavailable. Those molecular values require strict qualification;
observed atom-charge sums are not shown as qualified molecular charge.

Small-molecule candidates follow qualified connected fragments. Macromolecular
source instances follow the observed hierarchy. Automatic mmCIF recognition
requires verified original entity/asymmetry/atom mappings and consistency with a
present nonpolymer scheme. Exact legacy originals can recover missing receipts;
contradictory retained evidence cannot establish eligibility. Water and true
monoatomic ions are excluded; implicit-H multiatom ions remain distinct molecules.
Unresolved alternatives, cross-boundary links, branched units and unsupported raw
classes disclose their uncertainty and suppress automatic choice. Missing bonds
never establish a collection of guessed molecules. Multiple candidates require a
deliberate instance choice.

Editable labels and chemical properties do not replace canonical source lineage.
Unambiguous anchored additions/removals can preserve intent. Known splits, merges,
lost anchors or ambiguous ownership mark it stale while retaining its former
identity and recovery reason. Clear persists independently of automatic recognition.
Undo/Redo restores recorded intent, including original provenance. Assessment
revision after archive import is historical provenance; current immutable source
identity governs freshness.

Depiction uses a disposable qualified molecule. The original upload and canonical
coordinates, charges, H, stereo and graph are preserved. Strict current graph facts
or exact unchanged-original recovery support composition and layout; unknown
chemistry remains unavailable. No protonation, neutralization, desalting, capping or
preparation is performed by choosing or drawing a ligand. Changed chemistry
previews expose composition and 2D as unavailable until committed inputs qualify.

Exact-original recovery does not qualify dummy atoms or atom/bond query predicates.
Their complete candidate may remain selectable, but formula, mass, charge and
depiction are unavailable with a reason. Qualified isotope, radical and stereo
representations retain their source facts. Water identity uses qualified physical
composition, including isotope-labelled H/O and complete H accounting; it does not
compare isotope-explicit formula text with a single spelling. Compatible established
PDB/mmCIF water membership may remain source-assigned when H/charge facts are
incomplete, without inventing qualified chemistry. Historical water labels cannot
exclude proved current nonwater or override raw nonpolymer ownership by name.

Occurrence counts describe the complete current entry. Qualified representation
counts use canonical isomeric graph representations, retaining isotope, charge,
radicals, supported stereochemistry, explicit H graph nodes and qualified total
attached H. They do not normalize protonation, tautomers, salts or explicit H
nodes. Original atom maps, identifiers, coordinates and display labels are not
chemical equivalence keys. Unsupported query, dummy, enhanced/nonordinary stereo,
structural-group or bond semantics make a chemical total unavailable. Unknown
potential instances prevent partial totals from being presented as exact.
Independently verified original source-entity counts describe source identity,
including after edits; their label does not assert chemical equality. Existing
source qualification limits remain, including multiple nonpolymer residues within
one asymmetry. Counts add no preparation, designation or persistent molecular state.

Counting admits at most 1,024 potential instances / 8,192 candidate sites / 1,024
sites per candidate, with a cooperatively polled two-second batch budget. Refused
or busy counts remain explicitly unavailable while exact instance choice can
remain usable. The 64-entry / 256-KiB-per-entry / 8-MiB cache limits measure encoded
summary bytes, not Python heap or process RSS. Warm reads avoid rebuilding the
count index but retain existing source checks and preparation. Portable workload
measurements do not establish universal latency or a hard interruptible deadline.

Candidate layout is limited to 1,024 atoms, each SVG to 512 KiB, and retained content
to 1,024 records/128 MiB with conservative shared-reference accounting. At capacity,
existing matching content remains usable and new publication is explicitly declined.
Source bindings may rotate within 4,096 records. Original parsing/indexing remains
subject to upload bounds; the layout cap does not bound whole-original work. These
are local retained-depiction bounds, not limits on unrelated project uploads.

Unverified canonical inputs block publication. A valid canonical edit can proceed
when an optional original fails verification, while its designation becomes stale
or unresolved with a recovery reason. Original/candidate/depiction verification
failures are surfaced; cached failed inputs cannot be submitted as verified choices.
An unavailable or failed depiction does not invalidate an independently exact
selectable instance. Derived SVG corruption is refused without changing molecular
sources; restoring valid output bytes is distinct from requalifying an original.


## Live ligand properties

The #159 development workflow calculates versioned descriptors for one exact
designated canonical instance. It is not a preparation, protonation, tautomer,
desalting, salt-selection or validation procedure. Unsupported chemistry remains
unavailable with a reason; missing charge/order is not guessed neutral/single.
Original uploads and the canonical molecular model are not changed by calculation.

Observed heavy/hetero/carbon counts and independently qualified formal charge may
succeed when model descriptors cannot. A finite numerical zero is distinct from
unavailability. Carbon-free fraction sp³ is undefined. Net charge 0 does not establish
absence of formally charged atoms; the auxiliary charged-atom fact can be unknown.

The disposable model normalizes admitted ordinary terminal H with a checked
expanded-H round trip, preserving rather than erasing isotope/radical/nonterminal-H
and stereochemical limitations. HBD/HBA use RDKit `CalcNumHBD`/`CalcNumHBA`, TPSA
uses `includeSandP=False`, Crippen logP/MR uses `includeHs=True, force=True`, and
rotatable bonds use `Strict`. Rings are perceived RDKit rings, not graph cycle rank.
Calculated logP is not measured logP, logD, pKa, permeability or binding affinity.
Registry plotting domains do not clip values or certify a property/profile verdict.

A relevant changed molecular preview withholds property values and is labelled
Preview; committed numbers are not a claim about proposed chemistry. Camera/hover/
visibility changes do not request chemical calculation. Coordinate-only reuse still
requires matching graph semantics and a fresh current/original source proof. A
candidate/depiction success alone cannot restore invalidated numerical results.

The kernel admits at most 1,024 designated atoms before H normalization and 4,096
considered bonds. API source admission, per-operation byte budgets, cache and worker
controls are separate bounds, not larger chemical-model domains or universal latency/
whole-process memory guarantees. Both complete candidate and actual merged-commit
portable qualifications and actual v0.36.0 reader/writer checks pass. The actual
M2 observations miss latency targets in 38/40 cold, 20/40 cache, 47/84 feedback
and 4/4 bulk measurements. Cold median/p95/max is 2,832.35/3,619.9/3,654.1 ms;
matching-cache median/p95/max is 100.65/121.8/123.6 ms, with zero new warm jobs.
Cancellation feedback peaks at 11.5 ms; it measures consumer feedback and late-reply
retirement rather than worker termination latency. Hidden mobile retirement latency
is unavailable for 20 cold and 20 warm observations. The 10,115 discrete case samples
do not establish simultaneous process totals or complete browser/GPU/short-lived
accounting; wrapper CPU/RSS/load remains unavailable. All 92 renewals, 27,243,680
UTF-8 response bytes and 132 consumer updates are retained. No strict-host
certification, causal speedup or regression claim follows. Historical measurements
remain separately identified in the [release evidence](https://github.com/ManuelSe/Neistra/releases/tag/v0.37.0).
See [Live ligand properties](LIGAND_PROPERTIES.md) for all 14 definitions, units,
recovery behavior and current operational limits.

## Sourced physicochemical profiles

Seven versioned adaptations share exact strict/inclusive constraints, descriptor
methods and declared representation limits. Values, units, individual outcomes,
source publications and adaptations remain inspectable; missing or failed inputs
never become zero or a pass. The two unsupported named methods remain explicitly
unavailable because their required inputs cannot be supplied defensibly. Profiles
do not predict experimental success, exposure, permeability or binding affinity.

The focused measurement fixtures establish bounded neutral C/N/O input, current
source/provenance and numerical consistency. Equal numbers from no-original and
original-assisted qualification can have different input hashes; both identities
are preserved and checked separately. Actual edited graphs must qualify without
original recovery masking the edit. Exact Undo/Redo and immutable uploaded originals
verify in this scope. These fixtures do not establish broad chemical applicability.
The complete v0.38.0 release qualification retains those scientific limits. The
v0.39.0 sidebar and radar presentation is described below; entry filtering remains
#162 under the parent plan. See the
[profile contract](plans/issue-160-physicochemical-profiles.md).

The actual v0.38.0 merged run preserves 44 offline reports, 176 finite vectors and
1,232 trial-versus-actual comparisons. Six published Edit/Undo/Redo contexts add
84 independent context comparisons and 28 observed API-value comparisons. All
2,159 inputs to the earlier scientific/workload assessments rehash unchanged
after the complete gate. These are toolkit and provenance checks, not independent
experimental validation or an expanded chemistry domain.

Portable timing targets remain unmet in 47 profile, 115 inherited-property and
one minimization observation: 163 workflow misses. Four deliberate policy
examples are separate. Cold/warm profile medians are 938.7/116.25 ms desktop and
935.8/118.5 ms mobile, with five cold and twenty warm observations per project.
All forty warm switches add zero jobs, allocations or demands. Hard work-order,
source-currentness, retention and resource assertions pass; latency misses are
retained under D-148. Hidden retirement and complete browser/GPU accounting remain
unavailable. Separate parent/child RSS peaks are not simultaneous totals. There
is no strict-host, speedup, physical-device or universal-capacity qualification.
Earlier candidate measurements remain separately identified in the
[release evidence](https://github.com/ManuelSe/Neistra/releases/tag/v0.38.0).

## Ligand information sidebar

Version 0.39.0 presents the existing designation, depiction, property and profile
methods in one deliberate entry/instance context. It adds no chemical method or
expanded chemistry domain. Formula, charge, drawing and values retain their own
qualified current-source bindings and failure states. A successful depiction or
cache hit cannot restore numerical authority after a physical source failure;
current matching property reads must qualify it independently.

Radar domains are display scales. Missing values remain gaps, clipped values keep
their exact table values, and plot area is not a quality score or prediction.
Interactions remain an unavailable exact-input integration boundary; no diagram
detection or layout is delivered. Existing general Inspector tools remain available.

The exact merged qualification records 142 missed diagnostic property/profile
targets across 410 actual comparisons. Candidate 143/410 and earlier focused
observations remain distinct. Four deliberate policy examples are excluded from
these workload counts. Bulk active readiness is 7,578.8/8,367.4 ms for desktop
repeated/distinct inputs and 5,044.4/6,441.0 ms for compact repeated/distinct inputs;
all exceed the five-second diagnostic target. These portable observations do not
establish a regression cause, speedup or strict-host timing qualification.

Primary-only RSS, browser/GPU peaks and simultaneous total memory are unavailable.
Separate sampled parent/child values cannot be added into a simultaneous peak.
Cancellation observations do not qualify hidden retirement or sole-worker
termination latency. Recorded keyboard, zoom, narrow-layout, focus and equivalent
table checks do not constitute physical-device or screen-reader certification.
The [v0.39.0 release](https://github.com/ManuelSe/Neistra/releases/tag/v0.39.0)
retains these limits and each campaign's distinct evidence identity.

## Entry-filter qualification

Entry filters consume the same qualified current committed sources, descriptor
methods and profile definitions. They do not prepare chemistry, change molecular
state or turn unavailable values into zero. Preset source eligibility is separate
from per-value qualification. Changed-preview values do not filter committed data.

The component qualification accepts44 exact case identities across nine actual
run groups. Seven selected closed passing cases are prefixes of failed whole
attempts; those whole failures and unrun cases remain retained. Historical source
capsules, actual terminal/prospective identities, current-source equivalence and
separate scientific/resource/provenance assessments establish bounded reuse.
This is not44 newly executed cases at the final release version. The additional
24-case workflow/theme/runner/boundary/zoom campaign has its own source identity.

The D-216 correction changes active/bulk opportunity accounting. Earlier fairness
order, timing and retained-resource observations keep their original worker
identity; they do not qualify the corrected scheduler. The correction passes210
backend controls and20 shared-backend browser cases. Fresh native10/private4
qualification now supplies four current-worker cases, with independent semantic,
performance and complete-custody acceptance. The current composition retains40
historical nonfairness identities only for unchanged contracts and replaces four
fairness slots by exact file/title/runner identity. It does not reuse old worker
ordering or timing as current qualification. Complete release gates and final
same-candidate reconfirmation remain separate.

The32-entry/16384-atom/250ms default is supported within recorded portable
workloads. Earlier8192-atom cohorts have at most44 atoms per source, so even a
conservative32-source wave fits below8192; the atom cap cannot change their chosen
prefix. Separate real8193/16384-source cases exercise large-source admission and
truthful unavailable values above the1024-atom calculation limit. This does not
qualify arbitrary large-source mixtures, simultaneous64MiB captures or peak memory.

Traced fairness uses the explicitly controlled first productive bulk turn and the
original observation deadline. Source-bound worker replay proves active priority,
ordinary-job progress and later bulk progress within that experiment. Ungated
untraced cases measure ordinary automatic update timing and claim no productive
order. Both runners retain1001 current source/report joins per case; the ordinary
job retains its exact pre-edit input. Final32 execution records per case do not
represent complete historical private capture.

A single rejected old-source HTTP409 READ in each fixed edit case has an unavailable
response body. Its literal observer record is retained as nonnumeric only after
exact old/current source, successful edit, observer ordering and complete current
READ/ACK/READY recovery checks. It contributes zero reports or physical-failure/
recovery authority. The server error code and cancellation cause remain unknown.
All successful transport, scientific, sealed/source, ownership, resource and
original-deadline joins still apply. Original/audited stores are never SQL inputs;
actual private analysis used newly authorized disjoint copies that are now closed.

Current native10 ungated desktop/emulated-mobile feedback is107.9/74.7ms. Desktop
misses the preserved100ms portable target by7.9ms; automatic network READY is
3034.1/2855.0ms against5000ms. Mobile old values were not visible at the trigger,
so visible retirement is unmeasured. Earlier98.4/71.4ms feedback and3891.9/2960.9ms
READY retain their historical worker identity. Earlier acquisition probes retain substantial cold,
warm and bulk target misses; those timings are diagnostic harness observations,
not current App-throughput predictions. Post-render1000-entry name-event feedback
is59.0/40.4ms, but16 of19 operations exceed100ms, with maxima2692.3/2109.9ms and
41175/41165 DOM nodes. No statistical speedup, optimal-policy, universal100ms,
strict-host, physical-device, screen-reader or complete browser/GPU/whole-process
memory qualification follows. Complete candidate/merged release gates and final
all-seven review remain separate from these accepted component results.


The subsequent D-217 correction changes two frontend presentation bodies for
native group-drag feedback and stable named-group destinations. The qualified
native10/private4 experiments contain no groups or drag, with unchanged scientific,
scheduler and private-consumer bodies. Their accepted component results keep
original catalogues and timing identities under explicit architecture impact
assessment. No new performance measurement or scientific-domain expansion follows
from this presentation correction. Fresh workflow, visual and full release gates
remain independent requirements.

## Prepared phosphate ligands

The current interpretation supports single-conformer PDB residues with
complete explicit hydrogen, full occupancy, unique source labels and
reciprocal connection records including multiplicities. It requires an
unbound, connected graph and verified component chemistry. The supported
variant has fully deprotonated phosphate terminals. A fragment requires
exactly one supported ester boundary, an explicit terminal anion and
a single omitted branch. No absent atoms are rebuilt.

Unspecified charges remain unknown on the source atoms. Where the full
model qualifies, reported charge and bond orders describe the inferred
current graph. This does not predict protonation at a given pH. Conflicts,
ambiguous mapping or unsupported attachments prevent using that model.
Independent atom counts and separately qualified reference results can
remain available. Other input formats retain their existing checks.
