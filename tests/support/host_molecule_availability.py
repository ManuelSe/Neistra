"""Verify missing-contract isolation on the pinned #324 and #326 producer wheels.

This negative check covers discovery only. When a producer adds a contract,
replace its expected exclusion with a live input and result qualification.
"""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from neistra_api.host_adapter import HostEnvironment, HostError, HostSession
from neistra_api.host_catalog import HostCatalogCache


def check_quarantine(environment: HostEnvironment) -> None:
    catalog = HostCatalogCache().discover(environment)
    expected = {
        "md/fix-structure": "caddforge-md",
        "md/minimize": "caddforge-md",
        "descriptors/ani-conformers": "caddforge-descriptors",
        "descriptors/ani-psa": "caddforge-descriptors",
        "descriptors/cluster-molecules": "caddforge-descriptors",
        "descriptors/dimorphite": "caddforge-descriptors",
    }
    for tool_id, distribution in expected.items():
        issues = [d for d in catalog.diagnostics if d.get("tool_id") == tool_id]
        assert len(issues) == 1, (tool_id, issues)
        assert issues[0]["code"] == "missing_contract", issues
        assert issues[0]["provider"]["distribution"] == distribution
        assert all(t["id"] != tool_id for t in catalog.tools)
        try:
            catalog.resolve(tool_id, catalog.digest, "0" * 64)
        except HostError as error:
            assert error.code == "unknown_or_quarantined_tool", error
        else:
            raise AssertionError(f"Unexpectedly resolved {tool_id}")
    # Another entry point from the same distribution remains usable.
    control = next(t for t in catalog.tools if t["id"] == "descriptors/phesa")
    assert (
        catalog.resolve(control["id"], catalog.digest, control["descriptor_fingerprint"]) == control
    )
    with HostSession(environment, timeout=60) as session:
        readiness = session.request("readiness", {"tool": control["id"], "target": "planning"})
        assert readiness["status"] == "ready", readiness
    print(
        json.dumps(
            {
                "environment": environment.digest,
                "protocol": catalog.protocol,
                "planning_control": control["id"],
                "missing_contract": [
                    d for d in catalog.diagnostics if d["code"] == "missing_contract"
                ],
            }
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("python", type=Path)
    parser.add_argument("digest")
    args = parser.parse_args()
    with TemporaryDirectory() as root:
        check_quarantine(HostEnvironment(args.python, Path(root), args.digest))
