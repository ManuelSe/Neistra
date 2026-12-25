"""Read chemical identity and coordinates separately. Never publish a toolkit roundtrip."""

from typing import Any

import numpy as np
from rdkit import Chem

from neistra_core.editing.ligand import RdkitLigandEditor, has_observed_coordinates
from neistra_core.ligands.ccd_instance import CcdInstanceContext
from neistra_core.ligands.chemistry import has_local_choice
from neistra_core.minimization.geometry import geometry_stereo, stereo_intent_issue
from neistra_core.modeling_metadata import modeling_metadata, project_modeling_metadata
from neistra_core.molecular import NormalizedStructureV1

from .model import Graph


def check_coordinates(model: NormalizedStructureV1, ids: set[int]) -> None:
    if not has_observed_coordinates(model):
        raise ValueError("Missing spatial coordinates. Supply a 3D conformation.")
    if not 3 <= len(ids) <= 384:
        raise ValueError("Choose one ligand with 3 to 384 atoms.")
    if len({c.id for c in model.conformers}) != len(model.conformers):
        raise ValueError("Ambiguous conformer identities.")
    for atom, point in zip(model.atoms, model.active_coordinates, strict=True):
        if atom.id not in ids:
            continue
        if atom.coordinates != point or not np.isfinite(point).all():
            raise ValueError("Inconsistent or nonfinite active coordinates.")
        if atom.alternate_location or (atom.occupancy is not None and atom.occupancy <= 0):
            raise ValueError("Resolve alternate or unoccupied sites before alignment.")


def stereo_frames(model: NormalizedStructureV1, mol: Any) -> list[tuple[str, ...]]:
    frames = []
    for frame in model.conformers:
        signature = geometry_stereo(mol, np.asarray(frame.coordinates, dtype=np.float64))
        if issue := stereo_intent_issue(model, signature):
            raise ValueError(f"Conformer {frame.id}: {issue[1]}.")
        frames.append(signature)
    return frames


def _suppressed(model: NormalizedStructureV1) -> set[int]:
    removed = {
        k for row in model.inferences if row.code == "model_hydrogen_deleted" for k in row.atom_ids
    }
    return removed | {k for pair in modeling_metadata(model).excluded_bonds for k in pair}


def standalone(model: NormalizedStructureV1) -> Any:
    if model.structure_type != "ligand" or any(
        r.component_type == "polymer" for r in model.residues
    ):
        raise ValueError("Choose a standalone small molecule.")
    check_coordinates(model, {a.id for a in model.atoms})
    mol = RdkitLigandEditor.qualified_chemistry_mol(model, "Ligand alignment")
    blocked = _suppressed(model)
    if any(
        a.GetIntProp("_NeistraAtomId") in blocked and a.GetNumImplicitHs() for a in mol.GetAtoms()
    ):
        raise ValueError("An implicit hydrogen would override an explicit removal.")
    if len(Chem.GetMolFrags(mol)) != 1:
        raise ValueError("Choose one connected small molecule without separate fragments.")
    if any(
        a.GetAtomicNum() == 1 and (a.GetIsotope() or a.GetDegree() != 1 or a.GetFormalCharge())
        for a in mol.GetAtoms()
    ):
        raise ValueError("Only ordinary terminal hydrogen atoms are supported.")
    if any(a.GetAtomicNum() == 0 for a in mol.GetAtoms()):
        raise ValueError("Resolve unknown elements before alignment.")
    stereo_frames(model, mol)
    # RDKit renumbers conformers and the normalized bond projection omits E/Z.
    # Rebuild only the active disposable conformer and verify intent before perception.
    return active_molecule(mol, model.active_coordinates)


def active_molecule(mol: Any, coordinates: list[tuple[float, float, float]]) -> Any:
    copy = Chem.Mol(mol)
    # Neither imported feature fields nor stale molecular properties may supply sites.
    for key in copy.GetPropNames(includePrivate=True, includeComputed=False):
        copy.ClearProp(key)
    copy.RemoveAllConformers()
    frame = Chem.Conformer(len(coordinates))
    frame.Set3D(True)
    for index, xyz in enumerate(coordinates):
        frame.SetAtomPosition(index, xyz)
    copy.AddConformer(frame)
    Chem.RemoveStereochemistry(copy)
    Chem.AssignStereochemistryFrom3D(copy, replaceExistingTags=True)
    return copy


def heavy(mol: Any, warnings: tuple[str, ...] = ()) -> Graph:
    projection = Chem.RemoveHs(mol)
    atoms = list(projection.GetAtoms())
    if any(a.GetAtomicNum() <= 1 for a in atoms):
        raise ValueError("Could not resolve the heavy-atom graph.")
    if not 3 <= len(atoms) <= 128:
        raise ValueError("Alignment requires 3 to 128 heavy atoms.")
    ids = tuple(a.GetIntProp("_NeistraAtomId") for a in atoms)
    points = tuple(tuple(xyz) for xyz in projection.GetConformer().GetPositions().tolist())
    for source, atom in zip(
        (a for a in mol.GetAtoms() if a.GetAtomicNum() != 1), atoms, strict=True
    ):
        if source.GetTotalNumHs(includeNeighbors=True) != atom.GetTotalNumHs():
            raise ValueError("Hydrogen inventory changed when resolving the heavy atoms.")
    if any(
        s.specified != Chem.StereoSpecified.Specified for s in Chem.FindPotentialStereo(projection)
    ):
        warnings += ("Some stereo sites are unresolved. Check this orientation.",)
    return Graph(projection, ids, points, warnings)


def reference_graph(
    model: NormalizedStructureV1,
    ids: list[int] | None,
    original: bytes | None,
    manual: bool = False,
) -> Graph:
    if ids is None:
        return heavy(standalone(model))
    members = set(ids)
    check_coordinates(model, members)
    positions = {a.id: i for i, a in enumerate(model.atoms) if a.id in members}
    if len(positions) != len(ids):
        raise ValueError("The embedded reference is missing or ambiguous.")
    active = model.active_coordinates
    if manual:
        heavy_ids = tuple(
            k
            for k, i in positions.items()
            if model.atoms[i].element not in {"H", "D", "T", "", "X"}
        )
        return Graph(
            None,
            heavy_ids,
            tuple(active[positions[k]] for k in heavy_ids),
            ("Manual reference uses observed positions only. Chemistry was not interpreted.",),
        )
    if any((b.atom_1_id in members) != (b.atom_2_id in members) for b in model.bonds):
        raise ValueError("This ligand has an external bond. Choose an unattached reference.")
    incomplete = (
        any(model.atoms[i].formal_charge is None for i in positions.values())
        or any(b.order is None for b in model.bonds if b.atom_1_id in members)
        or sum(b.atom_1_id in members for b in model.bonds) < len(ids) - 1
    )
    if (
        incomplete
        and not has_local_choice(model, ids)
        and members.isdisjoint(_suppressed(model))
        and original is not None
        and model.source.format.lower() in {"pdb", "mmcif", "cif"}
    ):
        result = CcdInstanceContext(model, original).match_members(ids)
        if match := result.match:
            mol = Chem.Mol(match.reference_molecule)
            points = []
            for atom in mol.GetAtoms():
                atom_id = match.heavy_atom_ids[atom.GetProp("ccd_atom_id")]
                atom.SetIntProp("_NeistraAtomId", atom_id)
                points.append(active[positions[atom_id]])
            return heavy(
                active_molecule(mol, points),
                (
                    "Reference uses observed sites with dictionary chemistry. Bound charge "
                    "and hydrogen state may differ.",
                ),
            )
    # An explicit, independent component can also have a complete current graph.
    residues = {model.atoms[i].residue_id for i in positions.values()}
    fragment = model.model_copy(
        update={
            "structure_type": "ligand",
            "metadata": project_modeling_metadata(model, members),
            "atoms": [model.atoms[i] for i in positions.values()],
            "bonds": [b for b in model.bonds if b.atom_1_id in members],
            "residues": [r for r in model.residues if r.id in residues],
            "conformers": [
                c.model_copy(update={"coordinates": [c.coordinates[i] for i in positions.values()]})
                for c in model.conformers
            ],
        }
    )
    return heavy(standalone(fragment))
