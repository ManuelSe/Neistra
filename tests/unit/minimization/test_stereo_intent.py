from __future__ import annotations

from dataclasses import replace

import numpy as np
import pytest
from neistra_core.minimization.contracts import CalculationError
from neistra_core.minimization.optimize import geometry_stereo, validate_stereo_intent
from neistra_core.minimization.preflight import isolated_preflight

from tests.support.minimization import capture, molecule


@pytest.mark.parametrize("smiles", ["F/C=C/F", "C[C@H](O)C(=O)O"])
def test_current_geometry_and_supplied_stereo_agree(smiles: str) -> None:
    parameters, inputs = capture(molecule(smiles))
    value = isolated_preflight(parameters, inputs)
    current = geometry_stereo(value.molecule, np.asarray(value.structure.active_coordinates))
    validate_stereo_intent(value, current)


def test_conflicting_double_bond_intent_is_refused_before_optimization() -> None:
    parameters, inputs = capture(molecule("F/C=C/F"))
    value = isolated_preflight(parameters, inputs)
    current = geometry_stereo(value.molecule, np.asarray(value.structure.active_coordinates))
    changed = value.structure.model_copy(
        update={
            "bonds": [
                b.model_copy(update={"stereo": "Z"}) if b.stereo == "E" else b
                for b in value.structure.bonds
            ]
        }
    )
    with pytest.raises(CalculationError, match="conflict with supplied E/Z intent"):
        validate_stereo_intent(replace(value, structure=changed), current)


def test_conflicting_tetrahedral_intent_is_refused_before_optimization() -> None:
    parameters, inputs = capture(molecule("C[C@H](O)C(=O)O"))
    value = isolated_preflight(parameters, inputs)
    current = geometry_stereo(value.molecule, np.asarray(value.structure.active_coordinates))
    opposite = {"TETRAHEDRAL_CW": "TETRAHEDRAL_CCW", "TETRAHEDRAL_CCW": "TETRAHEDRAL_CW"}
    changed = value.structure.model_copy(
        update={
            "atoms": [
                a.model_copy(update={"stereo": opposite[a.stereo]}) if a.stereo else a
                for a in value.structure.atoms
            ]
        }
    )
    with pytest.raises(CalculationError, match="conflict with supplied tetrahedral intent"):
        validate_stereo_intent(replace(value, structure=changed), current)


@pytest.mark.parametrize(("smiles", "intent"), [
    ("F/C=C/F", "E/Z"),
    ("C[C@H](O)C(=O)O", "tetrahedral"),
])
def test_unobservable_stereo_retains_existing_error_category(smiles: str, intent: str) -> None:
    parameters, inputs = capture(molecule(smiles))
    value = isolated_preflight(parameters, inputs)
    coincident = np.zeros_like(np.asarray(value.structure.active_coordinates))
    current = geometry_stereo(value.molecule, coincident)
    with pytest.raises(
        CalculationError, match=f"do not establish an orientation for supplied {intent} intent"
    ) as failure:
        validate_stereo_intent(value, current)
    assert failure.value.code == "stereo_conflict"


def test_planar_observed_alkene_can_establish_e_orientation() -> None:
    parameters, inputs = capture(molecule("F/C=C/F"))
    value = isolated_preflight(parameters, inputs)
    assert value.structure.bonds[1].stereo == "E"
    planar = np.asarray([
        (-1.4, 1.2, 0), (-0.67, 0, 0), (0.67, 0, 0), (1.4, -1.2, 0),
        (-1.2, -0.94, 0), (1.2, 0.94, 0),
    ])
    current = geometry_stereo(value.molecule, planar)
    validate_stereo_intent(value, current)
