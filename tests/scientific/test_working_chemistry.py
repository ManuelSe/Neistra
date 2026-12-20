"""Independent local controls for disposable chemistry inference."""

from __future__ import annotations

import math

import gemmi
import pytest
from neistra_core import working_chemistry
from neistra_core.adapters.macromolecular import MmcifAdapter, PdbAdapter
from neistra_core.chemistry_intent import choose_charge, choose_order, read_intent, store_intent
from neistra_core.molecular import Atom, Bond, Conformer, NormalizedStructureV1, SourceFacts
from neistra_core.working_chemistry import interpret


def _model(
    elements: list[str],
    pairs: list[tuple[int, int]],
    xyz: list[tuple[float, float, float]] | None = None,
) -> NormalizedStructureV1:
    coords = xyz or [(1.54 * i, 0.0, 0.0) for i in range(len(elements))]
    return NormalizedStructureV1(
        title="control",
        structure_type="ligand",
        source=SourceFacts(filename="", format="generated"),
        atoms=[
            Atom(id=i, element=e, name=f"{e}{i}", source_index=i - 1, coordinates=coords[i - 1])
            for i, e in enumerate(elements, 1)
        ],
        bonds=[Bond(id=n, atom_1_id=i, atom_2_id=j) for n, (i, j) in enumerate(pairs, 1)],
        conformers=[Conformer(id=1, name="first", coordinates=coords)],
    )


@pytest.mark.parametrize("mmcif", [True, False])
def test_unknowns_and_reopened_formaldehyde(mmcif: bool) -> None:
    data = b"""HETATM    1  C1  LIG A   1       0.000   0.000   0.000  1.00 10.00           C
HETATM    2  O1  LIG A   1       1.210   0.000   0.000  1.00 10.00           O
LINK         C1  LIG A   1                 O1  LIG A   1     1555   1555  1.21
CONECT    1    2
CONECT    2    1
END
"""
    if mmcif:
        native = gemmi.read_pdb_string(data.decode())
        native.setup_entities()
        cif = native.make_mmcif_document().as_string().encode()
        model = MmcifAdapter().parse(cif, "control.cif").structures[0]
    else:
        model = PdbAdapter().parse(data, "control.pdb").structures[0]
    raw = model.to_bytes()
    result = interpret(model)
    assert model.to_bytes() == raw
    assert result == interpret(NormalizedStructureV1.from_bytes(raw))
    assert [b.order for b in result.structure.bonds] == [2]
    assert [a.formal_charge for a in result.structure.atoms] == [0, 0]
    assert [(f.field, f.source) for f in result.facts] == [
        ("formal_charge", "valence"),
        ("formal_charge", "valence"),
        ("order", "geometry"),
    ]


def test_scope_and_independent_conflict() -> None:
    model = _model(list("NHHHHCO"), [(1, i) for i in range(2, 6)] + [(6, 7)])
    assert interpret(model).structure.atoms[0].formal_charge == 1
    model.atoms[0] = model.atoms[0].model_copy(update={"formal_charge": 0})
    result = interpret(model)
    assert result.facts[0].source == "conflict"
    assert result.structure.atoms[0].formal_charge == 0
    assert result.structure.atoms[-1].formal_charge == 0
    subset = interpret(model, {7})
    assert [b.order for b in subset.structure.bonds] == [None] * 4 + [1]
    assert [f.atom_ids for f in subset.facts] == [(7,), (6, 7)]
    assert interpret(model, []).structure is model
    with pytest.raises(ValueError):
        interpret(model, [99])


def test_explicit_unknown_is_a_decision() -> None:
    model = _model(["C", "C"], [(1, 2)])
    intent = read_intent(model)
    model.atoms[0] = choose_charge(intent, model.atoms[0], None, False)
    model.bonds[0] = choose_order(intent, model.bonds[0], None, False)
    model = store_intent(model, intent)
    result = interpret(model)
    assert result.structure == model
    assert [f.source for f in result.facts] == ["explicit", "unresolved", "explicit"]


@pytest.mark.parametrize(("center", "charge"), [("N", 1), ("C", 0)])
def test_equivalent_terminal_oxygens(center: str, charge: int) -> None:
    model = _model(
        [center, "O", "O", "C"],
        [(1, 2), (1, 3), (4, 1)],
        [(0.0, 0.0, 0.0), (0.75, 1.0, 0.0), (0.75, -1.0, 0.0), (-1.5, 0.0, 0.0)],
    )
    first = interpret(model).structure
    assert [a.formal_charge for a in first.atoms] == [charge, 0, -1, 0]
    assert [b.order for b in first.bonds] == [2, 1, 1]
    # Swap the identities of physically equivalent oxygens without changing their source rows.
    model.atoms[1], model.atoms[2] = (
        model.atoms[2].model_copy(update={"id": 2}),
        model.atoms[1].model_copy(update={"id": 3}),
    )
    coords = model.conformers[0].coordinates
    coords[1], coords[2] = coords[2], coords[1]
    other = interpret(model).structure
    assert {a.source_index: a.formal_charge for a in first.atoms} == {
        a.source_index: a.formal_charge for a in other.atoms
    }
    assert [b.order for b in other.bonds] == [1, 2, 1]


def test_planar_pyridine_versus_ambiguous_five_ring() -> None:
    for size in (5, 6):
        radius = 1.39 / (2 * math.sin(math.pi / size))
        model = _model(
            ["N"] + ["C"] * (size - 1),
            [(i, i % size + 1) for i in range(1, size + 1)],
            [
                (
                    radius * math.cos(math.tau * i / size),
                    radius * math.sin(math.tau * i / size),
                    0.0,
                )
                for i in range(size)
            ],
        )
        result = interpret(model)
        if size == 6:
            assert all(b.order == 1.5 and b.aromatic for b in result.structure.bonds)
            assert all(a.formal_charge == 0 for a in result.structure.atoms)
        else:
            assert all(f.source == "unresolved" for f in result.facts)


def test_coordination_remains_real_and_outside_valence(monkeypatch: pytest.MonkeyPatch) -> None:
    model = _model(["N", "C", "C", "C", "Fe"], [(1, i) for i in range(2, 6)])
    monkeypatch.setattr(
        working_chemistry, "retained_facts", lambda *_: ({2: 0}, {1: 1.0}, frozenset({4}))
    )
    result = interpret(model)
    assert result.structure.atoms[0].formal_charge == 0
    assert result.structure.atoms[-1].formal_charge is None
    assert result.structure.bonds[-1] == model.bonds[-1]
    assert result.coordination == {4}
    assert [f.atom_ids for f in result.facts if f.source == "retained"] == [(2,), (1, 2)]
    assert result.facts[-1].source == "coordination"


def test_short_substitution_is_single_and_inputs_are_preserved() -> None:
    model = _model(["C", "C"], [(1, 2)], [(0.0, 0.0, 0.0), (1.09, 0.0, 0.0)])
    current = interpret(model).structure
    assert [a.formal_charge for a in current.atoms] == [0, 0]
    assert current.bonds[0].order == 1
    assert interpret(current).facts == ()
    assert model.bonds[0].order is None
    assert current.conformers == model.conformers


def test_duplicate_edge_conflict_stays_local() -> None:
    model = _model(list("COCC"), [(1, 2), (2, 1), (3, 4)])
    result = interpret(model)
    assert [f.bond_id for f in result.facts if f.source == "conflict"] == [1, 2]
    assert [b.order for b in result.structure.bonds] == [None, None, 1]


def test_conflicting_frames_and_bounded_geometry() -> None:
    model = _model(["C", "O"], [(1, 2)], [(0.0, 0.0, 0.0), (1.21, 0.0, 0.0)])
    model.conformers.append(
        Conformer(id=2, name="long", coordinates=[(0.0, 0.0, 0.0), (1.44, 0.0, 0.0)])
    )
    assert interpret(model).structure.bonds[0].order is None
    model.conformers[:] = [model.conformers[0].model_copy(update={"id": n}) for n in range(1, 34)]
    result = interpret(model)
    assert result.facts[-1].source == "unresolved"
    assert "limit" in result.facts[-1].reason
    assert result.structure.bonds[0].order is None


@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize("tie", [False, True])
def test_neutral_oxygen_constraints_do_not_create_a_geminal_diol(
    reverse: bool, tie: bool,
) -> None:
    ends = [(0.72, 0.96, 0.0), (0.72, -0.96, 0.0) if tie else (0.762, -1.016, 0.0)]
    model = _model(
        list("CCOO"), [(2, 1), (2, 3), (2, 4)],
        [(-1.5, 0.0, 0.0), (0.0, 0.0, 0.0), *(ends[::-1] if reverse else ends)],
    )
    initial = interpret(model).structure
    assert sorted(a.formal_charge for a in initial.atoms[2:]) == [-1, 0]
    assert sorted(b.order for b in initial.bonds[1:]) == [1, 2]
    intent = read_intent(model)
    for i in (2, 3):
        model.atoms[i] = choose_charge(intent, model.atoms[i], 0, False)
    current = interpret(store_intent(model, intent)).structure
    expected = [1, 2] if reverse else [2, 1]
    assert [b.order for b in current.bonds[1:]] == ([None, None] if tie else expected)
    assert [a.formal_charge for a in current.atoms[2:]] == [0, 0]

    rotated = [*model.active_coordinates[:2], *reversed(model.active_coordinates[2:])]
    model.conformers.append(Conformer(id=2, name="other", coordinates=rotated))
    competing = interpret(store_intent(model, intent)).structure
    assert [b.order for b in competing.bonds[1:]] == [None, None]


def test_carboxylate_and_neutral_acid_are_distinct_working_models() -> None:
    from neistra_core.ligands.standalone import standalone
    from rdkit import Chem
    from rdkit.Chem import rdMolDescriptors

    raw = b"""HETATM    1  C1  LIG A   1      -1.500   0.000   0.000  1.00 10.00           C
HETATM    2  C2  LIG A   1       0.000   0.000   0.000  1.00 10.00           C
HETATM    3  O1  LIG A   1       0.720   0.960   0.000  1.00 10.00           O
HETATM    4  O2  LIG A   1       0.762  -1.016   0.000  1.00 10.00           O
CONECT    2    1    3    4
END
"""
    model = PdbAdapter().parse(raw, "acid.pdb").structures[0]
    ids = [1, 2, 3, 4]
    assert Chem.MolToSmiles(standalone(model, ids, raw).molecule) == "CC(=O)[O-]"
    intent = read_intent(model)
    for i in (2, 3):
        model.atoms[i] = choose_charge(intent, model.atoms[i], 0, False)
    acid = standalone(store_intent(model, intent), ids, raw).molecule
    assert Chem.MolToSmiles(acid) == "CC(=O)O"
    assert rdMolDescriptors.CalcMolFormula(acid) == "C2H4O2"
