"""Installed numeric ML checks. Keep models opaque and reuse only issued handles."""

import argparse
import hashlib
import json
import math
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_api import _tool
from neistra_api.host_catalog import HostCatalogCache

from tests.support.host_classifier_qualification import _deny, _submit
from tests.support.host_qualification_run import _download, reject
from tests.support.host_table_qualification import _asset, _rows


def _draft(tool: Payload, bindings: dict[str, str], settings: Payload) -> Payload:
    return {
        "tool": tool["id"],
        "descriptor": tool["descriptor_fingerprint"],
        "inputs": {k: [v] for k, v in bindings.items()},
        "settings": settings,
    }


def _run(host: HostSession, draft: Payload) -> Payload:
    review = host.request("review", draft)
    for port, handles in draft["inputs"].items():
        assert [i["asset"]["handle"] for i in review["snapshot"]["inputs"][port]] == handles
    job = _submit(host, review)
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        state = host.request("status", {"job": job})["status"]
        if state not in {"PENDING", "RUNNING"}:
            break
        time.sleep(0.5)
    else:
        host.request("cancel", {"job": job})
        raise TimeoutError(job)
    assert state == "COMPLETED", (draft["tool"], state)
    page = host.request("results", {"job": job})
    assert page["snapshot"] == review["snapshot"] and len(page["rows"]) == page["total"]
    files = {row["name"]: row["asset"] for row in page["rows"] if row.get("available")}
    for name, asset in files.items():
        if "producer" in asset:
            origin = asset["producer"]
            assert origin["job"] == job and origin["tool"] == draft["tool"]
            assert origin["result_path_key"] == name and origin["sha256"] == asset["sha256"]
    return files


def _projection(host: HostSession, tool: Payload) -> None:
    # Four complete centered rows give orthogonal columns with squared norms 18 and 2.
    data = _asset(host, b"code,x,z\n001,3,0\n002,,6\n003,-3,0\n004,0,1\n005,0,-1\n")
    settings = {
        "id_column": "code",
        "feature_columns": ["x", "z"],
        "n_components": 1,
        "standardize": False,
    }
    files = _run(host, _draft(tool, {"data": data}, settings))
    rows = _rows(_download(host, files["scores_csv"]))
    assert [(r["id"], r["source_row"]) for r in rows] == [
        ("001", "1"),
        ("003", "3"),
        ("004", "4"),
        ("005", "5"),
    ]
    summary = json.loads(_download(host, files["pca_summary"]))
    (ratio,) = summary["explained_variance_ratio"]
    assert math.isclose(ratio, 0.9, rel_tol=1e-10)
    print("PCA variance ratio", ratio)


def _training(host: HostSession, tools: dict[str, Payload]) -> None:
    original = b"code,x,y\n001,1,2\n002,2,4\n003,3,6\n004,4,8\n"
    train = _asset(host, original)
    test = _asset(host, b"x,code,y\n3,003,6\n1,001,2\n")
    unseen = _asset(host, b"code,x\n001,1\n003,3\n")
    settings = {"id_column": "code", "feature_columns": ["x"], "target_column": "y"}
    # At a sole training point k(x,x)=1 and noise variance=1/4.
    # Posterior mean=2/(1+1/4), latent variance=1-1/(1+1/4).
    single = _asset(host, b"code,x,y\n001,1,2\n")
    fit = _run(
        host,
        _draft(
            tools["ml/simple-gp"], {"train": single}, {**settings, "kernel": "rbf", "noise": 0.25}
        ),
    )
    (reference,) = _rows(_download(host, fit["predictions_csv"]))
    for field, value in (("gp_mean", 1.6), ("gp_variance", 0.2), ("gp_observation_variance", 0.45)):
        assert math.isclose(float(reference[field]), value, abs_tol=1e-7)
    for name, options in (
        ("ml/model-zoo", {"model_name": "ridge"}),
        ("ml/simple-gp", {"kernel": "rbf"}),
        ("ml/model-factory", {"model_names": ["ridge"], "task": "regression"}),
    ):
        tool = tools[name]
        factory = name == "ml/model-factory"
        training = {"train": train, "test": test}
        reject(host, _draft(tool, training, {**settings, **options, "feature_columns": ["absent"]}))
        files = _run(host, _draft(tool, training, {**settings, **options}))
        model = files["ridge_model" if factory else "model_artifact"]
        card = json.loads(_download(host, files["ridge_card" if factory else "model_card"]))
        assert card["sha256"] == model["sha256"] and card["feature_columns"] == ["x"]
        assert hashlib.sha256(_download(host, model)).hexdigest() == card["sha256"]
        rows = _rows(_download(host, files["ridge_predictions" if factory else "predictions_csv"]))
        assert [r["id"] for r in rows] == ["003", "001"]
        expected = {r["id"]: float(r["y_pred"]) for r in rows}
        if name != "ml/simple-gp":
            # Standardized x, four samples and unit ridge penalty shrink slope by 4/5.
            assert math.isclose(expected["003"], 5.8, abs_tol=1e-8)
            assert math.isclose(expected["001"], 2.6, abs_tol=1e-8)
        predictor = tools["ml/model-zoo"] if factory else tool
        predict = {**settings, "mode": "predict"}
        _deny(
            host,
            _draft(predictor, {"model": train, "test": unseen}, predict),
            "retained_result_required",
        )
        output = _run(host, _draft(predictor, {"model": model["handle"], "test": unseen}, predict))
        assert "model_artifact" not in output
        reused = json.loads(_download(host, output["model_card"]))
        assert reused["sha256"] == model["sha256"] and reused["feature_columns"] == ["x"]
        actual = _rows(_download(host, output["predictions_csv"]))
        assert [r["id"] for r in actual] == ["001", "003"]
        for row in actual:
            value = float(row["y_pred"])
            assert math.isfinite(value)
            assert math.isclose(value, expected[row["id"]], rel_tol=1e-8, abs_tol=1e-10)
        print(name, "verified predictions by ID", expected)
    assert (
        _download(
            host,
            {
                "handle": train,
                "size": len(original),
                "sha256": hashlib.sha256(original).hexdigest(),
            },
        )
        == original
    )


def qualify(environment: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(environment)
    tools = {t["id"]: t for t in catalog.tools}
    print(environment.digest, catalog.protocol, tools["ml/pca"]["provider"])
    print([d for d in catalog.diagnostics if str(d.get("tool_id")).startswith("ml/")])
    for name in ("ml/pca", "ml/simple-gp", "ml/model-zoo", "ml/model-factory"):
        tool = tools[name]
        assert not any(tool["blockers"].values())
        public = _tool(tool)
        field = public["schema"]["properties"]["feature_columns"]["x-caddforge-column"]
        assert field["ports"] == (["data"] if name == "ml/pca" else ["train", "test"])
    with HostSession(environment, timeout=60) as host:
        _projection(host, tools["ml/pca"])
        _training(host, tools)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        qualify(HostEnvironment(args.python, Path(root), args.digest))
