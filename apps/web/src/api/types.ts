import type { LigandDesignation } from "../ligands/types";
export type StructureType = "protein" | "ligand" | "complex" | "solvent" | "unknown";

export type HydrogenPolicy = "preserve" | "complete_if_possible" | "reconcile_if_possible" | "automatic";
export type HydrogenGeometry = "linear" | "trigonal_planar" | "tetrahedral";
export type HydrogenAction =
  | { operation: "hydrogens.complete"; scope: "selection" | "entry" }
  | { operation: "hydrogens.add"; count: number; geometry: HydrogenGeometry; orientation: number };
export interface HydrogenReport {
  status: "complete" | "partial" | "unchanged" | "unresolved";
  target_count: number; completed_count: number; unchanged_count: number;
  skipped_count: number; unprocessed_count: number; added_hydrogen_count: number;
  diagnostics: { atom_id: number; reason: string; message: string; conformer_ids: number[] }[];
  reason_counts: Record<string, number>; diagnostics_truncated: boolean;
}
export type BondAction = { operation: "bond.set"; order: number | null; automatic?: true } | { operation: "bond.delete" };
export interface BondRotationAction { operation: "bond.rotate"; moving_endpoint_id: number; angle_degrees: number }
export interface HydrogenReconciliationReport {
  policy: "reconcile_if_possible" | "automatic";
  status: "complete" | "partial" | "unchanged" | "unresolved";
  target_count: number; completed_count: number; unchanged_count: number;
  skipped_count: number; unprocessed_count: number;
  added_hydrogen_count: number; removed_hydrogen_count: number; moved_hydrogen_count: number;
  sites: { atom_id: number; status: "complete" | "unchanged" | "skipped" | "unprocessed";
    geometry: HydrogenGeometry | null; added_hydrogen_ids: number[];
    removed_hydrogen_ids: number[]; moved_hydrogen_ids: number[] }[];
  diagnostics: HydrogenReport["diagnostics"];
  reason_counts: Record<string, number>; diagnostics_truncated: boolean;
}
export type ModelPlacementAction =
  | BondAction
  | BondRotationAction
  | HydrogenAction
  | { operation: "atom.add"; element: string; charge: number | null; direction: number; coordinates?: [number, number, number] }
  | { operation: "fragment.attach"; fragment: FragmentName; direction: number; rotation: number };

export interface ModelPreview {
  rotation?: {
    axis_atom_ids: [number, number]; moving_endpoint_id: number; angle_degrees: number;
    rotating_atom_count: number; fixed_atom_count: number; no_op: boolean;
  } | null;
  moved_atoms?: { atom_id: number; before: [number, number, number]; after: [number, number, number] }[];
  removed_atoms?: { atom_id: number; coordinates: [number, number, number] }[];
  hydrogen_report?: HydrogenReport | null;
  hydrogen_reconciliation_report?: HydrogenReconciliationReport | null;
  entry_id: string;
  expected_revision: number;
  expected_artifact_id: string;
  atoms: { preview_id: string; element: string; coordinates: [number, number, number] }[];
  bonds: { start: [number, number, number]; end: [number, number, number]; order: number | null; aromatic: boolean }[];
  removed_atom_ids: number[];
  warnings: MolecularWarning[];
}

export type MolecularProposalGeometry = Pick<ModelPreview, "atoms" | "bonds" | "moved_atoms" | "removed_atoms">;

export interface MoleculeCreateResult {
  project: Project;
  entry_id: string;
  selection_after: Selection;
  warnings: MolecularWarning[];
}

export type SelectionEditAction =
  | ModelPlacementAction
  | { operation: "hydrogens.add_one" }
  | { operation: "atom.element"; element: string }
  | { operation: "atom.charge"; delta: -1 | 1 }
  | { operation: "atom.charge.set"; charge: number | null; automatic?: true }
  | { operation: "atom.delete" }
  | { operation: "hydrogens.prepare" }
  | { operation: "bond.create" }
  | { operation: "bond.order"; order: 1 | 2 | 3 }
  | { operation: "fragment.replace"; fragment: FragmentName }
  | { operation: "residue.mutate"; target_name: StandardAminoAcid };

export type FragmentName = "methyl" | "ethyl" | "hydroxyl" | "amino" | "carboxylic_acid" | "phenyl"
  | "cyclopropyl" | "cyclobutyl" | "cyclopentyl" | "cyclohexyl" | "methoxy";

export interface SelectionEditResult extends Omit<LigandEditResult, "report"> {
  applied?: boolean;
  hydrogen_report?: HydrogenReport | null;
  hydrogen_reconciliation_report?: HydrogenReconciliationReport | null;
  selection_after: Selection;
  report: Omit<LigandEditResult["report"], "operation"> & { operation: SelectionEditAction["operation"] };
  replacements: Record<string, number>;
}

export type ApplySelectionEdit = (
  entryId: string, artifactId: string, selection: Selection, action: SelectionEditAction, hydrogenPolicy?: HydrogenPolicy,
) => Promise<SelectionEditResult>;

export interface EditAttemptReceipt {
  server_instance_id: string;
  attempt_id: string;
  project_id: string;
  entry_id: string | null;
  kind: "model" | "selection" | "alignment" | null;
  expected_revision: number | null;
  expected_artifact_id: string | null;
  phase: "pending" | "finishing" | "finished" | "unknown";
  outcome: "saved" | "not_applied" | "unknown" | null;
  committed_revision: number | null;
  committed_artifact_id: string | null;
  reason: string | null;
}

export interface MolecularWarning {
  code: string;
  message: string;
  severity: "info" | "warning" | "error";
  operation: string;
  field: string | null;
  blocking: boolean;
}

export interface TrajectorySource {
  id: string;
  name: string;
  size: number;
  sha256: string;
  mode: "link" | "copy";
}

export interface TrajectoryDescriptor {
  segment_frames?: number[];
  seams?: string[];
  binding?: string;
  topology: TrajectorySource;
  segments: TrajectorySource[];
  atom_count: number;
  frame_count: number;
  timing: "recorded" | "inferred" | "unknown";
  duration_ps: number | null;
  warnings: string[];
}

export interface Entry {
  trajectory?: TrajectoryDescriptor;
  ligand_designation: LigandDesignation;
  ligand_assignments?: LigandDesignation[];
  id: string;
  group_id: string | null;
  name: string;
  description: string | null;
  structure_type: StructureType;
  original_filename: string | null;
  source_format: string | null;
  atom_count: number;
  atom_ids: number[];
  bond_count: number;
  residue_count: number;
  conformer_count: number;
  warnings: MolecularWarning[];
  viewer_settings: ViewerSettings;
  original_artifact_id: string | null;
  current_artifact_id: string | null;
  visible: boolean;
  locked: boolean;
  user_metadata: Record<string, unknown>;
  dirty: boolean;
  job_links: string[];
  generated_results: string[];
  created_at: string;
  modified_at: string;
}

export interface EntryGroup {
  id: string;
  parent_id: string | null;
  name: string;
  created_at: string;
  modified_at: string;
}

export type SelectionGranularity = "atom" | "residue" | "chain" | "structure";
export type SelectionSource = "viewer" | "project" | "sequence" | "inspector" | "saved";
export type SelectionMode = "replace" | "add" | "subtract" | "toggle";

export interface AtomReference {
  structure_id: string;
  atom_id: number;
}

export interface Selection {
  schema_version: 1;
  atoms: AtomReference[];
  granularity: SelectionGranularity;
  source: SelectionSource;
}

export interface SavedSelection {
  id: string;
  name: string;
  atom_references: AtomReference[];
  granularity: SelectionGranularity;
  warnings: MolecularWarning[];
  created_at: string;
  modified_at: string;
}

export type RepresentationStyle =
  | "cartoon"
  | "backbone"
  | "line"
  | "stick"
  | "thick-stick"
  | "ball-and-stick"
  | "space-filling"
  | "surface";
export type ColorScheme =
  | "element"
  | "chain"
  | "residue"
  | "secondary-structure"
  | "structure"
  | "custom";

export interface RepresentationSettings {
  id: string;
  style: SelectionRepresentationStyle;
  color_by: ColorScheme;
  custom_color: string;
  opacity: number;
}

export interface SelectionPocketSurface {
  profile: "pocket-v1" | "pocket-v2";
  seed_atom_references: AtomReference[];
  radius: number;
}

export type SurfaceSource =
  | { kind: "entry" }
  | { kind: "fragment"; profile: "molecular-v1"; atom_ids: number[] }
  | ({ kind: "pocket" } & SelectionPocketSurface);

export interface SurfaceAppearance {
  color_by: ColorScheme;
  custom_color: string;
  opacity: number;
  mode: "solid" | "mesh";
  inherit_atom_colors: boolean;
}
export interface SurfaceObject {
  id: string;
  name: string;
  visible: boolean;
  source: SurfaceSource;
  appearance: SurfaceAppearance;
}
export interface SurfaceCreateItem {
  entry_id: string;
  name?: string;
  source: SurfaceSource;
  appearance?: SurfaceAppearance;
}
export type SurfaceChange = Partial<Pick<SurfaceObject, "name" | "visible" | "source" | "appearance">>;
export interface SurfaceIdentity { entryId: string; surfaceId: string }
export interface SurfaceActions {
  create: (items: SurfaceCreateItem[]) => Promise<SurfaceIdentity[]>;
  update: (entryId: string, surfaceId: string, change: SurfaceChange) => Promise<void>;
  remove: (entryId: string, surfaceId: string) => Promise<void>;
  refresh?: () => Promise<readonly Entry[]>;
}

interface ViewerSettingsCommon {
  surface_objects: SurfaceObject[];
  selection_hidden_atoms: number[];
  representations: RepresentationSettings[];
  selection_representations: SelectionRepresentation[];
  selection_colors: SelectionColor[];
  selection_nonpolar_hydrogens: { show: boolean; atom_ids: number[] }[];
  components: {
    hydrogens: boolean;
    nonpolar_hydrogens: boolean;
    solvent: boolean;
    ions: boolean;
    ligands: boolean;
    nucleic?: boolean;
    lipids?: boolean;
    protein: boolean;
  };
  labels: {
    atoms: boolean;
    residues: boolean;
    chains: boolean;
    structure: boolean;
  };
}

export type SelectionRepresentationStyle = Exclude<RepresentationStyle, "surface">;
export type SelectionRepresentationChannel = "atomic" | "polymer" | "all";
export type SelectionDisplayChannel = Exclude<SelectionRepresentationChannel, "all">;

export type SelectionChannelColor =
  | { color_by: "custom"; custom_color: string }
  | { color_by: Exclude<ColorScheme, "custom">; custom_color?: null };

interface SelectionChannelTargets {
  channel: SelectionDisplayChannel;
  target_ids: number[];
}

interface LocalViewerAppearance {
  selection_hidden_polymer_residues: number[];
  selection_channel_colors: (SelectionChannelTargets & SelectionChannelColor)[];
  selection_channel_opacities: (SelectionChannelTargets & { opacity: number })[];
}

export type ViewerSettings = ViewerSettingsCommon & (
  | ({ schema_version: 2 } & { [Field in keyof LocalViewerAppearance]?: never })
  | ({ schema_version: 3 } & LocalViewerAppearance)
);

export interface SelectionChannelAppearance {
  color?: SelectionChannelColor | null;
  opacity?: number | null;
}

export type SelectionChannelAppearanceChange = { channel: SelectionDisplayChannel } & (
  | { reset: true; visibility?: never; appearance?: never }
  | { reset?: never; visibility: "hide" | "show"; appearance?: SelectionChannelAppearance }
  | { reset?: never; visibility?: never; appearance: SelectionChannelAppearance }
);
export type ChangeSelectionChannelAppearance = (change: SelectionChannelAppearanceChange) => Promise<void>;

export interface SelectionRepresentation {
  style: SelectionRepresentationStyle;
  atom_ids: number[];
}

export interface SelectionColor { color: string; atom_ids: number[] }
export type SelectionColorMode = "all" | "carbon";
export type SelectionAppearanceChange =
  | ({ property: "color" } & ({ action: "set"; color: string; color_mode?: SelectionColorMode } | { action: "reset"; color?: never }))
  | ({ property: "nonpolar_hydrogens" } & ({ action: "set"; show: boolean } | { action: "reset"; show?: never }));
export type ChangeSelectionAppearance = (change: SelectionAppearanceChange) => Promise<void>;

export type HydrogenAppearanceChange = Extract<SelectionAppearanceChange, { property: "nonpolar_hydrogens" }>;
/** Transient UI capture; never serialized as the appearance API payload. */
export interface CapturedHydrogenTarget {
  projectId: string;
  projectEpoch: number;
  seed: Selection;
  artifactIds: Readonly<Record<string, string>>;
  target: Selection;
}
export type ChangeHydrogenAppearance = (change: HydrogenAppearanceChange, capture: CapturedHydrogenTarget) => Promise<void>;
export type ChangeHydrogenTarget = (change: HydrogenAppearanceChange, target: Selection) => Promise<void>;

export type MeasurementKind = "distance" | "angle" | "dihedral";

export interface Measurement {
  id: string;
  name: string;
  kind: MeasurementKind;
  atom_references: AtomReference[];
  visible: boolean;
  warnings: MolecularWarning[];
  created_at: string;
  modified_at: string;
}

export interface CameraState {
  mode: "perspective" | "orthographic";
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  radius: number;
}

export interface Scene {
  id: string;
  name: string;
  camera: CameraState;
  entry_states: {
    entry_id: string;
    visible: boolean;
    viewer_settings: ViewerSettings;
  }[];
  selection: Selection;
  created_at: string;
  modified_at: string;
}

export interface Contact {
  atom_1: AtomReference;
  atom_2: AtomReference;
  distance: number;
}

export interface History {
  can_undo: boolean;
  can_redo: boolean;
  undo_description: string | null;
  redo_description: string | null;
  retained_commands: number;
  limit: number;
}

export interface Project {
  schema_version: 3;
  id: string;
  name: string;
  description: string | null;
  revision: number;
  checkpoint_revision: number;
  has_uncheckpointed_changes: boolean;
  created_at: string;
  modified_at: string;
  entries: Entry[];
  groups: EntryGroup[];
  saved_selections: SavedSelection[];
  measurements: Measurement[];
  scenes: Scene[];
  history: History;
  structure_patches: CoordinatePatch[];
  topology_patches: TopologyPatch[];
}

export interface ProjectListItem {
  id: string;
  name: string;
  description: string | null;
  revision: number;
  checkpoint_revision: number;
  has_uncheckpointed_changes: boolean;
  entry_count: number;
  created_at: string;
  modified_at: string;
}

export type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export interface JobInputRole {
  role: string;
  label: string;
  minimum: number;
  maximum: number;
  structure_types: StructureType[];
}

export interface JobResultRole {
  role: string;
  label: string;
  media_types: string[];
  importable_structure: boolean;
}

export interface JobDefinition {
  plugin_name: string;
  job_type: string;
  implementation_version: string;
  label: string;
  description: string;
  parameter_schema: {
    properties?: Record<string, {
      type?: string;
      title?: string;
      default?: unknown;
      minimum?: number;
      maximum?: number;
      anyOf?: unknown[];
    }>;
    required?: string[];
  };
  input_roles: JobInputRole[];
  result_roles: JobResultRole[];
}

export interface JobInput {
  id: string;
  ordinal: number;
  role: string;
  entry_id: string;
  entry_name: string;
  structure_type: StructureType;
  artifact_id: string;
  artifact_sha256: string;
  artifact_size: number;
  media_type: string;
  filename: string;
}

export interface ArtifactDownload {
  id: string;
  filename: string;
  media_type: string;
  sha256: string;
  size: number;
  download_url: string;
}

export interface JobResultArtifact {
  id: string;
  role: string;
  artifact: ArtifactDownload;
  filename: string;
  media_type: string;
  metadata: Record<string, unknown>;
  importable_structure: boolean;
  imported_entry_ids: string[];
  created_at: string;
}

export interface Job {
  id: string;
  project_id: string;
  plugin_name: string;
  job_type: string;
  implementation_version: string;
  status: JobStatus;
  parameters: Record<string, unknown>;
  progress: number;
  status_message: string;
  result_values: Record<string, unknown>;
  warnings: Record<string, unknown>[];
  error: { code: string; message: string } | null;
  provenance: Record<string, unknown>;
  cancellation_requested: boolean;
  inputs: JobInput[];
  results: JobResultArtifact[];
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  modified_at: string;
}

export interface JobEvent {
  id: number;
  job_id: string;
  sequence: number;
  kind: string;
  stream: string | null;
  message: string;
  data: Record<string, unknown>;
  created_at: string;
}

export interface JobResultImport {
  project: Project;
  imported_entry_id: string;
}

export interface ArtifactSourceIdentity {
  project_id: string;
  entry_id: string;
  current_artifact_id: string | null;
  original_artifact_id: string | null;
}

export type SourceIdentityEvidence = { kind: "absent" } | { kind: "invalid" }
  | { kind: "valid"; identity: ArtifactSourceIdentity };

export interface ApiErrorBody {
  detail?: {
    code?: string;
    message?: string;
    filename?: string;
    operation?: string;
    record_index?: number;
    warnings?: MolecularWarning[];
    reports?: ExportEntryReport[];
    source_verification?: "current" | "original";
    source_identity?: unknown;
  } | string;
}

export interface FormatCapability {
  format: "pdb" | "mmcif" | "sdf" | "mol" | "mol2" | "xyz" | "smiles";
  label: string;
  extensions: string[];
  media_types: string[];
  can_import: boolean;
  can_export: boolean;
  multi_record: boolean;
}

export interface MolecularChain {
  id: number;
  name: string;
  entity_type: string;
}

export interface MolecularResidue {
  id: number;
  chain_id: number;
  name: string;
  author_number: number | null;
  label_number: number | null;
  insertion_code: string | null;
  component_type: "polymer" | "ligand" | "water" | "ion" | "unknown";
  source_entity_id?: string | null;
  source_subchain_id?: string | null;
  source_entity_type?: string | null;
  source_polymer_type?: string | null;
  source_residue_kind?: string | null;
}

export interface MolecularAtom {
  id: number;
  name: string;
  element: string;
  coordinates: [number, number, number];
  residue_id: number | null;
  formal_charge: number | null;
  source_index: number;
  alternate_location: string | null;
  occupancy: number | null;
  b_factor: number | null;
  stereo?: string | null;
  inferred_fields: string[];
}

export interface MolecularBond {
  id: number;
  atom_1_id: number;
  atom_2_id: number;
  order: number | null;
  aromatic: boolean;
  stereo: string | null;
  inferred: boolean;
}

export interface MolecularConformer {
  id: number;
  name: string;
  coordinates: [number, number, number][];
}

export interface NormalizedStructure {
  annotations?: Record<string, unknown>[];
  active_conformer_id?: number;
  metadata?: Record<string, unknown>;
  schema_version: 1;
  title: string;
  structure_type: StructureType;
  chains: MolecularChain[];
  residues: MolecularResidue[];
  atoms: MolecularAtom[];
  bonds: MolecularBond[];
  conformers: MolecularConformer[];
  warnings: MolecularWarning[];
}

export type ComponentCategory =
  | "protein"
  | "dna"
  | "rna"
  | "other_polymer"
  | "ligand"
  | "water"
  | "solvent"
  | "ion"
  | "other_heterogen"
  | "unclassified";

export interface MolecularComponent {
  id: string;
  category: ComponentCategory;
  display_label: string;
  chain_ids: number[];
  residue_ids: number[];
  atom_ids: number[];
  classification_source: "source" | "fallback" | "ambiguous";
  classification_status: "assigned" | "ambiguous";
  warnings: MolecularWarning[];
}

export interface ComponentHierarchy {
  schema_version: 1;
  components: MolecularComponent[];
  warnings: MolecularWarning[];
}

export interface StructureProjection {
  entry_id: string;
  artifact_id: string;
  /** Client-only coordinate continuity seed; full artifact data must still be read. */
  projection_state?: "coordinate-seed";
  structure: NormalizedStructure;
  hierarchy: ComponentHierarchy;
  viewer: {
    format: "pdb" | "mmcif" | "sdf" | "mol";
    data: string;
  };
}

export type Point3D = [number, number, number];
export type RotationMatrix = [Point3D, Point3D, Point3D];

export interface SelectionTransform {
  selection: Selection;
  rotation_matrix: RotationMatrix;
  /** Affine world offset: x' = R x + translation. */
  translation: Point3D;
}

export interface CoordinatePatch {
  entry_id: string;
  artifact_id: string;
  atom_ids: number[];
  coordinates: Point3D[];
}

export interface TopologyPatch {
  entry_id: string;
  artifact_id: string;
}

export type LigandEdit =
  | {
      operation: "atom.add";
      element: string;
      formal_charge: number;
      coordinates: Point3D;
    }
  | { operation: "atom.delete"; atom_ids: number[] }
  | {
      operation: "bond.add";
      atom_1_id: number;
      atom_2_id: number;
      order: number;
    }
  | { operation: "bond.delete"; bond_id: number }
  | { operation: "bond.order"; bond_id: number; order: number }
  | { operation: "atom.element"; atom_id: number; element: string }
  | { operation: "atom.charge"; atom_id: number; formal_charge: number }
  | { operation: "hydrogen.add"; atom_ids: number[] | null }
  | { operation: "hydrogen.remove"; atom_ids: number[] | null }
  | {
      operation: "bond.rotate";
      bond_id: number;
      movable_atom_ids: number[];
      angle_degrees: number;
    }
  | {
      operation: "coordinates.cleanup";
      force_field: "auto" | "mmff" | "uff";
      max_iterations: number;
      atom_ids: number[] | null;
    };

export interface LigandEditResult {
  project: Project;
  warnings: MolecularWarning[];
  report: {
    operation: LigandEdit["operation"];
    created_atom_ids: number[];
    created_bond_ids: number[];
    deleted_atom_ids: number[];
    deleted_bond_ids: number[];
    changed_atom_ids: number[];
    force_field: "MMFF" | "UFF" | null;
    converged: boolean | null;
  };
}

export type StandardAminoAcid =
  | "ALA"
  | "ARG"
  | "ASN"
  | "ASP"
  | "CYS"
  | "GLN"
  | "GLU"
  | "GLY"
  | "HIS"
  | "ILE"
  | "LEU"
  | "LYS"
  | "MET"
  | "PHE"
  | "PRO"
  | "SER"
  | "THR"
  | "TRP"
  | "TYR"
  | "VAL";

export type ProteinEdit =
  | { operation: "protein.atom.delete"; atom_ids: number[] }
  | { operation: "protein.residue.delete"; residue_ids: number[] }
  | { operation: "protein.chain.delete"; chain_ids: number[] }
  | { operation: "protein.water.delete" }
  | { operation: "protein.ion.delete" }
  | { operation: "protein.chain.rename"; chain_id: number; name: string }
  | {
      operation: "protein.residue.renumber";
      chain_id: number;
      start: number;
      step: number;
    }
  | {
      operation: "protein.residue.mutate";
      residue_id: number;
      target_name: StandardAminoAcid;
    }
  | {
      operation: "protein.hydrogen.add";
      residue_ids: number[] | null;
      ph: number;
    }
  | {
      operation: "protein.hydrogen.remove";
      residue_ids: number[] | null;
    };

export interface ProteinEditResult {
  project: Project;
  warnings: MolecularWarning[];
  report: {
    operation: ProteinEdit["operation"];
    created_atom_ids: number[];
    created_bond_ids: number[];
    deleted_atom_ids: number[];
    deleted_bond_ids: number[];
    changed_atom_ids: number[];
    changed_residue_ids: number[];
    deleted_residue_ids: number[];
    changed_chain_ids: number[];
    deleted_chain_ids: number[];
  };
}

export type TransformScope = "structure" | "selection";
export type PivotMode = "selection_centroid" | "structure_centroid" | "custom";

export interface CoordinateTransform {
  entry_id: string;
  scope: TransformScope;
  selection: Selection;
  translation: Point3D;
  rotation_degrees: Point3D;
  pivot_mode: PivotMode;
  pivot: Point3D | null;
}

export interface SuperpositionRequest {
  moving_entry_id: string;
  reference_entry_id: string;
  mode: "selection" | "backbone";
  selection: Selection;
}

export interface SuperpositionResult {
  project: Project;
  report: {
    moving_entry_id: string;
    reference_entry_id: string;
    mode: "selection" | "backbone";
    atom_count: number;
    rmsd: number;
  };
}

export interface ImportResult {
  project: Project;
  imported_entry_ids: string[];
  warnings: MolecularWarning[];
}

export interface Artifact {
  id: string;
  filename: string;
  media_type: string;
  sha256: string;
  size: number;
  download_url: string;
}

export interface ExportResult {
  artifact: Artifact;
  warnings: MolecularWarning[];
}

export type ExportScope = "all" | "selected" | "visible";
export type ExportMode = "separate" | "multi_record";

export interface ExportEntryReport {
  entry_id: string;
  entry_name: string;
  output_filename: string;
  record_index: number | null;
  warnings: MolecularWarning[];
}

export interface BatchExportResult {
  artifact: Artifact;
  scope: ExportScope;
  source_revision: number;
  format: FormatCapability["format"];
  mode: ExportMode;
  reports: ExportEntryReport[];
}

export interface ArchiveExportResult {
  artifact: Artifact;
  manifest_schema_version: 3 | 4 | 5 | 6 | 7 | 8;
  source_revision: number;
}

export interface ArchiveImportResult {
  project: Project;
  source_project_id: string;
  source_revision: number;
}

export interface MinimizationIdentityRecovery {
  original_artifact_id: string;
  original_sha256: string;
  atoms: { atom_id: number; element: string; source_index: number; isotope: number | null; radical_electrons: number | null }[];
}

export interface MinimizationCapture {
  entry_id: string;
  artifact_id: string;
  sha256: string;
  conformer_id: number;
  atom_ids: number[];
  identity_recovery?: MinimizationIdentityRecovery;
}

interface MinimizationRequestBase {
  expected_revision: number;
  selection: Selection;
  max_iterations: number;
  acceptance_policy?: "strict" | "interactive";
}

export type MinimizationRequest = MinimizationRequestBase & (
  { mode: "automatic"; context?: never; conformers?: never } |
  { mode: "isolated" | "environment"; context: { entry_id: string; atom_ids: number[] }[]; conformers: Record<string, number> }
);

export interface MinimizationParameters {
  schema_version: 1 | 2;
  model: "amber-local-v1";
  mode: "isolated" | "environment";
  context_policy?: "manual" | "automatic";
  acceptance_policy?: "strict" | "interactive";
  selection: Selection;
  captured_inputs: MinimizationCapture[];
  max_iterations: number;
}

export interface MinimizationReport {
  schema_version: 1 | 2;
  model: string;
  outcome: "blocked" | "failed" | "non_converged" | "converged" | "unchanged";
  reason: string;
  parameters: MinimizationParameters;
  units: Record<string, string>;
  initial_energy: number | null;
  final_energy: number | null;
  maximum_gradient: number | null;
  gradient_tolerance: number;
  iterations: number;
  evaluations: number;
  maximum_displacement: number;
  rms_displacement: number;
  residual_clashes: number;
  movable_count: number;
  fixed_count: number;
  toolchain: Record<string, unknown>;
  warnings: string[];
  elapsed_seconds: number;
  termination_kind?: "converged" | "iteration_limit" | "abnormal";
  nonconverged_eligible?: boolean;
  new_severe_overlaps?: boolean | null;
}

export interface MinimizationProposal {
  schema_version: 1;
  job_id: string;
  proposal_sha256: string;
  report: MinimizationReport;
  entries: {
    entry_id: string;
    conformer_id: number;
    atom_ids: number[];
    coordinates: [number, number, number][];
  }[];
  applicable: boolean;
  unavailable_reason: string | null;
}

export interface MinimizationLive {
  schema_version: 1;
  job_id: string;
  status: string;
  capture_sha256: string | null;
  selection: Selection | null;
  sources: { entry_id: string; artifact_id: string; conformer_id: number }[];
  frame: { sequence: number; iteration: number; published_at: number; entries: MinimizationProposal["entries"] } | null;
  unavailable_reason: string | null;
}

export interface MinimizationCapabilities {
  model: "amber-local-v1";
  available: boolean;
  unavailable_reason: string | null;
  prerequisites: string[];
  scientific_limits: string[];
  limits: Record<string, number>;
}

export interface QuickMinimizationRequest {
  expected_revision: number;
  selection: Selection;
  mode: "automatic" | "isolated" | "environment";
  context_entry_ids: string[];
  expand_hydrogens: boolean;
  allow_repair: boolean;
  max_iterations: number;
}
export interface QuickMinimizationParameters extends Omit<QuickMinimizationRequest, "expected_revision"> {
  schema_version: 1;
  model: "quick-local-v1";
  requested_selection: Selection;
  captured_inputs: MinimizationCapture[];
}
export interface QuickMinimizationReport extends Omit<MinimizationReport, "model" | "parameters" | "outcome" | "toolchain" | "termination_kind"> {
  model: "quick-local-v1";
  parameters: QuickMinimizationParameters;
  outcome: "blocked" | "failed" | "converged" | "improved" | "unchanged";
  method: "MMFF94" | "UFF" | "geometry_repair" | null;
  coverage: "complete" | "approximate" | "unavailable";
  assumptions: string[];
  helper_count: number;
  cap_count: number;
  modeled_atoms: Record<string, number[]>;
  bonded_geometry_verified: boolean;
  planar_geometry_verified: boolean;
  geometry_violations: string[];
  energy_reference: "model" | "captured_geometry";
  geometry_step_tolerance: number;
  settled_geometry_steps: number;
  timings: Record<string, number>;
  termination_kind: string;
}
export interface QuickMinimizationProposal extends Omit<MinimizationProposal, "report"> { report: QuickMinimizationReport }
export interface QuickMinimizationCapabilities extends Omit<MinimizationCapabilities, "model"> { model: "quick-local-v1" }

export type QuickFieldOmission = "uff_electrostatics" | "unsupported_site_electrostatics"
  | "coordination" | "unsupported_physical_terms" | "fixed_only_native_terms" | "current_connectivity";
export interface QuickEffectiveComponent {
  component_id: string;
  entry_id: string;
  atom_ids: number[];
  method: "MMFF94" | "UFF" | "geometry_repair" | "fixed_geometry";
  coverage: "complete" | "approximate";
  omissions: QuickFieldOmission[];
}
/** Coverage of the disclosed local objective, not physical completeness. */
export interface QuickEffectiveField {
  schema_version: 1;
  model: "quick-local-v1";
  components: QuickEffectiveComponent[];
  omissions: QuickFieldOmission[];
}

export interface ChemistrySite {
  atom_ids: number[];
  bond_id: number | null;
  field: "formal_charge" | "order" | "hydrogen_count" | "boundary";
  value: number | null;
  source: string;
  reason: string;
  label: string;
  overridden: boolean;
  editable: boolean;
}
export interface ChemistryReport {
  entry_id: string;
  artifact_id: string;
  revision: number;
  instance_id: string | null;
  atom_ids: number[];
  sites: ChemistrySite[];
  total: number;
}
