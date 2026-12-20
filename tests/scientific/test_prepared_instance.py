"""Analytic phenyl phosphate controls, independent of supplied structures."""

from __future__ import annotations

from collections import defaultdict
from math import cos, pi, sin

import pytest
from neistra_core.adapters.defaults import create_default_registry
from neistra_core.ligands import prepared_instance
from neistra_core.ligands.ccd_catalog import CcdAtom, CcdBond, CcdCatalogError, CcdComponent
from neistra_core.ligands.ccd_instance import CcdInstanceContext
from rdkit import Chem
from rdkit.Chem import rdMolDescriptors

# Ring in the xy plane, with the ester oxygen on the positive x axis.
_POINTS = {
    **{f"C{i}": (1.4 * cos(i * pi / 3), 1.4 * sin(i * pi / 3), 0.0) for i in range(6)},
    **{f"H{i}": (2.48 * cos(i * pi / 3), 2.48 * sin(i * pi / 3), 0.0) for i in range(1, 6)},
    "O1": (2.8, 0.0, 0.0),
    "P": (3.6, 1.38, 0.0),
    "O2": (5.08, 1.38, 0.0),
    "O3": (3.0, 2.04, 1.24),
    "O4": (3.0, 2.04, -1.24),
}
_EDGES = [
    *((f"C{i}", f"C{(i + 1) % 6}", 1 + i % 2) for i in range(6)),
    *((f"C{i}", f"H{i}", 1) for i in range(1, 6)),
    ("C0", "O1", 1),
    ("O1", "P", 1),
    ("P", "O2", 2),
    ("P", "O3", 1),
    ("P", "O4", 1),
]


def _reference(fragment: bool) -> CcdComponent:
    # Acid or mixed diester, opposite Kekulé assignment on the ring.
    names = [*_POINTS, "HA", "HB"]
    edges = [*_EDGES, ("O3", "HA", 1), ("O4", "HB", 1)]
    if fragment:
        names.extend(("CM", "HC", "HD"))
        edges[-1:] = [("O4", "CM", 1), ("CM", "HB", 1), ("CM", "HC", 1), ("CM", "HD", 1)]
    return CcdComponent(
        "ZZ1",
        "analytic",
        tuple(
            CcdAtom(
                n,
                n[0],
                0,
                n.startswith("C") and n != "CM",
                "R" if n == "P" and fragment else "N",
                None,
            )
            for n in names
        ),
        tuple(
            CcdBond(a, b, 3 - order if i < 6 else order, i < 6, "N")
            for i, (a, b, order) in enumerate(edges)
        ),
    )


def _source(fault: str = "") -> bytes:
    rows = []
    for i, (name, (x, y, z)) in enumerate(_POINTS.items(), 1):
        charge = "1-" if name in {"O3", "O4"} else ""
        occupancy = 1.0
        if name == "O4":
            if fault == "cut":
                charge = ""
            if fault == "label":
                name = "OX"
            if fault == "partial":
                occupancy = 0.5
            if fault == "distance":
                z = -6.0
        rows.append(
            f"HETATM{i:5d} {name:>4} ZZ1 A   1    {x:8.3f}{y:8.3f}{z:8.3f}"
            f"{occupancy:6.2f}{0.0:6.2f}          {name[0]:>2}{charge:>2}"
        )
    adjacency: dict[int, list[int]] = defaultdict(list)
    for left, right, count in _EDGES:
        if fault == "order" and right == "O2":
            count = 1
        if fault == "ring" and right == "C1":
            count = 2
        if fault == "parent" and right == "H1":
            left = "C2"
        a, b = [list(_POINTS).index(n) + 1 for n in (left, right)]
        adjacency[a].extend([b] * count)
        if fault != "asymmetric" or right != "H1":
            adjacency[b].extend([a] * count)
    if fault == "crossing":
        adjacency[100].append(1)
    for a, targets in adjacency.items():
        for i in range(0, len(targets), 4):
            rows.append(f"CONECT{a:5d}" + "".join(f"{b:5d}" for b in targets[i : i + 4]))
    return ("\n".join(rows) + "\nEND\n").encode()


def _context(
    monkeypatch: pytest.MonkeyPatch, fragment: bool, fault: str = ""
) -> CcdInstanceContext:
    raw = _source(fault)
    structure = (
        create_default_registry().for_filename("probe.pdb").parse(raw, "probe.pdb").structures[0]
    )

    def component(code: str) -> CcdComponent:
        assert code == "ZZ1"
        return _reference(fragment)

    monkeypatch.setattr(prepared_instance, "load_component", component)
    return CcdInstanceContext(structure, raw)


@pytest.mark.parametrize("fragment", [False, True])
def test_phenyl_phosphate(monkeypatch: pytest.MonkeyPatch, fragment: bool) -> None:
    ctx = _context(monkeypatch, fragment)
    original = ctx.structure.to_bytes()
    ids = tuple(ctx.atoms)
    result = ctx.interpret_members(ids[::-1])
    match = result.match
    assert match is not None, result.reason
    assert match.fragment == fragment and match.missing_heavy_count == int(fragment)
    assert match.atom_ids == ids
    assert match.phosphate_terminals == {14, 15, 16}
    assert match.observed_hydrogens == {i: (i + 5,) for i in range(2, 7)}
    assert {i: q for i, q in match.charges.items() if q} == {15: -1, 16: -1}
    assert not match.uncertain_atom_ids
    model = match.molecule
    assert rdMolDescriptors.CalcMolFormula(model) == "C6H5O4P-2"
    assert rdMolDescriptors.CalcNumAromaticRings(model) == 1
    assert model.GetAtomWithIdx(12).GetChiralTag() == Chem.ChiralType.CHI_UNSPECIFIED
    assert model.GetBondBetweenAtoms(12, 13).GetBondType() == Chem.BondType.DOUBLE
    for i, a in enumerate(ctx.structure.atoms):
        assert model.GetAtomWithIdx(i).GetSymbol() == a.element
        assert tuple(model.GetConformer().GetAtomPosition(i)) == a.coordinates
    assert ctx.structure.to_bytes() == original
    assert ctx.interpret_members(ids[:-1]).match is None
    again = ctx.interpret_residue(1).match
    assert again and again.evidence_digest == match.evidence_digest and again.molecule is not model


@pytest.mark.parametrize(
    "fault",
    ["order", "ring", "parent", "asymmetric", "cut", "label", "partial", "distance", "crossing"],
)
def test_independent_conflicts(monkeypatch: pytest.MonkeyPatch, fault: str) -> None:
    result = _context(monkeypatch, True, fault).interpret_residue(1)
    assert result.match is None and result.reason


@pytest.mark.parametrize("fault", ["charge", "inferred", "missing", "stereo", "renamed"])
def test_changed_current_graph(monkeypatch: pytest.MonkeyPatch, fault: str) -> None:
    ctx = _context(monkeypatch, False)
    atoms = list(ctx.structure.atoms)
    edges = list(ctx.structure.bonds)
    if fault == "charge":
        atoms[-1] = atoms[-1].model_copy(update={"formal_charge": None})
    if fault == "inferred":
        edges[-1] = edges[-1].model_copy(update={"inferred": True})
    if fault == "missing":
        edges.pop()
    if fault == "stereo":
        atoms[12] = atoms[12].model_copy(update={"stereo": "R"})
    if fault == "renamed":
        atoms[0] = atoms[0].model_copy(update={"name": "CX"})
    changed = ctx.structure.model_copy(update={"atoms": atoms, "bonds": edges})
    assert CcdInstanceContext(changed, _source()).interpret_residue(1).match is None


def test_source_only_conflicts_and_digest(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = _context(monkeypatch, False)
    first = ctx.interpret_residue(1).match
    assert first
    raw = _source()
    for changed in (
        raw.replace(b" O4 ", b" O3 "),
        raw.replace(b"1-", b"  ", 1),
        raw.replace(b"  1.00", b"      ", 1),
        raw.replace(b"  1.00", b"  0.00", 1),
        raw.replace(b"END", b"LINK             ZZ1 A   1 "),
        raw.replace(b"END", raw.splitlines()[0]),
    ):
        assert changed != raw
        assert CcdInstanceContext(ctx.structure, changed).interpret_residue(1).match is None
    other = CcdInstanceContext(ctx.structure, b"REMARK    independent source\n" + raw)
    second = other.interpret_residue(1).match
    assert second and first.evidence_digest != second.evidence_digest


def test_installation_failure_is_distinct(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = _context(monkeypatch, False)

    def unavailable(code: str) -> CcdComponent:
        raise CcdCatalogError(code)

    monkeypatch.setattr(prepared_instance, "load_component", unavailable)
    assert ctx.interpret_residue(1).reason == "ccd_catalog_unavailable"


@pytest.mark.parametrize("occupancy", [b"  1.00", b"      "])
def test_unrelated_site_does_not_block_charge_evidence(
    monkeypatch: pytest.MonkeyPatch,
    occupancy: bytes,
) -> None:
    _context(monkeypatch, False)
    raw = _source()
    first = raw.splitlines()[0]
    other = (
        first[:6] + b"  500" + first[11:17] + b"ZZ2 A   2 " + first[27:54] + occupancy + first[60:]
    )
    data = raw.replace(b"CONECT", other + b"\nCONECT", 1)
    structure = (
        create_default_registry().for_filename("two.pdb").parse(data, "two.pdb").structures[0]
    )
    ctx = CcdInstanceContext(structure, data)
    assert len(structure.residues) == 2
    assert ctx.interpret_residue(1).match is not None


@pytest.mark.parametrize("bond", [False, True])
def test_prepared_model_respects_explicit_unknown_and_reset(
    monkeypatch: pytest.MonkeyPatch, bond: bool,
) -> None:
    from neistra_core.editing.model import DirectMolecularEditor, ModelBondSet, ModelCharge
    from neistra_core.ligand_properties.calculate import calculate_properties
    from neistra_core.ligands.chemistry import prepare_chemistry

    ctx = _context(monkeypatch, False)
    members = list(ctx.atoms)
    current = ctx.structure
    for reset in (False, True):
        action = (
            ModelBondSet(operation="bond.set", order=None, automatic=reset)
            if bond else ModelCharge(operation="atom.charge.set", charge=None, automatic=reset)
        )
        current = DirectMolecularEditor().edit(
            current, [1, 2] if bond else [1], action, next_atom_id=100, next_bond_id=100,
            hydrogen_policy="automatic",
        ).edit.structure
        model = prepare_chemistry(current, original_bytes=_source()).qualify_current(members)
        report = calculate_properties(current, members, original_bytes=_source())
        assert report.get_value("heavy_atom_count").value == 11
        if reset:
            assert model.provenance == "prepared_current:ZZ1"
            assert report.get_value("formal_charge").value == -2
        else:
            assert model.status == "unavailable"
            assert report.get_value("molecular_weight").value is None
            if not bond:
                assert report.get_value("formal_charge").value is None



@pytest.mark.parametrize("fault", ["parent", "distance", "added", "heavy"])
def test_reoriented_hydrogen_still_requires_complete_source_proof(
    monkeypatch: pytest.MonkeyPatch, fault: str,
) -> None:
    raw_fault = fault if fault in {"parent", "distance"} else ""
    ctx = _context(monkeypatch, False, raw_fault)
    atoms = list(ctx.structure.atoms)
    index = 0 if fault == "heavy" else 6
    fields = ["coordinates", "chemistry"] if fault == "added" else ["coordinates"]
    atoms[index] = atoms[index].model_copy(update={"inferred_fields": fields})
    updated = ctx.structure.model_copy(update={"atoms": atoms})
    assert CcdInstanceContext(updated, _source(raw_fault)).interpret_residue(1).match is None
