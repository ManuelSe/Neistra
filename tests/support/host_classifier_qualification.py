"""Exercise issued model handles and immutable threshold edits without loading models."""

import argparse
import hashlib
import json
import math
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from neistra_api.host_adapter import HostEnvironment, HostError, HostSession, Payload
from neistra_api.host_catalog import HostCatalogCache

from tests.support.host_qualification_run import _download, reject
from tests.support.host_table_qualification import _asset, _rows


def _submit(session: HostSession, review: Payload) -> str:
    job = session.request(
        "submit",
        {"key": uuid4().hex, "review": review["review"], "fingerprint": review["fingerprint"]},
    )["job"]
    assert isinstance(job, str)
    return job


def _collect(session: HostSession, job: str, review: Payload, *, failed: bool = False) -> Payload:
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        state = session.request("status", {"job": job})["status"]
        if state not in {"PENDING", "RUNNING"}:
            break
        time.sleep(0.25)
    else:
        session.request("cancel", {"job": job})
        raise TimeoutError(job)
    assert state == ("FAILED" if failed else "COMPLETED"), state
    try:
        page = session.request("results", {"job": job})
    except HostError as exc:
        if failed and exc.code == "no_committed_result":
            return {}
        raise
    assert page["snapshot"] == review["snapshot"] and len(page["rows"]) == page["total"]
    assets = {r["name"]: r["asset"] for r in page["rows"] if r.get("available")}
    if failed:
        assert not assets
    else:
        model = assets["model_artifact"]
        producer = model["producer"]
        assert producer["tool"] == review["snapshot"]["descriptor"]["id"]
        assert producer["job"] == job and producer["result_path_key"] == "model_artifact"
        assert producer["sha256"] == model["sha256"]
    return assets


def _deny(session: HostSession, draft: Payload, code: str) -> None:
    try:
        session.request("review", draft)
    except HostError as exc:
        assert exc.code == code, exc.code
    else:
        raise AssertionError("Unexpectedly accepted review")


def qualify(environment: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(environment)
    tools = {t["id"]: t for t in catalog.tools}
    interactive = tools["ml/explore-classifier"]
    zoo = tools["ml/model-zoo"]
    edit = tools["ml/classifier-threshold"]
    print(environment.digest, catalog.protocol, zoo["provider"])
    print([d for d in catalog.diagnostics if str(d.get("tool_id")).startswith("ml/")])
    assert interactive["spec"]["operation"] == "session"
    assert "missing:streamlit.session.v1" in interactive["blockers"]["execution"]
    assert any(edit["id"] in req["remedy"] for req in interactive["spec"]["requirements"]["local"])
    assert not any(edit["blockers"].values()) and not any(zoo["blockers"].values())
    assert any(
        r["tool"] == zoo["id"] and r["result_path_key"] == "model_artifact"
        for r in edit["spec"]["retained_inputs"]["model"]
    )
    settings = {
        "task": "classification",
        "model_name": "logistic_regression",
        "target_column": "label",
        "id_column": "id",
        "feature_columns": ["x"],
    }
    train = ("id,x,label\n" + "".join(f"r{i},{i},{2 * int(i >= 20)}\n" for i in range(40))).encode()
    with HostSession(environment, timeout=60) as session:
        _deny(
            session,
            {"tool": interactive["id"], "descriptor": interactive["descriptor_fingerprint"]},
            "unsupported_operation",
        )
        source = _asset(session, train)
        test = _asset(session, b"x,id\n39,z\n0,a\n")
        draft = {
            "tool": zoo["id"],
            "descriptor": zoo["descriptor_fingerprint"],
            "inputs": {"train": [source], "test": [test]},
            "settings": settings,
        }
        for invalid in ("label", "id", "missing"):
            reject(session, {**draft, "settings": {**settings, "feature_columns": [invalid]}})
        fit = session.request("review", draft)
        job = _submit(session, fit)
    with HostSession(environment, timeout=60) as session:
        output = _collect(session, job, fit)
        assert _download(session, fit["snapshot"]["inputs"]["train"][0]["asset"]) == train
        predictions = _rows(_download(session, output["predictions_csv"]))
        assert [(row["id"], float(row["y_pred"])) for row in predictions] == [("z", 2), ("a", 0)]
        assert all(math.isclose(float(r["proba_0"]) + float(r["proba_1"]), 1) for r in predictions)
        fitted = output["model_artifact"]
        original = hashlib.sha256(_download(session, fitted)).hexdigest()
        base = {
            "tool": edit["id"],
            "descriptor": edit["descriptor_fingerprint"],
            "inputs": {"model": [fitted["handle"]]},
        }
        # Even a valid uploaded CSV handle cannot substitute for an issued model.
        _deny(
            session,
            {**base, "inputs": {"model": [source]}, "settings": {"threshold": 0.5}},
            "retained_result_required",
        )
        for cutoff in (False, True, -0.1, 1.1):
            reject(session, {**base, "settings": {"threshold": cutoff}})
        for cutoff in (0, 1):
            session.request("validate", {**base, "settings": {"threshold": cutoff}})
        pending = []
        for label, threshold in ((0, 0.7), (2, 0.4), (1, 0.5)):
            reviewed = session.request(
                "review", {**base, "settings": {"positive_class": label, "threshold": threshold}}
            )
            pending.append((_submit(session, reviewed), reviewed, label, threshold))
        versions = set()
        digests = {original}
        for key, review, label, threshold in pending:
            result = _collect(session, key, review, failed=label == 1)
            if label == 1:
                continue
            model = result["model_artifact"]
            provenance = json.loads(_download(session, result["provenance"]))
            assert provenance["source_sha256"] == original
            assert provenance["sha256"] == hashlib.sha256(_download(session, model)).hexdigest()
            assert provenance["positive_class"] == label and provenance["classes"] == [0, 2]
            assert provenance["threshold"] == threshold and provenance["comparison"] == ">="
            versions.add(provenance["version"])
            digests.add(provenance["sha256"])
        assert len(versions) == 2 and len(digests) == 3
        assert hashlib.sha256(_download(session, fitted)).hexdigest() == original
        print("Verified ordered predictions, two derivative versions and one failed save.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        qualify(HostEnvironment(args.python, Path(root), args.digest))
