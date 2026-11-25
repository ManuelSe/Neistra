"""Scheduling hints distinguish aggregate byte admission from source failure."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock

import pytest
from neistra_api.artifact_errors import ArtifactIntegrityError, ArtifactNotFoundError
from neistra_api.import_export import NORMALIZED_MEDIA_TYPE, StructureArtifactConflictError
from neistra_api.ligand_property_schemas import (
    LigandPropertyCurrentRead,
    LigandPropertyReadConstraint,
    LigandPropertySource,
    LigandPropertySourceFailure,
    LigandPropertySourceIdentity,
)
from neistra_api.ligand_property_service import LigandPropertyService, source_key
from neistra_api.ligand_property_verification import (
    SOURCE_VERIFICATION_BYTES,
    PropertySourceVerification,
)
from neistra_api.models import LigandPropertyConsumer, StructureEntry
from neistra_core.ligand_properties.models import DescriptorReport, DescriptorValue
from neistra_core.ligand_properties.registry import (
    IMPLEMENTATION_VERSION,
    LIBRARY_VERSION,
    POLICY_VERSION,
)
from pydantic import ValidationError

PROJECT = "00000000-0000-4000-8000-000000000001"
INSTANCE = "00000000-0000-4000-8000-000000000002"
HINT = {"code": "verification_batch_bytes"}


def source(index: int = 1) -> LigandPropertySource:
    return LigandPropertySource(
        entry_id=f"entry-{index}",
        source_artifact_id=f"artifact-{index}",
        instance_id=INSTANCE,
        atom_ids=(1,),
    )


def report() -> DescriptorReport:
    # Independent observed count; no graph interpretation or chemistry job is needed.
    return DescriptorReport(
        input_hash="a" * 64,
        implementation_version=IMPLEMENTATION_VERSION,
        library_version=LIBRARY_VERSION,
        policy_version=POLICY_VERSION,
        created_at=datetime(2026, 11, 25, tzinfo=UTC),
        model_status="unavailable",
        model_reason="bond_orders_unknown",
        contains_formally_charged_atoms=None,
        coverage=("heavy_atom_count",),
        values=(DescriptorValue(descriptor_id="heavy_atom_count", status="ready", value=1),),
    )


def setup() -> tuple[MagicMock, dict[str, Any], bytes]:
    service = MagicMock(spec=LigandPropertyService)
    service.session = MagicMock()
    service.cache = MagicMock()
    service.cache.read_associated.return_value = report()
    service.verify.side_effect = lambda project_id, item: StructureEntry(
        id=item.entry_id,
        project_id=project_id,
        current_artifact_id=item.source_artifact_id,
        original_artifact_id=None,
    )
    service._binding_stamp.return_value = None
    service._read_target.return_value = {}
    service.session.get.side_effect = lambda model, entry_id: MagicMock(
        source_key=source_key(source(int(entry_id.rsplit("-", 1)[1])), None),
        source=source(int(entry_id.rsplit("-", 1)[1])).model_dump(mode="json"),
        input_hash="a" * 64,
    )
    body = json.dumps(
        {"schema_version": 1, "atoms": [{"id": 1, "coordinates": [0, 0, 0]}], "conformers": []}
    ).encode()
    snapshot = {
        "id": "artifact-1",
        "sha256": hashlib.sha256(body).hexdigest(),
        "size": len(body),
        "media_type": NORMALIZED_MEDIA_TYPE,
    }
    service._snapshot.side_effect = lambda artifact_id: {**snapshot, "id": artifact_id}
    service._capture_bytes.return_value = body
    return service, snapshot, body


def current(
    service: MagicMock, verification: PropertySourceVerification, index: int = 1
) -> LigandPropertyCurrentRead:
    return LigandPropertyService._current(
        service,
        PROJECT,
        source(index),
        ("heavy_atom_count",),
        [],
        verification,
        PropertySourceVerification(service, budget=verification),
    )


def test_actual_aggregate_byte_branch_preserves_healthy_prefix_without_extra_read() -> None:
    service, _, body = setup()
    verification = PropertySourceVerification(service)
    # Earlier successful aggregate rows may already occupy this operation-local budget.
    # Exercise the literal 64 MiB boundary without allocating a large synthetic molecule.
    verification.reserved_bytes = SOURCE_VERIFICATION_BYTES - len(body)
    healthy = current(service, verification)
    assert healthy.status == "ready" and healthy.report == report()
    assert healthy.read_constraint is None and healthy.source_failure is None
    assert verification.reserved_bytes == 64 * 1024 * 1024
    deferred = current(service, verification, 2)
    assert deferred.status == "unavailable" and deferred.report is None
    assert deferred.reason == (
        "Aggregate property source verification byte budget reached; read fewer entries."
    )
    assert deferred.progress == 0 and deferred.source_failure is None
    assert deferred.read_constraint is not None
    assert deferred.read_constraint.model_dump() == HINT
    assert healthy.report is not None and healthy.report.get_value("heavy_atom_count").value == 1
    assert verification.read_calls == 1
    service._capture_bytes.assert_called_once()
    service._lock_retirement.assert_not_called()
    service._recheck_failure.assert_not_called()


def test_legal_individual_current_original_pair_can_exceed_the_shared_budget() -> None:
    service, snapshot, body = setup()
    service.verify.return_value = StructureEntry(
        id="entry-1", project_id=PROJECT, original_artifact_id="original-1"
    )
    service.verify.side_effect = None
    service._snapshot.side_effect = lambda artifact_id: {
        **snapshot,
        "id": artifact_id,
        "size": SOURCE_VERIFICATION_BYTES if artifact_id == "original-1" else len(body),
    }
    verification = PropertySourceVerification(service)
    result = current(service, verification)
    assert result.status == "unavailable" and result.read_constraint is not None
    assert result.read_constraint.model_dump() == HINT
    assert result.source_failure is None and result.report is None and result.progress == 0
    assert verification.reserved_bytes == len(body) and verification.read_calls == 1
    service._lock_retirement.assert_not_called()
    service._recheck_failure.assert_not_called()


def test_worker_failure_retains_its_original_result_without_a_scheduling_hint() -> None:
    service, _, _ = setup()
    service.session.get.side_effect = None
    service.session.get.return_value = None
    consumer = LigandPropertyConsumer(
        project_id=PROJECT,
        entries_json=[source().model_dump(mode="json")],
        failures={source_key(source(), None): "worker_lost"},
    )
    verification = PropertySourceVerification(service)
    result = LigandPropertyService._current(
        service,
        PROJECT,
        source(),
        ("heavy_atom_count",),
        [consumer],
        verification,
        PropertySourceVerification(service, budget=verification),
    )
    assert result.status == "failed" and result.reason == "worker_lost" and result.progress == 0
    assert result.read_constraint is None and result.source_failure is None
    assert result.report is None


@pytest.mark.parametrize("size", [-1, True, "64", SOURCE_VERIFICATION_BYTES + 1])
def test_invalid_individual_size_is_not_a_batch_scheduling_hint(size: object) -> None:
    service, snapshot, _ = setup()
    snapshot["size"] = size
    result = current(service, PropertySourceVerification(service))
    assert result.status == "unavailable" and result.report is None
    assert "supported property source byte budget" in (result.reason or "")
    assert result.read_constraint is None and result.source_failure is None
    service._capture_bytes.assert_not_called()


def test_unsupported_media_is_not_a_batch_scheduling_hint() -> None:
    service, snapshot, _ = setup()
    snapshot["media_type"] = "text/plain"
    result = current(service, PropertySourceVerification(service))
    assert result.status == "unavailable" and result.read_constraint is None
    assert result.source_failure is None
    service._capture_bytes.assert_not_called()


@pytest.mark.parametrize("error", [ArtifactIntegrityError, ArtifactNotFoundError, OSError])
def test_typed_physical_read_failures_keep_their_fact_without_a_scheduling_hint(
    error: type[Exception],
) -> None:
    service, _, _ = setup()
    service._capture_bytes.side_effect = error("unavailable source")
    result = current(service, PropertySourceVerification(service))
    assert result.status == "failed" and result.report is None and result.read_constraint is None
    assert result.source_failure is not None
    assert result.source_failure.source_verification == "current"
    assert result.source_failure.source_identity.current_artifact_id == "artifact-1"
    service._lock_retirement.assert_called_once_with(PROJECT)
    service._recheck_failure.assert_called_once()


def test_missing_artifact_metadata_has_no_batch_hint() -> None:
    service, _, _ = setup()
    service._snapshot.side_effect = ValueError("missing metadata")
    result = current(service, PropertySourceVerification(service))
    assert result.status == "failed" and result.read_constraint is None
    assert result.source_failure is not None
    service._capture_bytes.assert_not_called()


def test_unsupported_normalized_payload_has_no_batch_hint() -> None:
    service, _, _ = setup()
    service._capture_bytes.return_value = b"[]"
    result = current(service, PropertySourceVerification(service))
    assert result.status == "unavailable" and result.read_constraint is None
    assert result.source_failure is None


@pytest.mark.parametrize("error", [StructureArtifactConflictError, RuntimeError])
def test_whole_request_conflict_and_generic_failures_are_not_relabelled(
    error: type[Exception],
) -> None:
    service, _, _ = setup()
    expected = error("generic 409 or 503")
    service.verify.side_effect = expected
    with pytest.raises(error) as caught:
        current(service, PropertySourceVerification(service))
    assert caught.value is expected
    service._capture_bytes.assert_not_called()


def payload() -> dict[str, Any]:
    return {
        "source": source().model_dump(mode="json"),
        "binding_key": "b" * 64,
        "status": "unavailable",
        "report": None,
        "reason": "unchanged public reason",
        "progress": 0,
        "source_failure": None,
    }


@pytest.mark.parametrize("hint", [None, HINT])
def test_optional_typed_hint_preserves_existing_public_fields(hint: object) -> None:
    before = payload()
    result = LigandPropertyCurrentRead.model_validate({**before, "read_constraint": hint})
    assert result.model_dump(mode="json", exclude={"read_constraint"}) == before
    assert LigandPropertyCurrentRead.model_validate(before).read_constraint is None


@pytest.mark.parametrize("hint", [{}, {"code": "other"}, {**HINT, "bytes": 1}, True, [], "503"])
def test_malformed_hint_is_rejected(hint: object) -> None:
    with pytest.raises(ValidationError):
        LigandPropertyCurrentRead.model_validate({**payload(), "read_constraint": hint})


@pytest.mark.parametrize(
    "contradiction", ["ready", "pending", "failed", "cancelled", "report", "physical"]
)
def test_hint_cannot_carry_scientific_or_physical_authority(contradiction: str) -> None:
    data = payload()
    if contradiction == "report":
        data["report"] = report()
    elif contradiction == "physical":
        data["source_failure"] = LigandPropertySourceFailure(
            source_identity=LigandPropertySourceIdentity(
                project_id=PROJECT,
                entry_id="entry-1",
                current_artifact_id="artifact-1",
                original_artifact_id=None,
            ),
            source_verification="current",
        )
    else:
        data["status"] = contradiction
    with pytest.raises(ValidationError):
        LigandPropertyCurrentRead.model_validate(
            {
                **data,
                "read_constraint": LigandPropertyReadConstraint(code="verification_batch_bytes"),
            }
        )
