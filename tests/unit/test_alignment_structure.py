from pathlib import Path

import numpy as np
import pytest
from neistra_core.adapters.macromolecular import PdbAdapter
from neistra_core.alignment.structure import rigid_fit, structural_pairs
from neistra_core.molecular import NormalizedStructureV1
from neistra_core.transforms import apply_rigid_transform


def model(file: str = "complex/1stp.pdb") -> NormalizedStructureV1:
    path = Path(__file__).parents[1] / "fixtures" / file
    return PdbAdapter().parse(path.read_bytes(), path.name).structures[0]


def test_fold_mapping_independent_of_sequence() -> None:
    ref = model()
    mob = apply_rigid_transform(
        ref, [a.id for a in ref.atoms], ((0, -1, 0), (1, 0, 0), (0, 0, 1)), (4, 7, -9)
    )
    mob = mob.model_copy(
        update={
            "residues": [
                r.model_copy(update={"name": "ALA" if r.name != "ALA" else "VAL"})
                if r.component_type == "polymer"
                else r
                for r in mob.residues
            ]
        }
    )
    pairs, chains = structural_pairs(ref, mob, {})
    assert len(chains) == 1 and len(pairs) >= 115
    assert all(x == y for x, y in pairs)


def test_unrelated_fold() -> None:
    # Equal trace lengths force the geometric control past the coverage gate.
    path = Path(__file__).parents[1] / "fixtures/interactions/2reg-original.pdb"
    trace = [
        line
        for line in path.read_bytes().splitlines()
        if line.startswith(b"ATOM  ") and line[12:16].strip() == b"CA"
    ][:121]
    unrelated = PdbAdapter().parse(b"\n".join([*trace, b"END", b""]), path.name).structures[0]
    ref = model()
    assert len(unrelated.atoms) == sum(a.name == "CA" for a in ref.atoms) == 121
    with pytest.raises(ValueError, match="No supported fold"):
        structural_pairs(ref, unrelated, {})


def test_fit_and_domain_rejection() -> None:
    x = np.random.default_rng(268).normal(size=(30, 3)) * 5
    rotation = np.array([[0, -1, 0], [1, 0, 0], [0, 0, 1]])
    y = x @ rotation.T + [4, 7, -9]
    y[-6:] += 8
    fit = rigid_fit(y.tolist(), x.tolist(), 2)
    assert fit.retained == list(range(24))
    assert fit.rmsd < 1e-10
    np.testing.assert_allclose(fit.rotation, rotation, atol=1e-10)
    np.testing.assert_allclose(fit.translation, [4, 7, -9], atol=1e-10)
    assert np.linalg.det(fit.rotation) == pytest.approx(1, abs=1e-10)
    np.testing.assert_allclose(np.asarray(fit.rotation).T @ fit.rotation, np.eye(3), atol=1e-10)
    assert rigid_fit(y[:3].tolist(), x[:3].tolist()).rmsd < 1e-10
    with pytest.raises(ValueError, match="reflection"):
        rigid_fit((-x).tolist(), x.tolist())
    with pytest.raises(ValueError, match="noncollinear"):
        rigid_fit([(0, 0, 0)] * 4, x[:4].tolist())
