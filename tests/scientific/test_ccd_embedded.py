"""Independent compatibility controls for explicitly deposited component chemistry."""

from pathlib import Path

import gemmi
import pytest
from neistra_core.ligands.ccd_catalog import CcdComponent, load_component
from neistra_core.ligands.ccd_embedded import EmbeddedCcdChemistry

_ATOM_LOOP = """loop_
_chem_comp_atom.comp_id
_chem_comp_atom.atom_id
_chem_comp_atom.type_symbol
_chem_comp_atom.charge
_chem_comp_atom.pdbx_aromatic_flag
_chem_comp_atom.pdbx_stereo_config
"""
_BOND_LOOP = """loop_
_chem_comp_bond.comp_id
_chem_comp_bond.atom_id_1
_chem_comp_bond.atom_id_2
_chem_comp_bond.value_order
_chem_comp_bond.pdbx_aromatic_flag
_chem_comp_bond.pdbx_stereo_config
"""


def _block(rows: str) -> gemmi.cif.Block:
    return gemmi.cif.read_string(f"data_test\n{rows}\n").sole_block()


def _conflict(block: gemmi.cif.Block, component: CcdComponent) -> str | None:
    return EmbeddedCcdChemistry.from_block(block, {component.code}).conflict(component)


def _component(code: str) -> CcdComponent:
    component = load_component(code)
    assert component is not None
    return component


def test_biotin_explicit_bond_order_and_unavailable_fields_are_distinct() -> None:
    component = _component("BTN")
    assert _conflict(_block("_entry.id test"), component) is None
    assert _conflict(_block(_BOND_LOOP + "BTN C11 C10 sing N ."), component) is None
    assert _conflict(_block(_BOND_LOOP + "BTN C10 C11 ? . ?"), component) is None
    assert _conflict(
        _block(_BOND_LOOP + "BTN C10 C11 DOUB N N"), component,
    ) == "ccd_embedded_bond_conflict"


@pytest.mark.parametrize("row", [
    "BTN C2 N 0 N S",  # wrong element
    "BTN C2 C -1 N S",  # wrong charge
    "BTN C2 C 0 Y S",  # wrong aromatic assignment
    "BTN C2 C 0 N R",  # wrong chirality
    "BTN C2 C 0 N N",  # explicitly no chirality at a known stereocenter
    "BTN C2 C 0.0 N S",  # charge must be integer
    "BTN C2 C 4294967296 N S",  # reject overflowing conversion to zero
    "BTN . C 0 N S",  # missing identity on explicit relevant evidence
    "BTN C2 C 0 N S\nBTN C2 C 0 N S",  # nonunique atom identity
])
def test_explicit_atom_conflicts_veto_instead_of_replacing_source(row: str) -> None:
    assert _conflict(
        _block(_ATOM_LOOP + row), _component("BTN"),
    ) == "ccd_embedded_atom_conflict"


def test_explicit_zero_charge_is_evidence_while_unspecified_charge_is_not() -> None:
    component = _component("TMA")
    assert _conflict(_block(_ATOM_LOOP + "TMA N1 N +1 N N"), component) is None
    assert _conflict(_block(_ATOM_LOOP + "TMA N1 . ? . ?"), component) is None
    assert _conflict(
        _block(_ATOM_LOOP + "TMA N1 N 0 N N"), component,
    ) == "ccd_embedded_atom_conflict"


def test_double_bond_configuration_is_compared_without_endpoint_order_dependence() -> None:
    component = _component("BEN")
    assert _conflict(_block(_BOND_LOOP + "BEN N1 C doub N E"), component) is None
    assert _conflict(
        _block(_BOND_LOOP + "BEN N1 C doub N Z"), component,
    ) == "ccd_embedded_bond_conflict"


def test_aromatic_bond_encodings_need_compatible_valence_and_evidence() -> None:
    component = _component("BNZ")
    assert _conflict(_block(_BOND_LOOP + "BNZ C1 C2 AROM ? N"), component) is None
    alternate_kekule = """BNZ C1 C2 SING Y N
BNZ C2 C3 DOUB Y N
BNZ C3 C4 SING Y N
BNZ C4 C5 DOUB Y N
BNZ C5 C6 SING Y N
BNZ C6 C1 DOUB Y N"""
    assert _conflict(_block(_BOND_LOOP + alternate_kekule), component) is None
    for contradiction in (
        alternate_kekule.replace("C1 C2 SING", "C1 C2 DOUB"),
        alternate_kekule.replace("C1 C2 SING Y", "C1 C2 SING ?"),
        "BNZ C1 C2 AROM N N",
        "BNZ C1 C2 TRIP Y N",
    ):
        assert _conflict(
            _block(_BOND_LOOP + contradiction), component,
        ) == "ccd_embedded_bond_conflict"


@pytest.mark.parametrize("rows", [
    "BTN C10 C11 SING N N\nBTN C11 C10 SING N N",  # duplicate unordered identity
    "BTN C10 O3 SING N N",  # additional explicit edge
    "BTN C10 . SING N N",  # missing endpoint
    "BTN C10 C11 DELO N N",  # unsupported order
    "? C10 C11 SING N N",  # unowned explicit source row
])
def test_unprovable_explicit_bond_rows_veto_the_reference(rows: str) -> None:
    assert _conflict(
        _block(_BOND_LOOP + rows), _component("BTN"),
    ) == "ccd_embedded_bond_conflict"


def test_index_is_component_scoped_and_read_only() -> None:
    block = _block(_ATOM_LOOP + "TMA N1 N 0 N N\nBTN C2 C 0 N S")
    original = block.as_string()
    embedded = EmbeddedCcdChemistry.from_block(block, {"TMA", "BTN"})
    assert embedded.conflict(_component("TMA")) == "ccd_embedded_atom_conflict"
    assert embedded.conflict(_component("BTN")) is None
    assert block.as_string() == original
    assert _conflict(
        _block("_chem_comp_atom.atom_id C2\n_chem_comp_atom.charge 0"), _component("BTN"),
    ) == "ccd_embedded_atom_conflict"


@pytest.mark.parametrize(("file", "code"), [("1fjs.cif", "Z34"), ("3hs4.cif", "AZM")])
def test_real_deposited_aromatic_component_rows_are_compatible(file: str, code: str) -> None:
    path = Path(__file__).parents[1] / "fixtures" / "complex" / file
    block = gemmi.cif.read(str(path)).sole_block()
    assert len(block.find_values("_chem_comp_bond.value_order")) > 0
    assert _conflict(block, _component(code)) is None
