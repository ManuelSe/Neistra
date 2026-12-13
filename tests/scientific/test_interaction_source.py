"""Independent scope and geometry oracles for retained source evidence."""

from __future__ import annotations

from itertools import combinations
from pathlib import Path

import pytest
from neistra_core.adapters.defaults import create_default_registry
from neistra_core.interaction_source import (
    _Component,
    _observed_topology,
    interaction_source_evidence,
)
from neistra_core.interactions import (
    AnalysisInput,
    AnalysisLimits,
    InteractionInputIdentity,
    InteractionLimitError,
    InteractionRecord,
    _local_neighbors,
    _sites,
    analyze_interactions,
)
from neistra_core.ligand_properties.calculate import calculate_properties
from neistra_core.ligands.ccd_instance import CcdInstanceContext
from neistra_core.modeling_metadata import MODELING_METADATA, ModelingMetadata
from neistra_core.molecular import Atom, Bond, Chain, NormalizedStructureV1, Residue, SourceFacts

from tests.unit.adapters.test_pdb_hydrogen_connectivity import parse, pdb, site
from tests.unit.test_interactions import molecule, source

FIXTURES = Path(__file__).parents[1] / "fixtures"
INPUT = InteractionInputIdentity(entry_id="complex", artifact_id="canonical")


def _load(relative: str) -> tuple[bytes, NormalizedStructureV1]:
    fixture = FIXTURES / relative
    original = fixture.read_bytes()
    registry = create_default_registry()
    structure = registry.for_filename(fixture.name).parse(original, fixture.name).structures[0]
    return original, structure


def _source_participants(
    structure: NormalizedStructureV1,
    record: InteractionRecord,
) -> set[frozenset[int]]:
    serials = {atom.id: atom.source_index + 1 for atom in structure.atoms}
    assert all(ref.structure_id == INPUT.entry_id for group in record.participants for ref in group)
    return {frozenset(serials[atom.atom_id] for atom in group) for group in record.participants}


@pytest.mark.parametrize(
    "fixture, serials, distance",
    [
        ("hydrogens/3tda-prepared.pdb", (4253, 7461), 3.41100),
        ("complex/1fjs.cif", (1285, 2262), 3.64597),
    ],
)
def test_original_complex_has_known_same_entry_intermolecular_hydrophobic_contact(
    fixture: str, serials: tuple[int, int], distance: float,
) -> None:
    original, structure = _load(fixture)
    before = structure.to_bytes()
    evidence = interaction_source_evidence(structure, original)
    result = analyze_interactions([AnalysisInput(INPUT, structure, evidence)])
    groups = {frozenset({serial}) for serial in serials}
    record = next(
        row for row in result.records
        if row.kind == "hydrophobic" and _source_participants(structure, row) == groups
    )
    assert record.scope == "inter"
    assert record.geometry["distance"] == pytest.approx(distance, abs=1e-5)
    assert any(warning.code == "source_ligand_topology" for warning in result.warnings)
    assert structure.to_bytes() == before


def test_prepared_3tda_matches_two_observed_hydrogen_bonds() -> None:
    original, structure = _load("hydrogens/3tda-prepared.pdb")
    before = structure.to_bytes()
    evidence = interaction_source_evidence(structure, original)
    model = next(item for item in evidence.reference_models if item.component_code == "PN0")
    residues = {residue.id: residue for residue in structure.residues}
    atoms = {atom.id: atom for atom in structure.atoms}
    ligand = set(model.heavy_atom_ids.values())
    result = analyze_interactions([AnalysisInput(INPUT, structure, evidence)])
    found = {}
    for contact in result.records:
        if contact.kind != "hydrogen_bond" or not any(
            ref.atom_id in ligand for group in contact.participants for ref in group
        ):
            continue
        hydrogen, donor = [atoms[ref.atom_id] for ref in contact.participants[0]]
        acceptor = atoms[contact.participants[1][0].atom_id]
        residue = residues[acceptor.residue_id or 0]
        assert contact.scope == "inter"
        found[(hydrogen.name, donor.name, residue.author_number, acceptor.name)] = contact
    expected = {
        ("HN3", "N3", 304, "OG"): (2.0015, 154.6514),
        ("HO4", "O4", 301, "O"): (2.3734, 147.8360),
    }
    assert found.keys() == expected.keys()
    for key, (distance, angle) in expected.items():
        assert found[key].geometry["distance"] == pytest.approx(distance, abs=0.0002)
        assert found[key].geometry["donor_angle"] == pytest.approx(angle, abs=0.002)
    assert structure.to_bytes() == before


def test_1stp_reference_without_supplied_h_does_not_gain_hydrogen_bonds() -> None:
    original, structure = _load("complex/1stp.pdb")
    evidence = interaction_source_evidence(structure, original)
    model = next(item for item in evidence.reference_models if item.component_code == "BTN")
    assert not model.hydrogen_complete
    ligand = set(model.heavy_atom_ids.values())
    result = analyze_interactions([AnalysisInput(INPUT, structure, evidence)])
    assert not any(record.kind == "hydrogen_bond" and any(
        atom.atom_id in ligand for group in record.participants for atom in group
    ) for record in result.records)


def _biotin_source(*, format_name: str, change: str, include_water: bool = False) -> bytes:
    deposited = (FIXTURES / "complex/1stp.pdb").read_text().splitlines()
    ligand = [line for line in deposited if line.startswith("HETATM") and line[17:20] == "BTN"]
    assert len(ligand) == 16
    carbon = next(row for row in ligand if row[12:16].strip() == "C11")
    x, y, z = (float(coordinate) for coordinate in carbon[30:54].split())
    water_point = x + 2.15, y, z
    if format_name == "pdb":
        pdb_rows = []
        for model in (4, 9):
            pdb_rows.append(f"MODEL     {model:4d}")
            for row in ligand:
                if row[12:16].strip() == "C11":
                    if ((model == 9 and change == "occupancy")
                        or (model == 4 and change == "first_occupancy")):
                        row = row[:54] + "  0.00" + row[60:]
                    elif model == 9 and change == "element":
                        row = row[:76] + " N" + row[78:]
                    elif model == 9 and change == "charge":
                        row = row[:78] + "1+"
                    elif change == "blank_occupancy":
                        row = row[:54] + "      " + row[60:]
                pdb_rows.append(row)
            if include_water:
                coordinates = "".join(f"{value:8.3f}" for value in water_point)
                pdb_rows.append(
                    f"HETATM 9999  O   HOH W   1    {coordinates}  1.00 15.00           O"
                )
            pdb_rows.append("ENDMDL")
        return "\n".join([*pdb_rows, "END", ""]).encode()
    headers = (
        "group_PDB", "id", "type_symbol", "label_atom_id", "label_alt_id", "label_comp_id",
        "label_asym_id", "label_entity_id", "label_seq_id", "Cartn_x", "Cartn_y", "Cartn_z",
        "occupancy", "B_iso_or_equiv", "auth_seq_id", "auth_asym_id", "auth_atom_id",
        "auth_comp_id", "pdbx_PDB_ins_code", "pdbx_PDB_model_num", "pdbx_formal_charge",
    )
    rows = []
    for model in (4, 9):
        for row in ligand:
            name, element = row[12:16].strip(), row[76:78].strip()
            point = " ".join(row[30:54].split())
            target = model == 9 and name == "C11"
            absent = ((target and change == "occupancy")
                      or (model == 4 and name == "C11" and change == "first_occupancy"))
            occupancy = "0.00" if absent else "1.00"
            charge = "1" if target and change == "charge" else "?"
            if target and change == "element":
                element = "N"
            rows.append(f"HETATM {len(rows) + 1} {element} {name} . BTN B 1 . {point} "
                        f"{occupancy} 15.0 300 A {name} BTN ? {model} {charge}")
        if include_water:
            x, y, z = water_point
            rows.append(f"HETATM {len(rows) + 1} O O . HOH W 2 . {x} {y} {z} "
                        f"1.0 15.0 1 W O HOH ? {model} ?")
    return "\n".join([
        "data_biotin", "loop_", "_entity.id", "_entity.type", "1 non-polymer",
        *(["2 water"] if include_water else []),
        "loop_", "_struct_asym.id", "_struct_asym.entity_id", "B 1",
        *(["W 2"] if include_water else []), "loop_",
        *(f"_atom_site.{name}" for name in headers), *rows, "",
    ]).encode()


@pytest.mark.parametrize("format_name", ["pdb", "cif"])
@pytest.mark.parametrize(("change", "reason"), [
    ("none", None),
    ("occupancy", "ccd_alternate_or_partial_site_unresolved"),
    ("element", "ccd_source_model_identity_conflict"),
    ("charge", "ccd_source_model_charge_conflict"),
])
def test_biotin_reference_checks_chemistry_in_every_deposited_model(
    format_name: str, change: str, reason: str | None,
) -> None:
    original = _biotin_source(format_name=format_name, change=change)
    filename = f"biotin.{format_name}"
    registry = create_default_registry()
    structure = registry.for_filename(filename).parse(original, filename).structures[0]
    assert [model.name for model in structure.conformers] == ["Model 4", "Model 9"]
    source = structure.model_copy(update={"active_conformer_id": 2})
    before = source.to_bytes()
    residue = next(residue for residue in source.residues if residue.name == "BTN")
    assert CcdInstanceContext(source, original).codes[residue.id] == "BTN"
    ids = [atom.id for atom in source.atoms if atom.residue_id == residue.id]
    report = calculate_properties(source, ids, original_bytes=original)
    assert report.ccd_reference_reason == reason
    evidence = interaction_source_evidence(source, original)
    if reason is None:
        assert report.ccd_reference is not None and report.ccd_reference.formula == "C10H16N2O3S"
        assert [model.component_code for model in evidence.reference_models] == ["BTN"]
    else:
        assert report.ccd_reference is None and not evidence.reference_models
        assert evidence.reference_limits == ((reason, tuple(ids)),)
    assert source.to_bytes() == before


@pytest.mark.parametrize("order", ["SING", "DOUB"])
def test_biotin_reference_respects_embedded_mmcif_bond_orders(order: str) -> None:
    original = _biotin_source(format_name="cif", change="none") + (
        "loop_\n_chem_comp_bond.comp_id\n_chem_comp_bond.atom_id_1\n"
        "_chem_comp_bond.atom_id_2\n_chem_comp_bond.value_order\n"
        "_chem_comp_bond.pdbx_aromatic_flag\n_chem_comp_bond.pdbx_stereo_config\n"
        f"BTN C10 C11 {order} N N\n"
    ).encode()
    registry = create_default_registry()
    structure = registry.for_filename("biotin.cif").parse(original, "biotin.cif").structures[0]
    report = calculate_properties(structure, [atom.id for atom in structure.atoms],
                                  original_bytes=original)
    evidence = interaction_source_evidence(structure, original)
    if order == "SING":
        assert report.ccd_reference is not None and report.ccd_reference_reason is None
        assert [model.component_code for model in evidence.reference_models] == ["BTN"]
    else:
        assert report.ccd_reference is None
        assert report.ccd_reference_reason == "ccd_embedded_bond_conflict"
        assert not evidence.reference_models
        contacts = analyze_interactions([AnalysisInput(INPUT, structure, evidence)])
        warning = next(
            item for item in contacts.warnings if item.code == "ccd_embedded_bond_conflict"
        )
        assert warning.atom_ids == [atom.id for atom in structure.atoms]


def test_1fap_zero_occupancy_atoms_do_not_contribute_geometric_contacts() -> None:
    original, structure = _load("complex/1fap.cif")
    absent = {atom.id for atom in structure.atoms if atom.occupancy == 0}
    assert absent
    result = analyze_interactions([
        AnalysisInput(INPUT, structure, interaction_source_evidence(structure, original)),
    ])
    assert any(warning.code == "zero_occupancy_sites" and set(warning.atom_ids) == absent
               for warning in result.warnings)
    assert all(ref.atom_id not in absent for row in result.records for group in row.participants
               for ref in group)


@pytest.mark.parametrize("format_name", ["pdb", "cif"])
@pytest.mark.parametrize("zero_model", [1, 2])
def test_biotin_clash_uses_active_model_occupancy(format_name: str, zero_model: int) -> None:
    original = _biotin_source(
        format_name=format_name,
        change="first_occupancy" if zero_model == 1 else "occupancy",
        include_water=True,
    )
    filename = f"biotin.{format_name}"
    registry = create_default_registry()
    structure = registry.for_filename(filename).parse(original, filename).structures[0]
    carbon = next(atom.id for atom in structure.atoms if atom.name == "C11")
    water = next(residue.id for residue in structure.residues if residue.name == "HOH")
    oxygen = next(atom.id for atom in structure.atoms if atom.residue_id == water)
    for active in (1, 2):
        source = structure.model_copy(update={"active_conformer_id": active})
        evidence = interaction_source_evidence(source, original)
        result = analyze_interactions([AnalysisInput(INPUT, source, evidence)])
        clash = next((row for row in result.records if row.kind == "clash"
                      and {ref.atom_id for group in row.participants for ref in group}
                      == {carbon, oxygen}), None)
        if active == zero_model:
            assert clash is None
            assert any(warning.code == "zero_occupancy_sites" and carbon in warning.atom_ids
                       for warning in result.warnings)
        else:
            assert clash is not None
            assert clash.geometry["distance"] == pytest.approx(2.15)


def test_pdb_blank_occupancy_is_not_evidence_of_absence() -> None:
    original = _biotin_source(format_name="pdb", change="blank_occupancy", include_water=True)
    registry = create_default_registry()
    structure = registry.for_filename("biotin.pdb").parse(original, "biotin.pdb").structures[0]
    carbon = next(atom for atom in structure.atoms if atom.name == "C11")
    assert carbon.occupancy == 0  # The parser represents a blank field as zero.
    evidence = interaction_source_evidence(structure, original)
    assert not evidence.active_zero_occupancy
    _, warnings = _sites([AnalysisInput(INPUT, structure, evidence)])
    assert not any(warning.code == "zero_occupancy_sites" for warning in warnings)


@pytest.mark.parametrize("format_variant", ["hybrid36", "unknown_model", "inapplicable_model"])
def test_active_zero_occupancy_accepts_the_importers_pdb_and_cif_identifiers(
    format_variant: str,
) -> None:
    format_name = "pdb" if format_variant == "hybrid36" else "cif"
    data = _biotin_source(format_name=format_name, change="first_occupancy", include_water=True)
    rows = []
    for row in data.decode().splitlines():
        if row.startswith("HETATM") and format_name == "cif":
            tail = row.rsplit(" ", 2)
            if tail[1] == "4":
                model = "?" if format_variant == "unknown_model" else "."
                rows.append(" ".join((tail[0], model, tail[2])))
        else:
            if row.startswith("HETATM") and row[12:16].strip() == "C11":
                row = row[:6] + "A0001" + row[11:]
            rows.append(row)
    original = "\n".join(rows).encode() + b"\n"
    filename = f"biotin.{format_name}"
    registry = create_default_registry()
    structure = registry.for_filename(filename).parse(original, filename).structures[0]
    carbon = next(atom for atom in structure.atoms if atom.name == "C11")
    if format_variant == "hybrid36":
        assert carbon.source_index == 100_000
    else:
        assert [model.name for model in structure.conformers] == ["Model 0"]
    evidence = interaction_source_evidence(structure, original)
    assert evidence.active_zero_occupancy == {carbon.id}
    sites, _ = _sites([AnalysisInput(INPUT, structure, evidence)])
    assert all(site.atom.id != carbon.id for site in sites)


def test_reference_covalent_edges_exclude_close_biotin_pairs_without_authoring_bonds() -> None:
    original = (FIXTURES / "complex/1stp.pdb").read_bytes()
    without_conect = b"\n".join(
        row for row in original.splitlines() if not row.startswith(b"CONECT")
    )
    registry = create_default_registry()
    structure = registry.for_filename("1stp.pdb").parse(without_conect, "1stp.pdb").structures[0]
    before = structure.to_bytes()
    evidence = interaction_source_evidence(structure, without_conect)
    model = next(item for item in evidence.reference_models if item.component_code == "BTN")
    bonded = tuple(sorted((model.heavy_atom_ids["C10"], model.heavy_atom_ids["C9"])))
    assert bonded in model.bonds
    assert all((edge.atom_1_id, edge.atom_2_id) != bonded for edge in structure.bonds)
    source = AnalysisInput(INPUT, structure, evidence)
    sites, _ = _sites([source])
    local = {site.atom.id: index for index, site in enumerate(sites)}
    assert local[bonded[1]] not in sites[local[bonded[0]]].neighbors
    assert local[bonded[1]] in _local_neighbors(sites, local[bonded[0]])
    result = analyze_interactions([source])
    for row in result.records:
        if row.kind == "hydrophobic" and row.scope == "intra":
            pair = tuple(sorted(ref.atom_id for group in row.participants for ref in group))
            assert pair not in model.bonds
    assert structure.to_bytes() == before


@pytest.mark.parametrize(("filename", "code", "reason"), [
    ("3fwa", "REN", "ccd_alternate_or_partial_site_unresolved"),
    ("2inq", "MT1", "ccd_alternate_or_partial_site_unresolved"),
    ("1fap", "RAP", "ccd_alternate_or_partial_site_unresolved"),
    ("6oim", "MOV", "ccd_covalent_or_unresolved_attachment"),
])
def test_deposited_ligand_limits_stay_explicit(filename: str, code: str, reason: str) -> None:
    original, structure = _load(f"complex/{filename}.cif")
    context = CcdInstanceContext(structure, original)
    residues = [residue_id for residue_id, name in context.codes.items() if name == code]
    assert residues
    for residue_id in residues:
        outcome = context.match_residue(residue_id)
        assert outcome.match is None and outcome.reason == reason


def test_1fjs_reports_full_t_shaped_ring_pair_without_using_template_charge() -> None:
    original, structure = _load("complex/1fjs.cif")
    evidence = interaction_source_evidence(structure, original)
    result = analyze_interactions([AnalysisInput(INPUT, structure, evidence)])
    ligand = frozenset(range(2259, 2265))
    phenylalanine = next(residue.id for residue in structure.residues
                         if residue.name == "PHE" and residue.author_number == 174)
    protein = frozenset(
        atom.source_index + 1 for atom in structure.atoms
        if atom.residue_id == phenylalanine
        and atom.name in {"CG", "CD1", "CE1", "CZ", "CE2", "CD2"}
    )
    assert len(protein) == 6
    record = next(
        row for row in result.records
        if row.kind == "pi_pi" and _source_participants(structure, row) == {ligand, protein}
    )
    assert record.scope == "inter"
    assert record.geometry["distance"] == pytest.approx(5.012743, abs=1e-5)
    assert record.geometry["plane_angle"] == pytest.approx(80.40724, abs=1e-4)
    indole = set(range(1613, 1622))
    assert not any(
        ligand in groups and any(group <= indole for group in groups)
        for row in result.records if row.kind == "pi_pi"
        for groups in [_source_participants(structure, row)]
    )
    ligand_serials = set(range(2239, 2277))
    assert not any(
        row.kind in {"hydrogen_bond", "salt_bridge", "cation_pi"}
        and any(group & ligand_serials for group in _source_participants(structure, row))
        for row in result.records
    )


def test_source_ring_geometry_requires_consistent_aromatic_orders() -> None:
    original, _ = _load("complex/1fjs.cif")
    bond_row = b"Z34 C23 C24  doub Y"
    assert original.count(bond_row) == 1
    altered = original.replace(bond_row, b"Z34 C23 C24  sing Y")
    adapter = create_default_registry().for_filename("1fjs.cif")
    structure = adapter.parse(altered, "1fjs.cif").structures[0]
    result = analyze_interactions([AnalysisInput(
        INPUT, structure, interaction_source_evidence(structure, altered),
    )])
    ligand_ring = frozenset(range(2259, 2265))
    assert not any(row.kind == "pi_pi" and ligand_ring in _source_participants(structure, row)
                   for row in result.records)
    assert any(warning.code == "unqualified_source_aromatic_orders" for warning in result.warnings)
    assert any(row.kind == "hydrophobic" for row in result.records)


@pytest.mark.parametrize("hydrogens", [3, 4])
def test_source_carbon_rejects_an_overfilled_observed_neighborhood(hydrogens: int) -> None:
    atoms = {
        f"C{i}": Atom(id=i, name=f"C{i}", element="C", source_index=i - 1, coordinates=(i, 0, 0))
        for i in (1, 2)
    }
    template = _Component({name: ("C", False) for name in atoms}, {("C1", "C2"): (1.0, False)})
    observed = [
        Bond(id=i, atom_1_id=1, atom_2_id=i + 2, order=1) for i in range(1, hydrogens + 1)
    ]
    topology = _observed_topology(atoms, template, observed, "bounded-carbon-control")
    assert topology is not None
    assert topology.hydrophobic == (frozenset({1, 2}) if hydrogens == 3 else frozenset({2}))


@pytest.mark.parametrize("hydrogens", [1, 2])
def test_source_aromatic_ring_obeys_observed_carbon_valence(hydrogens: int) -> None:
    members = {
        f"C{i}": Atom(id=i, name=f"C{i}", element="C", source_index=i - 1, coordinates=(i, 0, 0))
        for i in range(1, 7)
    }
    ring = list(members)
    pairs = ((min(a, b), max(a, b)) for a, b in zip(ring, [*ring[1:], ring[0]], strict=True))
    template = _Component(
        {name: ("C", True) for name in ring},
        {pair: (2.0 if i % 2 == 0 else 1.0, True) for i, pair in enumerate(pairs)},
    )
    observed = [
        Bond(id=i, atom_1_id=1, atom_2_id=i + 6, order=1) for i in range(1, hydrogens + 1)
    ]
    topology = _observed_topology(members, template, observed, "aromatic-carbon-control")
    assert topology is not None
    assert bool(topology.rings) == (hydrogens == 1)
    assert bool(topology.unqualified_aromatic_neighborhood_atoms) == (hydrogens == 2)
    assert (1 in topology.hydrophobic) == (hydrogens == 1)


def test_explicit_current_bond_exclusion_disables_original_component_fallback() -> None:
    original, structure = _load("complex/1fjs.cif")
    pair = tuple(
        sorted(atom.id for atom in structure.atoms if atom.source_index + 1 in {2259, 2260})
    )
    assert len(pair) == 2
    assert any(pair in topology.bonds
               for topology in interaction_source_evidence(structure, original).ligand_topologies)
    changed = structure.model_copy(update={
        "metadata": {
            **structure.metadata,
            MODELING_METADATA: ModelingMetadata(excluded_bonds=[(pair[0], pair[1])]).model_dump(),
        },
    })
    evidence = interaction_source_evidence(changed, original)
    assert all(pair not in topology.bonds for topology in evidence.ligand_topologies)
    assert evidence.warning and "removed current edge" in evidence.warning


def test_missing_current_protein_ring_bond_blocks_template_ring_assignment() -> None:
    original, structure = _load("complex/1fjs.cif")
    phenylalanine = next(residue.id for residue in structure.residues
                        if (residue.name, residue.author_number) == ("PHE", 174))
    phenyl = [atom for atom in structure.atoms if atom.residue_id == phenylalanine
              and atom.name in {"CG", "CD1", "CE1", "CZ", "CE2", "CD2"}]
    ring = frozenset(atom.source_index + 1 for atom in phenyl)
    pair = sorted(atom.id for atom in phenyl if atom.name in {"CD1", "CE1"})
    assert len(pair) == 2
    remaining = [
        edge for edge in structure.bonds if sorted((edge.atom_1_id, edge.atom_2_id)) != pair
    ]
    assert len(remaining) == len(structure.bonds) - 1
    changed = structure.model_copy(update={
        "bonds": remaining,
        "metadata": {
            **structure.metadata,
            MODELING_METADATA: ModelingMetadata(excluded_bonds=[tuple(pair)]).model_dump(),
        },
    })
    result = analyze_interactions([AnalysisInput(
        INPUT, changed, interaction_source_evidence(changed, original),
    )])
    assert not any(row.kind == "pi_pi" and ring in _source_participants(changed, row)
                   for row in result.records)
    assert any(warning.code == "incomplete_template_sites" and set(pair) <= set(warning.atom_ids)
               for warning in result.warnings)


@pytest.mark.parametrize("complete", [False, True])
def test_charged_raw_ligand_requires_complete_observed_molecular_graph(complete: bool) -> None:
    base = molecule([(0, 0, 0), (1.5, 0, 0), (0, 4, 0)], [(1, 2)] if complete else [])
    structure = base.model_copy(update={
        "source": SourceFacts(filename="charged.pdb", format="pdb"),
        "chains": [Chain(id=1, name="A")],
        "residues": [
            Residue(id=1, chain_id=1, name="LIG", author_number=1, component_type="ligand"),
            Residue(id=2, chain_id=1, name="CL", author_number=2, component_type="ion"),
        ],
        "atoms": [
            base.atoms[0].model_copy(update={"element": "N", "formal_charge": 1, "residue_id": 1}),
            base.atoms[1].model_copy(update={"residue_id": 1}),
            base.atoms[2].model_copy(
                update={"element": "Cl", "formal_charge": -1, "residue_id": 2},
            ),
        ],
    })
    result = analyze_interactions([source(structure)])
    bridges = [row for row in result.records if row.kind == "salt_bridge"]
    assert len(bridges) == int(complete)
    assert any(warning.code == "incomplete_ligand_graph" for warning in result.warnings) != complete
    if complete:
        assert bridges[0].geometry["distance"] == pytest.approx(4.0)
        assert bridges[0].scope == "inter"


def test_untyped_crossing_does_not_hide_independent_component_contacts() -> None:
    base = molecule([(0, 0, 0), (0, 1, 0), (2, 0, 0)])
    structure = base.model_copy(update={
        "source": SourceFacts(filename="unknown.pdb", format="pdb"),
        "chains": [Chain(id=1, name="A")],
        "residues": [
            Residue(id=i, chain_id=1, name="LIG", author_number=i, component_type="ligand")
            for i in (1, 2, 3)
        ],
        "atoms": [atom.model_copy(update={"residue_id": atom.id}) for atom in base.atoms],
        "bonds": [Bond(id=1, atom_1_id=1, atom_2_id=2)],
    })
    result = analyze_interactions([source(structure)])
    warning = next(item for item in result.warnings if item.code == "ambiguous_molecular_scope")
    assert warning.atom_ids == [1, 2]
    assert {
        tuple(group[0].atom_id for group in row.participants)
        for row in result.records if row.kind == "clash" and row.scope == "inter"
    } == {(1, 3), (2, 3)}


@pytest.mark.parametrize(("chain", "definite"), [(1, True), (2, False)])
def test_untyped_peptide_candidates_require_source_continuity(chain: int, definite: bool) -> None:
    base = molecule([(0, 0, 0), (1.3, 0, 0)])
    structure = base.model_copy(update={
        "source": SourceFacts(filename="peptide.pdb", format="pdb"),
        "chains": [Chain(id=1, name="A"), Chain(id=2, name="B")],
        "residues": [
            Residue(id=1, chain_id=1, name="ALA", author_number=1, component_type="polymer"),
            Residue(id=2, chain_id=chain, name="ALA", author_number=2, component_type="polymer"),
        ],
        "atoms": [
            base.atoms[0].model_copy(update={"name": "C", "residue_id": 1}),
            base.atoms[1].model_copy(update={"name": "N", "element": "N", "residue_id": 2}),
        ],
        "bonds": [Bond(id=1, atom_1_id=1, atom_2_id=2)],
    })
    (carbon, nitrogen), warnings = _sites([source(structure)])
    assert (carbon.molecule == nitrogen.molecule) == definite
    assert carbon.possible_molecule == nitrogen.possible_molecule
    assert any(warning.code == "ambiguous_molecular_scope" for warning in warnings) != definite


@pytest.mark.parametrize("second_model_ter", [False, True])
def test_analysis_preserves_a_pdb_import_peptide_boundary(second_model_ter: bool) -> None:
    models = []
    for model_number in (1, 2):
        models.extend([
            f"MODEL     {model_number:4d}", site(1, "CA", "C", -1.4), site(2, "C", "C", 0.0),
        ])
        if model_number == 2 and second_model_ter:
            models.append("TER")
        models.extend([
            site(3, "N", "N", 1.34, number=2), site(4, "CA", "C", 2.7, number=2), "ENDMDL",
        ])
    structure = parse(pdb(*models))
    carbon, nitrogen = structure.atoms[1:3]
    imported_link = any(
        {bond.atom_1_id, bond.atom_2_id} == {carbon.id, nitrogen.id} for bond in structure.bonds
    )
    assert imported_link != second_model_ter
    sites, _ = _sites([source(structure)])
    assert (2 in sites[1].neighbors) == imported_link


def test_mmcif_label_gap_wins_over_consecutive_author_numbers() -> None:
    base = molecule([(0, 0, 0), (1.3, 0, 0)])
    structure = base.model_copy(update={
        "source": SourceFacts(filename="gap.cif", format="mmcif"),
        "chains": [Chain(id=1, name="A")],
        "residues": [
            Residue(id=1, chain_id=1, name="ALA", author_number=1, label_number=10,
                    component_type="polymer"),
            Residue(id=2, chain_id=1, name="ALA", author_number=2, label_number=12,
                    component_type="polymer"),
        ],
        "atoms": [
            base.atoms[0].model_copy(update={"name": "C", "residue_id": 1}),
            base.atoms[1].model_copy(update={"name": "N", "element": "N", "residue_id": 2}),
        ],
    })
    sites, _ = _sites([source(structure)])
    assert not sites[0].neighbors and not sites[1].neighbors


def test_omitted_covalent_site_preserves_local_exclusions_and_blocks_ionic_typing() -> None:
    base = molecule([(0, 0, 0), (1, 0, 0), (2, 0, 0)], [(1, 2), (2, 3)])
    structure = base.model_copy(update={
        "source": SourceFacts(filename="alternate.pdb", format="pdb"),
        "chains": [Chain(id=1, name="A")],
        "residues": [Residue(id=i, chain_id=1, name="LIG", component_type="ligand")
                     for i in (1, 2, 3)],
        "atoms": [
            base.atoms[0].model_copy(update={"element": "N", "formal_charge": 1, "residue_id": 1}),
            base.atoms[1].model_copy(update={"alternate_location": "A", "residue_id": 2}),
            base.atoms[2].model_copy(update={"residue_id": 3}),
        ],
    })
    ligand = source(structure, "ligand")
    sites, _ = _sites([ligand])
    assert [item.atom.id for item in sites] == [1, 3]
    assert all(item.omitted_neighbor for item in sites)
    assert sites[0].molecule == sites[1].molecule
    assert _local_neighbors(sites, 0, depth=1) == {0}
    assert _local_neighbors(sites, 0, depth=2) == {0, 1}
    ion = molecule([(0, 4, 0)])
    ion.atoms[0] = ion.atoms[0].model_copy(update={"element": "Cl", "formal_charge": -1})
    result = analyze_interactions([ligand, source(ion, "counterion")])
    assert not any(record.kind == "salt_bridge" for record in result.records)
    assert any(warning.code == "incomplete_ligand_graph" for warning in result.warnings)


def test_sparse_geometry_cannot_hide_unbounded_local_graph_visits() -> None:
    base = molecule([(20.0 * i, 0, 0) for i in range(12)])
    structure = base.model_copy(update={
        "source": SourceFacts(filename="unknown-star.pdb", format="pdb"),
        "chains": [Chain(id=1, name="A")],
        "residues": [
            Residue(id=i, chain_id=1, name="LIG", component_type="ligand")
            for i in range(1, 13)
        ],
        "atoms": [atom.model_copy(update={"residue_id": atom.id}) for atom in base.atoms],
        "bonds": [
            Bond(id=i - 1, atom_1_id=1, atom_2_id=i) for i in range(2, 13)
        ],
    })
    result = analyze_interactions([source(structure)])
    assert not result.records and result.candidate_comparisons <= 12
    with pytest.raises(InteractionLimitError, match="local-connectivity edge-visit limit"):
        analyze_interactions([source(structure)], AnalysisLimits(local_edge_visits=8))


def test_6oim_typed_covalent_and_coordination_edges_have_distinct_scope() -> None:
    original, structure = _load("complex/6oim.cif")
    evidence = interaction_source_evidence(structure, original)
    sites, _ = _sites([AnalysisInput(INPUT, structure, evidence)])
    by_serial = {site.atom.source_index + 1: (index, site) for index, site in enumerate(sites)}
    _, cys_sulfur = by_serial[93]
    ligand_index, ligand_carbon = by_serial[1373]
    _, magnesium = by_serial[1337]
    gdp_index, gdp_oxygen = by_serial[1340]
    assert cys_sulfur.molecule == ligand_carbon.molecule
    assert ligand_index in cys_sulfur.neighbors
    assert magnesium.molecule != gdp_oxygen.molecule
    assert gdp_index not in magnesium.neighbors
    assert magnesium.coordinated and gdp_oxygen.coordinated


def test_dense_graph_is_refused_before_ring_perception(monkeypatch: pytest.MonkeyPatch) -> None:
    from neistra_core import interaction_source as impl

    by_name = {
        f"C{i}": Atom(id=i + 1, name=f"C{i}", source_index=i, element="C", coordinates=(i, 0, 0))
        for i in range(10)
    }
    template = _Component(
        {name: ("C", True) for name in by_name},
        {pair: (1.0, True) for pair in combinations(sorted(by_name), 2)},
    )

    def forbid_ring_perception() -> None:
        raise AssertionError("Dense topology reached ring perception")

    monkeypatch.setattr(impl.Chem, "RWMol", forbid_ring_perception)
    assert _observed_topology(by_name, template, [], "control") is None
