from __future__ import annotations

import pytest
from neistra_core.alignment.sequence import (
    AmbiguousChains,
    assign_chains,
    protein_chains,
    sequence_candidates,
    sequence_correspondence,
)
from neistra_core.molecular import (
    Atom,
    Chain,
    Conformer,
    NormalizedStructureV1,
    Residue,
    SourceFacts,
)

FIRST = "ALA TRP PRO GLU ASP LYS ASN MET PHE VAL ILE LEU HIS"
SECOND = "CYS GLY SER THR GLN TYR ARG"


def _protein(chains: dict[str, str], start: int = 0) -> NormalizedStructureV1:
    residues: list[Residue] = []
    atoms: list[Atom] = []
    for chain_id, sequence in enumerate(chains.values(), 1):
        for index, name in enumerate(sequence.split(), 1):
            residue_id = start + 3 * len(residues) + 1
            residues.append(
                Residue(
                    id=residue_id,
                    chain_id=chain_id,
                    name=name,
                    component_type="polymer",
                    author_number=start + (1 if index == 2 else index),
                    insertion_code="A" if index == 2 else None,
                    label_number=index,
                )
            )
            # The second residue has no CA, but remains an observed residue.
            atoms.append(
                Atom(
                    id=len(atoms) + 1,
                    residue_id=residue_id,
                    source_index=len(atoms),
                    element="N" if index == 2 else "C",
                    name="N" if index == 2 else "CA",
                    coordinates=(index, chain_id, 1),
                )
            )
    return NormalizedStructureV1(
        title="Structure",
        source=SourceFacts(filename="sample.pdb", format="pdb"),
        structure_type="protein",
        chains=[Chain(id=i, name=name) for i, name in enumerate(chains, 1)],
        residues=residues,
        atoms=atoms,
        conformers=[Conformer(id=1, name="Observed", coordinates=[a.coordinates for a in atoms])],
    )


def test_renumbered_mutant_missing_loop_and_incomplete_backbone() -> None:
    ref = _protein({"A": FIRST})
    mob = _protein({"X": "ALA TYR PRO GLU LYS ASN MET PHE VAL ILE LEU HIS"}, start=100)
    result = sequence_correspondence(ref, mob)
    assert result.pairs == (
        (1, 101),
        (4, 104),
        (7, 107),
        (10, 110),
        (16, 113),
        (19, 116),
        (22, 119),
        (25, 122),
        (28, 125),
        (31, 128),
        (34, 131),
        (37, 134),
    )
    assert result.columns[1] == (ref.residues[1], mob.residues[1])
    assert result.gaps == ((ref.residues[4], None),)
    assert result.identity == pytest.approx(11 / 12)
    assert result.reference_coverage == pytest.approx(12 / 13)
    assert result.mobile_coverage == 1
    reverse = sequence_correspondence(mob, ref)
    assert reverse.pairs == tuple((b, a) for a, b in result.pairs)
    assert reverse.gaps == ((None, ref.residues[4]),)


def test_reordered_chains_and_unmatched_residues() -> None:
    ref = _protein({"Z": FIRST, "A": SECOND})
    mob = _protein({"B": SECOND, "Y": FIRST, "C": "GLY GLY"}, start=200)
    result = sequence_correspondence(ref, mob)
    assert result.pairs[0] == (1, 222)
    assert result.pairs[13] == (40, 201)
    assert result.reference_coverage == result.identity == 1
    assert result.mobile_coverage == pytest.approx(20 / 22)
    assert result.gaps == ((None, mob.residues[-2]), (None, mob.residues[-1]))


def test_homomer_requires_explicit_choice_even_if_chain_names_agree() -> None:
    ref = _protein({"A": FIRST, "B": FIRST})
    mob = _protein({"A": FIRST, "B": FIRST}, start=50)
    a, b = protein_chains(ref)
    x, y = protein_chains(mob)
    with pytest.raises(AmbiguousChains):
        sequence_correspondence(ref, mob)
    result = sequence_correspondence(ref, mob, {a: y})
    assert result.chain_pairs == ((a, y), (b, x))
    assert result.pairs[0] == (1, 90)
    assert result.pairs[-1] == (76, 87)


def test_global_assignment_and_near_tie_are_local_to_displaced_chains() -> None:
    scores = {("A", "X"): 10.0, ("A", "Y"): 8.0, ("B", "X"): 9.0, ("C", "Z"): 100000.0}
    assert assign_chains(scores) == (("A", "Y"), ("B", "X"), ("C", "Z"))
    assert assign_chains(scores, {"A": "X"}) == (("A", "X"), ("C", "Z"))
    with pytest.raises(AmbiguousChains):
        assign_chains({**scores, ("B", "Y"): 6.9})
    with pytest.raises(ValueError, match="at most once"):
        assign_chains(scores, {"A": "X", "B": "X"})
    with pytest.raises(ValueError, match="supported"):
        assign_chains(scores, {"C": "X"})
    with pytest.raises(ValueError, match="finite"):
        assign_chains({("A", "X"): float("nan")})
    assert assign_chains({("A", "X"): -1.0}) == ()
    assert assign_chains({}) == ()


def test_nonproteins_and_unrelated_sequences_do_not_supply_matches() -> None:
    ref = _protein({"A": "TRP TRP TRP TRP"})
    mob = _protein({"Z": "GLY GLY GLY GLY"})
    result = sequence_correspondence(ref, mob)
    assert result.pairs == ()
    assert result.identity == result.mobile_coverage == result.reference_coverage == 0
    assert len(result.gaps) == 8
    ligand = mob.model_copy(
        update={
            "residues": [
                residue.model_copy(update={"component_type": "ligand"}) for residue in mob.residues
            ]
        }
    )
    assert not protein_chains(ligand)
    with pytest.raises(ValueError, match="observed protein"):
        sequence_correspondence(ref, ligand)


def test_reverse_traceback_keeps_source_order_and_distinct_terminal_gaps() -> None:
    ref = _protein({"A": "ALA " * 17})
    mob = _protein({"B": "ALA " * 18}, start=100)
    forward, reverse = sequence_candidates(ref, mob)
    assert forward.gaps == ((None, mob.residues[0]),)
    assert reverse.gaps == ((None, mob.residues[-1]),)
    assert reverse.pairs == tuple((1 + 3 * k, 101 + 3 * k) for k in range(17))
    assert len(sequence_candidates(ref, ref)) == 1
