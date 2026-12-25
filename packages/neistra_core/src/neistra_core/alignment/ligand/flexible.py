"""Sample active mobile coordinates on disposable, hydrogen-completed copies."""

from collections import Counter
from dataclasses import dataclass
from math import isfinite
from typing import Any

import numpy as np
from rdkit import Chem, rdBase
from rdkit.Chem import AllChem, rdMolDescriptors

from neistra_core.minimization.geometry import geometry_stereo
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.transforms import Point3D

from .graph import active_molecule, heavy
from .mapping import Mappings
from .model import Graph, LigandReport, Pose, Progress, Sampling
from .shape import Overlap

SEED = 269
MAX_ENERGY_DELTA = 10.0
TOOLS: Any = AllChem


@dataclass(frozen=True)
class Candidate:
    pose: Pose
    points: list[Point3D]
    energy: float
    change: float

    def rank(self) -> tuple[float, float]:
        # Method is fixed for the entire mobile. Lower rank wins.
        report = self.pose.report
        if report.rmsd is not None:
            return report.rmsd, self.energy
        return -(
            sum(x for x in (report.shape_score, report.feature_score) if x is not None)
        ), self.energy


def _internal_change(ref: Graph, proposal: Graph) -> float:
    """Least heavy-atom displacement after eliminating a proper rigid transform."""
    left, right = np.asarray(ref.points), np.asarray(proposal.points)
    left, right = left - left.mean(axis=0), right - right.mean(axis=0)
    u, _, vt = np.linalg.svd(left.T @ right)
    if np.linalg.det(u @ vt) < 0:
        u[:, -1] *= -1
    diff = left @ u @ vt - right
    return float(np.sqrt(np.mean(np.sum(diff**2, axis=1))))


def _sampling_input(model: NormalizedStructureV1, mol: Any, mob: Graph) -> Any:
    if len(mob.ids) > 64 or any(len(r) >= 9 for r in mol.GetRingInfo().AtomRings()):
        raise ValueError("Flexible supports at most 64 heavy atoms and no macrocycles.")
    if any(b.stereo == "ANY" for b in model.bonds) or any(
        site.specified != Chem.StereoSpecified.Specified for site in Chem.FindPotentialStereo(mol)
    ):
        raise ValueError("Resolve ambiguous stereochemistry before flexible sampling.")
    rotors = rdMolDescriptors.CalcNumRotatableBonds(mob.mol, strict=True)
    if not 1 <= rotors <= 12:
        raise ValueError("Flexible requires 1 to 12 rotatable bonds. Choose Rigid instead.")
    sampled = Chem.AddHs(mol)
    if not TOOLS.MMFFHasAllMoleculeParams(sampled):
        raise ValueError("No complete MMFF94 parameters for this ligand.")
    return sampled


def _advance(original: NormalizedStructureV1, points: list[Point3D]) -> NormalizedStructureV1:
    return original.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"coordinates": p})
                for a, p in zip(original.atoms, points, strict=True)
            ],
            "conformers": [
                frame.model_copy(update={"coordinates": points})
                if frame.id == original.active_conformer_id
                else frame
                for frame in original.conformers
            ],
        }
    )


def _candidate(
    ref: Graph,
    mob: Graph,
    mol: Any,
    positions: Any,
    energy: float,
    expected_stereo: tuple[str, ...],
    strategy: Mappings | Overlap,
) -> Candidate:
    if not np.isfinite(positions).all() or not isfinite(energy):
        raise ValueError("Nonfinite conformation.")
    if geometry_stereo(mol, positions) != expected_stereo:
        raise ValueError("Changed stereochemistry.")
    proposal = heavy(active_molecule(mol, positions.tolist()))
    if proposal.ids != mob.ids or Chem.MolToSmiles(proposal.mol) != Chem.MolToSmiles(mob.mol):
        raise ValueError("Chemical identity changed.")
    change = _internal_change(mob, proposal)
    if change < 1e-4:
        raise ValueError("No internal change.")
    pose = strategy.fit(ref, proposal)
    shifted = positions @ np.asarray(pose.fit.rotation).T + pose.fit.translation
    if geometry_stereo(mol, shifted) != expected_stereo:
        raise ValueError("Final pose changed stereochemistry.")
    return Candidate(pose, [tuple(point) for point in shifted.tolist()], energy, change)


def sample(
    ref: Graph,
    mob: Graph,
    model: NormalizedStructureV1,
    mol: Any,
    strategy: Mappings | Overlap,
    samples: int,
    progress: Progress | None,
) -> tuple[LigandReport, NormalizedStructureV1]:
    sampled = _sampling_input(model, mol, mob)
    stereo = geometry_stereo(mol, np.asarray(model.active_coordinates))
    rejected: Counter[str] = Counter()
    candidates = []
    minimum_energy = float("inf")
    generated = 0
    for index in range(samples):
        params = TOOLS.ETKDGv3()
        params.randomSeed = SEED + index
        params.numThreads = 1
        params.enforceChirality = True
        params.maxIterations = 100
        try:
            if TOOLS.EmbedMolecule(sampled, params) < 0:
                rejected["embedding failed"] += 1
                continue
            generated += 1
            properties = TOOLS.MMFFGetMoleculeProperties(sampled, mmffVariant="MMFF94")
            force = TOOLS.MMFFGetMoleculeForceField(sampled, properties)
            if force is None or force.Minimize(maxIts=300) != 0:
                rejected["optimization did not converge"] += 1
                continue
            energy = float(force.CalcEnergy())
            if isfinite(energy):
                minimum_energy = min(minimum_energy, energy)
            coordinates = sampled.GetConformer().GetPositions()[: len(model.atoms)]
            candidate = _candidate(ref, mob, mol, coordinates, energy, stereo, strategy)
            candidates.append(candidate)
        except ValueError as error:
            rejected[str(error)] += 1
        except RuntimeError:
            rejected["sampling unsupported"] += 1
        finally:
            if progress:
                progress(index + 1, samples)
    if not candidates:
        reason = rejected.most_common(1)[0][0]
        raise ValueError(f"No usable flexible conformation. {reason}")
    cutoff = minimum_energy + MAX_ENERGY_DELTA
    accepted = [c for c in candidates if c.energy <= cutoff]
    if not accepted:
        raise ValueError("No usable conformation within the sampled energy window.")
    if len(accepted) < len(candidates):
        rejected["high relative energy"] += len(candidates) - len(accepted)
    best = min(accepted, key=Candidate.rank)
    report = best.pose.report
    report.sampling = Sampling(
        seed=SEED,
        requested=samples,
        generated=generated,
        accepted=len(accepted),
        change_rmsd=best.change,
        active_conformer_id=model.active_conformer_id,
        version=f"RDKit {rdBase.rdkitVersion} · ETKDGv3 + MMFF94",
    )
    if rejected:
        report.warnings.append(
            "Discarded samples — "
            + ", ".join(f"{count} {reason}" for reason, count in rejected.items())
        )
    return report, _advance(model, best.points)
