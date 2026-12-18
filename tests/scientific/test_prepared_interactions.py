"""Analytic contact controls against observed phenyl phosphate."""

from dataclasses import replace

import pytest
from neistra_core.interaction_chemistry import type_sites
from neistra_core.interaction_groups import interaction_groups
from neistra_core.interaction_source import interaction_source_evidence
from neistra_core.interactions import AnalysisInput, _sites, analyze_interactions

from tests.scientific import test_prepared_instance as phosphate
from tests.scientific.test_prepared_instance import _context, _source
from tests.unit.test_interactions import molecule, source


def _ligand(
    monkeypatch: pytest.MonkeyPatch, fragment: bool = False, fault: str = "",
) -> AnalysisInput:
    structure = _context(monkeypatch, fragment, fault).structure
    evidence = interaction_source_evidence(structure, _source(fault))
    return replace(source(structure, "ester"), source_evidence=evidence)


@pytest.mark.parametrize("fragment", [False, True])
def test_prepared_roles_and_group_identity(monkeypatch: pytest.MonkeyPatch, fragment: bool) -> None:
    ligand = _ligand(monkeypatch, fragment)
    sites, warnings = _sites([ligand])
    chemistry = type_sites([ligand], sites, warnings)
    rings, charges = interaction_groups(chemistry, sites, warnings)
    assert not chemistry.donors
    assert {sites[i].atom.name for i in chemistry.acceptors} == {"O1", "O2", "O3", "O4"}
    assert len(rings) == 1
    assert {sites[i].atom.name for i in rings[0].atoms} == {f"C{i}" for i in range(6)}
    assert len(charges) == 1 and charges[0].charge == -2
    assert {sites[i].atom.name for i in charges[0].atoms} == {"O2", "O3", "O4"}
    assert charges[0].center == pytest.approx([(5.08 + 6) / 3, 1.82, 0])
    assert not any(w.code == "unknown_chemistry" for w in warnings)
    warning = next(w for w in warnings if w.code == "prepared_ligand_chemistry")
    assert ("fragment" in warning.message) == fragment


@pytest.mark.parametrize("atom", ["P", "O3"])
@pytest.mark.parametrize("restriction", ["coordinated", "uncertain_link"])
def test_uncertain_sites_do_not_yield_singleton_anions(
    monkeypatch: pytest.MonkeyPatch, atom: str, restriction: str,
) -> None:
    ligand = _ligand(monkeypatch)
    sites, warnings = _sites([ligand])
    setattr(next(site for site in sites if site.atom.name == atom), restriction, True)
    chemistry = type_sites([ligand], sites, warnings)
    rings, charges = interaction_groups(chemistry, sites, warnings)
    assert not charges and len(rings) == 1
    expected = set() if atom == "P" else {"O1", "O2", "O4"}
    assert {sites[i].atom.name for i in chemistry.acceptors} == expected


@pytest.mark.parametrize("fault", ["asymmetric", "order", "parent", "cut"])
def test_refused_graph_skips_polar_roles(monkeypatch: pytest.MonkeyPatch, fault: str) -> None:
    ligand = _ligand(monkeypatch, True, fault)
    sites, warnings = _sites([ligand])
    chemistry = type_sites([ligand], sites, warnings)
    assert not chemistry.acceptors and not chemistry.donors
    assert not interaction_groups(chemistry, sites, warnings)[1]
    assert any(w.code == "unknown_chemistry" for w in warnings)


@pytest.mark.parametrize("aligned", [True, False])
def test_prepared_acceptor_clash_exemption(monkeypatch: pytest.MonkeyPatch, aligned: bool) -> None:
    ligand = _ligand(monkeypatch, True)
    before = ligand.structure.to_bytes()
    # P and O2 lie on the x axis at y=1.38. Bend the donor to 90 degrees
    # while preserving both overlaps to distinguish true and exempt clashes.
    donor = (7.58, 1.38, 0.0) if aligned else (6.58, 2.38, 0.0)
    probe = molecule([donor, (6.58, 1.38, 0.0)], [(1, 2)])
    probe = probe.model_copy(update={"atoms": [
        atom.model_copy(update={"element": element, "name": element})
        for atom, element in zip(probe.atoms, ("N", "H"), strict=True)
    ]})
    result = analyze_interactions([ligand, source(probe, "probe")])
    acceptor = next(a.id for a in ligand.structure.atoms if a.name == "O2")
    contacts = [
        r for r in result.records if r.scope == "inter"
        and any(a.structure_id == "ester" and a.atom_id == acceptor
                for group in r.participants for a in group)
    ]
    if aligned:
        assert [r.kind for r in contacts] == ["hydrogen_bond"]
        record = contacts[0]
        assert [[(a.structure_id, a.atom_id) for a in group] for group in record.participants] == [
            [("probe", 2), ("probe", 1)], [("ester", acceptor)],
        ]
        assert record.endpoints == [(6.58, 1.38, 0.0), (5.08, 1.38, 0.0)]
        assert record.geometry == pytest.approx({
            "distance": 1.5, "donor_acceptor_distance": 2.5,
            "donor_angle": 180, "acceptor_angle": 180,
        })
    else:
        assert [r.kind for r in contacts] == ["clash", "clash"]
    assert before == ligand.structure.to_bytes()


def test_prepared_donor_requires_attached_hydrogen(monkeypatch: pytest.MonkeyPatch) -> None:
    # Give the phenyl phosphate a para hydroxyl with a resolved O-H parent.
    monkeypatch.setattr(phosphate, "_POINTS", {
        **phosphate._POINTS, "O5": (-2.76, 0.0, 0.0), "H3": (-3.08, 0.9, 0.0),
    })
    monkeypatch.setattr(phosphate, "_EDGES", [
        *[edge for edge in phosphate._EDGES if edge[1] != "H3"],
        ("C3", "O5", 1), ("O5", "H3", 1),
    ])
    ligand = _ligand(monkeypatch)
    sites, warnings = _sites([ligand])
    by_name = {site.atom.name: i for i, site in enumerate(sites)}
    chemistry = type_sites([ligand], sites, warnings)
    assert chemistry.donors == {by_name["O5"]: [by_name["H3"]]}
    sites[by_name["H3"]].uncertain_link = True
    assert not type_sites([ligand], sites, warnings).donors
