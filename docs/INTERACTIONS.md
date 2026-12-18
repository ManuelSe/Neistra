# Molecular interactions

Open **Interactions** (network icon) at the right end of the viewer quick-action
toolbar. Choose independent interaction types and **Inter** / **Intra** scopes.
The eye control hides/reveals markers while retaining types, scopes, target and
appearance. A quick eye action is also available beside the configured launcher.
Opening, closing or collapsing the panel does not change molecular data. Opening
alone starts no analysis; no category is automatically enabled. Choices last for
the current project session and survive renderer remounts. Switching projects or
reloading restores types off, Inter on, Intra off and default appearance.

## Targets and contact inspection

**All visible** shows qualifying contacts across visible entries and components.

**Selection** captures the current atom selection when you enter that mode. If
the selection changes later, choose **Update from selection**. Select atoms in
contact details leaves the captured target in place. A contact must involve the
selected atoms in one participant group and an environment group outside the
selection. Complete donor/H, ring, and charge groups are retained.

**Binding site** uses the exact **Ligand of interest** on the inspected entry.
If inspection is empty or points to an excluded entry, a sole current
designation in the workspace can supply the target. If several entries have designations, inspect the one you want to use.
The adjustable radius defaults to **5 Å**. The ligand must supply one complete
participant group. At least one atom of the environment group must fall within
the radius of any observed ligand heavy atom. The radius includes its boundary
and leaves the original interaction geometry intact.

Captured selection IDs survive valid coordinate and chemistry changes. Binding
site follows the currently valid designation. If its ligand is hidden, show the
entry or its components, or clear isolation. A missing or stale designation
requires a current choice in Ligand information. **Inter** and **Intra** describe
molecular identity independently of the target.

Open **Contacts** to inspect a paged list, with at most 30 rows displayed at once.
Details identify canonical entry/residue/atom participants and named evidence in
Å/degrees. **Focus** changes the camera for an installed eligible contact;
**Select atoms** explicitly selects the full participant union. Neither action
changes chemistry or the captured interaction target. Old details retire when
immutable analysis inputs change. Passive canvas lines do not intercept molecular
picking. Contact-specific canvas text and the separate 2D diagram are not included.

**Warnings** groups input explanations by entry and cause, retaining distinct
messages and exact known affected IDs. Select affected atoms is available only
when those identities are current. Known IDs are not a claim that all affected
sites were mapped. Follow the explicit preparation guidance; no automatic repair
or hydrogen generation occurs. Scientific criteria remain in Help; category
color/width/reset controls are under **Advanced appearance**, for this session only.

## Counts and readiness

Detected counts describe qualified records for current visible-entry analysis
inputs, the captured target and scopes. Component/H/isolation display gates within
those entries can suppress shown markers without removing detected records. Counts
do not mean unique residue partners or complete chemical assessment. Shown
counts acknowledge eligible native installation for the current display generation,
including native hydrogen visibility. Installed records may be occluded or outside
the camera view. Pending/error/preview states cannot claim an exact shown count.
Hidden participants can therefore yield zero shown while qualified records exist.
Coincident interaction endpoints also prevent a nonclash line from being drawn;
that contact remains detected, with its full participants and metrics available.
Details explain the unavailable marker, disable Focus under the installed-marker
policy, and retain Select atoms. The existing coincident-clash cross remains drawn.
The closed launcher uses distinct supplementary pause, uncertainty, loading and
error cues alongside its accessible status description.

Input coverage is conservative: the existing typed/radius-bearing atom counters
and warnings are not per-kind eligible-site or pair completeness percentages.
Partial/unavailable guidance must not be interpreted as an independently measured
percentage of every potential interaction family.

## Scientific profile and lifecycle

Analysis uses immutable normalized structures from visible entries in the current
workspace Cartesian frame. Separate entries have no cross-entry covalent bonds.
Disconnected small molecules inside one entry remain separate molecules. Source
polymer instances stay together when coordinates change. It does not apply
crystallographic symmetry, periodic boundaries or automatic alignment.

Results are geometric screening, not evidence of binding or an energy estimate.
**Partial coverage** means some chemistry or connectivity could not be assessed;
zero detected does not imply a complete assessment. Warnings shows preparation
guidance and grouped structured warnings. Verified metal coordination preserves a local link in the structure while
keeping it out of covalent molecular grouping. Coordination has no interaction
marker category. Ambiguous alternate sites and relationships are omitted where
their identity or geometry is unqualified. Local exclusions account for paths
through an omitted covalent site. PDB peptide edges follow the import decision
across all supplied models. Analysis-only templates leave
molecular artifacts, original uploads, history, jobs, scenes and archives
intact.

Markers pause during coordinate previews. Cancel restores matching committed
results; Apply analyzes the new committed artifacts. Type/scope and visibility
changes filter a cached analysis. Camera, selection and theme do not rerun it.

The fixed `interaction-v1` clash rule uses pinned RDKit element radii and at least
0.4 Å overlap, with exclusions through three covalent bonds. Incomplete covalent
connectivity suppresses within-molecule screening. Analysis has explicit limits:
100,000 atoms, one million spatial candidate admissions, ten million local
connectivity edge visits, 20,000 records, 30 seconds, and one active request per
API process. An analysis that reaches a limit returns no partial result.

Drawing has a separate ceiling of **500,000 conservatively estimated line
segments** for the entire current overlay. A single unusually long group-center
marker can exceed it even when the scientific result is below 20,000 records.
Preflight refuses the whole overlay before native allocation or previous-buffer
mutation. It does not truncate contacts, simplify patterns, substitute endpoints
or change detection. The error keeps detected contacts, evidence and Select atoms
available; Focus and confirmed shown counts stay unavailable. Narrow the target
or choose fewer types to recover from cached analysis. This is a drawing admission
bound, not a promise of latency or total browser memory at the ceiling.

Hydrogen bonds require chemically typed donors/acceptors and supplied explicit H.
Markers connect H to the acceptor heavy atom. Donor–acceptor ≤3.5 Å, H–acceptor
≤2.5 Å, donor–H–acceptor ≥130°, and applicable H–acceptor–heavy-base ≥90°.
Undefined required geometry is skipped. For a qualified H bond,
the H–acceptor and donor–acceptor pairs are exempt from clash detection
even when H-bond display is off. Deliberately hidden polar H
hides its markers; no automatic preparation or donor-heavy substitute is used.

Hydrophobic contacts connect nonpolar carbon pairs within 4.0 Å, requiring an
established carbon/hydrogen-only neighborhood and local covalent exclusions.
Small-molecule typing validates supplied bond orders and charges with pinned
RDKit. Canonical amino acids use only observed, unambiguous OpenMM template sites;
missing or contradictory sites and uncertain ligand chemistry produce warnings.
A complete observed heavy-atom match to a preserved component template can
support hydrophobic and aromatic geometry. Source-declared aromatic rings
require consistent aromatic orders or a compatible pattern of alternating
double bonds. Carbon neighborhoods with conflicting H attachments or more
than four total bond orders are skipped. Incomplete macromolecular ligand
graphs leave polar and ionic roles unavailable. Charge, protonation and donor-H
roles require their own qualified evidence.

An exact match to the pinned offline chemical component dictionary can supply
an attributed internal model for a supported ligand. Each deposited model must
retain compatible ligand identities, occupancy and charge evidence. Explicit
component chemistry in the source can rule out the reference. Reference edges
can exclude covalent neighbors from contact searches while preserving the
current graph. Verified zero occupancy in the active model excludes a site
from contacts.
Reference-derived hydrogen
bond roles use retained heavy neighbors and complete compatible observed H.
Verified coordinated and unqualified linked sites remain outside this role
assignment. Unsupported charged sites retain the current chemistry requirement.
The analyzer uses supplied H positions and provides no reference-derived
bound charge or ionic groups.

A [prepared phosphate ligand](SCIENTIFIC_LIMITATIONS.md#prepared-phosphate-ligands)
can provide an inferred current model, including a qualified fragment.
Look for the prepared chemistry warning and select the affected atoms to
inspect its extent. Only observed H atoms can donate. A neutral aromatic
nitrogen with three neighbors is excluded from acceptors. Aromatic rings
require aromatic perimeter bonds. Nonbridging oxygens of each qualified
phosphate form one ionic group, including the oxygen drawn as P=O.
The group center is their mean position. Its charge is the sum of their
formal charges. Screening by distance and angle does not measure energy.

With **Inter** enabled, turn on **H bonds** for the initially visible
entries. **Binding site** follows the active ligand in the inspected
entry. **Selection** retains the captured atoms until you update them.
Compare detected and shown counts. Partial coverage means some sites
could not be assessed. Hidden participants and coincident endpoints
can prevent a detected contact from appearing as a line.

π–π requires complete aromatic 5/6-member rings, center distance≤5.5 Å and either
parallel planes (acute angle≤30°, both offsets≤2 Å) or T geometry (angle≥60°,
minimum offset≤2 Å). Ring plane RMS≤0.1 Å; degenerate rings are unassessable.
Cation–π connects a positive charge-group center to a ring center within 6.0 Å,
offset≤2 Å and vector≤30° from the ring normal. Salt bridges use opposite charged
groups with nearest group site≤4.5 Å and no H-bond angular requirement. Shared
carboxylate/guanidinium charge sites produce one group marker. Salt and H bonds
can both be present. Patterns and colors distinguish all six marker types.

Canonical ASP/GLU negative and LYS/ARG positive side-chain conventions are warned
analysis assumptions only when supplied charges/protonation do not contradict
them. Histidine and terminal charges are never assumed. Histidine acceptor N
requires observed tautomer evidence. Neutral ionizable groups are not cations.
Protein connectivity uses observed template bonds and warned consecutive source
peptide links within a polymer instance, preserving grouping under movement.
Missing heavy atoms, gaps or ambiguous cross-residue links suppress affected
scope-dependent results or unsafe within-molecule exclusions. Chemically defined
ligands use supplied graph evidence; CCD assignment remains separate.

Reuse requires the same included inputs and artifact identities. Exclusion
retires affected results and selection targets. Use **Update from selection**
to capture included atoms again. Warnings and coverage follow current inputs. Busy, limit and timeout errors withhold the result.
If a workspace change interrupts analysis, the panel can retry once while
the same inputs are active. For persistent errors use Retry after resolving
the cause. Binding-site filtering has its own bounded
work check and can recover by narrowing the visible environment or using
Selection. CCD ligand
assignment is tracked separately in [#52](https://github.com/ManuelSe/Neistra/issues/52).

Exactly coincident clash endpoints use a three-axis cross centered at their true
shared coordinate (0.15 Å half-length). This is a marker, not inferred molecular
geometry. Native overlay updates reuse attached geometry buffers; type additions
and coordinate changes preserve current endpoints and group/color assignments.

Observed acid H conflicting with supplied negative ASP/GLU side-chain charge
suppresses its acid oxygen typing and ionic/H-bond markers, with an explicit
warning. Resolve the contradictory input; no replacement protonation is guessed.
