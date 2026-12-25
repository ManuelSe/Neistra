"""Fit a mobile small molecule to a fixed independent reference."""

from neistra_core.molecular import NormalizedStructureV1
from neistra_core.transforms import apply_rigid_transform

from .automatic import automatic
from .flexible import sample
from .graph import heavy, reference_graph, standalone, stereo_frames
from .mapping import Mappings, identical, manual, scaffold
from .model import Graph, LigandOptions, LigandReport, Progress
from .shape import Overlap

__all__ = ["LigandOptions", "LigandReport", "align_ligand", "prepare_reference"]


def _strategy(ref: Graph, mob: Graph, key: str, options: LigandOptions) -> Mappings | Overlap:
    if options.method == "manual":
        return manual(ref, mob, options.pairs.get(key, []))
    if options.method == "identical":
        if match := identical(ref, mob):
            return match
        raise ValueError("Molecules differ in graph, hydrogen state, isotope or stereo.")
    if options.method == "scaffold":
        return scaffold(ref, mob)
    if options.method == "automatic":
        return automatic(ref, mob)
    return Overlap(options.method)


def prepare_reference(
    reference: NormalizedStructureV1,
    options: LigandOptions,
    reference_atom_ids: list[int] | None = None,
    reference_original: bytes | None = None,
) -> Graph:
    """Prepare once per immutable batch. Never retain across changes to inputs or options."""
    try:
        return reference_graph(
            reference, reference_atom_ids, reference_original, options.method == "manual"
        )
    except (RuntimeError, OverflowError) as error:
        raise ValueError("Reference graph or coordinates are unsupported.") from error


def align_ligand(
    reference: NormalizedStructureV1,
    mobile: NormalizedStructureV1,
    mobile_id: str,
    options: LigandOptions,
    reference_atom_ids: list[int] | None = None,
    progress: Progress | None = None,
    reference_original: bytes | None = None,
    *,
    prepared_reference: Graph | None = None,
) -> tuple[LigandReport, NormalizedStructureV1]:
    try:
        ref = prepared_reference or prepare_reference(
            reference, options, reference_atom_ids, reference_original
        )
        mol = standalone(mobile)
        mob = heavy(mol)
        strategy = _strategy(ref, mob, mobile_id, options)
        if options.flexible:
            report, result = sample(ref, mob, mobile, mol, strategy, options.samples, progress)
        else:
            pose = strategy.fit(ref, mob)
            report = pose.report
            result = apply_rigid_transform(
                mobile, [a.id for a in mobile.atoms], pose.fit.rotation, pose.fit.translation
            )
        if stereo_frames(result, mol) != stereo_frames(mobile, mol):
            raise ValueError("This pose changed stereochemistry.")
        report.warnings.extend(dict.fromkeys((*ref.warnings, *mob.warnings)))
        return report, result
    except (RuntimeError, OverflowError) as error:
        raise ValueError("The molecular graph or geometry is unsupported.") from error
