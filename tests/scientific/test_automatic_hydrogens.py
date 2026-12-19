from itertools import combinations
from pathlib import Path

import numpy as np
import pytest
from neistra_core.adapters.macromolecular import PdbAdapter
from neistra_core.editing import reconciliation
from neistra_core.editing.model import (
    DirectMolecularEditor,
    ModelAtomAdd,
    ModelBondSet,
    ModelElement,
    ModelFragmentAdd,
)
from neistra_core.molecular import Conformer
from neistra_core.retained_chemistry import with_evidence
from neistra_core.working_chemistry import interpret

from tests.support.hydrogen_fixture import model
from tests.unit.editing.test_automatic_hydrogens import automatic, hcounts


@pytest.mark.parametrize(
    "order,expected_h,cosine", [(1.0, 3, -1 / 3), (2.0, 2, -0.5), (3.0, 1, -1.0)]
)
def test_automatic_hydrogen_independent_count_and_coordination(
    order: float, expected_h: int, cosine: float
) -> None:
    # Independent ideal heavy geometry isolates the expected H coordination.
    before = model("CC" if order != 1 else "C=C")
    points = list(before.active_coordinates)
    points[0], points[1] = (0.0, 0.0, 0.0), (1.5, 0.0, 0.0)
    before = before.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"coordinates": points[n]}) for n, a in enumerate(before.atoms)
            ],
            "conformers": [before.conformers[0].model_copy(update={"coordinates": points})],
        }
    )
    result = automatic(before, [1, 2], ModelBondSet(operation="bond.set", order=order))
    after = result.edit.structure
    assert hcounts(after)[1] == hcounts(after)[2] == expected_h
    atoms = {a.id: a for a in after.atoms}
    vectors = np.asarray(
        [
            atoms[b.atom_2_id if b.atom_1_id == 1 else b.atom_1_id].coordinates
            for b in after.bonds
            if 1 in {b.atom_1_id, b.atom_2_id}
        ]
    ) - np.asarray(atoms[1].coordinates)
    vectors /= np.linalg.norm(vectors, axis=1)[:, None]
    for a, b in combinations(vectors, 2):
        assert float(a @ b) == pytest.approx(cosine, abs=1e-6)
    assert after.atoms[0].coordinates == before.atoms[0].coordinates
    assert after.atoms[1].coordinates == before.atoms[1].coordinates


def test_automatic_hydrogen_work_caps_do_not_partly_materialize_conformers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    before = model("C")
    before = before.model_copy(
        update={
            "conformers": [
                *before.conformers,
                Conformer(id=8, name="Other", coordinates=before.active_coordinates),
            ]
        }
    )
    monkeypatch.setattr(reconciliation, "MAX_COORDINATES", 1)
    result = automatic(before, [1], ModelAtomAdd(operation="atom.add", element="N"))
    assert len(result.edit.structure.atoms) == len(before.atoms) + 1
    assert result.hydrogen_reconciliation_report is not None
    assert result.hydrogen_reconciliation_report.unprocessed_count == 2
    assert all(
        len(c.coordinates) == len(before.atoms) + 1 for c in result.edit.structure.conformers
    )


def test_automatic_hydrogen_site_cap_reports_full_totals(monkeypatch: pytest.MonkeyPatch) -> None:
    before = model("CC")
    monkeypatch.setattr(reconciliation, "MAX_SITES", 1)
    result = automatic(before, [1, 2], ModelBondSet(operation="bond.set", order=2.0))
    report = result.hydrogen_reconciliation_report
    assert report is not None
    assert report.target_count == 2
    assert report.completed_count == 1
    assert report.unprocessed_count == 1
    assert len(report.sites) == 1
    assert report.reason_counts["target_budget"] == 1
    assert hcounts(result.edit.structure)[2] == 3


@pytest.mark.parametrize(
    ("fragment", "site", "anchor", "sign"),
    [
        (False, "H181", "C18", 1),
        (True, "H181", "C18", 1),
        (False, "H171", "C17", -1),
    ],
)
def test_methyl_substitution_in_prepared_complex(
    fragment: bool, site: str, anchor: str, sign: int
) -> None:
    path = Path(__file__).parents[1] / "fixtures/hydrogens/3tda-prepared.pdb"
    raw = path.read_bytes()
    model = PdbAdapter().parse(raw, path.name).structures[0]
    residue = next(r.id for r in model.residues if r.name == "PN0" and r.author_number == 503)
    ids = {a.name: a.id for a in model.atoms if a.residue_id == residue}
    assert len(ids) == 49
    target = ids[site]
    before = with_evidence(model, raw, [target])
    second = Conformer(
        id=3,
        name="rotated",
        coordinates=[(-y + 7, x + 2, z - 5) for x, y, z in before.active_coordinates],
    )
    before = before.model_copy(update={"conformers": [*before.conformers, second]})
    original = before.to_bytes()
    action = (
        ModelFragmentAdd(operation="fragment.attach", fragment="methyl")
        if fragment
        else ModelElement(operation="atom.element", element="C")
    )
    result = DirectMolecularEditor().edit(
        before,
        [target],
        action,
        next_atom_id=10000,
        next_bond_id=10000,
        hydrogen_policy="automatic",
    )
    assert before.to_bytes() == original
    report = result.hydrogen_reconciliation_report
    assert report is not None
    assert report.status == "complete"
    assert report.added_hydrogen_count == (0 if fragment else 3)
    after = result.edit.structure
    carbon = 10000 if fragment else target
    members = {a.id for a in after.atoms if a.residue_id == residue}
    assert len(members) == 52
    active = interpret(after, members)
    assert active.coordination == {88}
    assert next(b for b in after.bonds if b.id == 88) == next(b for b in before.bonds if b.id == 88)
    atoms = {a.id: a for a in active.structure.atoms}
    assert atoms[carbon].element == "C" and atoms[carbon].formal_charge == 0
    assert atoms[ids["C1"]].stereo in {"TETRAHEDRAL_CW", "TETRAHEDRAL_CCW"}
    if not fragment:
        assert next(a for a in after.atoms if a.id == carbon).formal_charge is None
        assert (
            next(
                b
                for b in after.bonds
                if carbon in {b.atom_1_id, b.atom_2_id}
                and ids[anchor] in {b.atom_1_id, b.atom_2_id}
            ).order
            is None
        )
    bonded = {
        i: b.order
        for b in active.structure.bonds
        for i, j in [(b.atom_1_id, b.atom_2_id), (b.atom_2_id, b.atom_1_id)]
        if j == carbon
    }
    assert len(bonded) == 4 and set(bonded.values()) == {1}
    assert bonded.pop(ids[anchor]) == 1
    assert all(atoms[i].element == "H" for i in bonded)
    for old, new in zip(before.conformers, after.conformers, strict=True):
        original_xyz = {a.id: p for a, p in zip(before.atoms, old.coordinates, strict=True)}
        xyz = {a.id: p for a, p in zip(after.atoms, new.coordinates, strict=True)}
        assert all(xyz[i] == p for i, p in original_xyz.items() if i != target)
        origin = np.asarray(xyz[ids[anchor]])
        axis = original_xyz[target] - origin
        displacement = xyz[carbon] - origin
        assert np.linalg.norm(displacement) == pytest.approx(1.54, abs=0.03)
        assert np.allclose(
            displacement / np.linalg.norm(displacement),
            axis / np.linalg.norm(axis),
            atol=1e-10,
            rtol=0,
        )
        vectors = np.asarray([xyz[i] for i in [ids[anchor], *bonded]]) - xyz[carbon]
        lengths = np.linalg.norm(vectors, axis=1)
        assert np.allclose(lengths[1:], 1.09, atol=0.02, rtol=0)
        for a, b in combinations(vectors / lengths[:, None], 2):
            assert np.degrees(np.arccos(a @ b)) == pytest.approx(109.47, abs=3)
        # Positive oriented volume in decreasing priority order is S.
        # Swapping which methyl was extended reverses only the C1 priorities.
        for names in [("S1", "C2", "C18", "C17"), ("N1", "C1", "C16", "HC2")]:
            points = np.asarray([xyz[ids[n]] for n in names])
            volume = np.linalg.det(points[:3] - points[3])
            if names[0] == "S1" and sign == -1:
                volume = -volume
            assert np.sign(volume) == (sign if names[0] == "S1" else 1)
