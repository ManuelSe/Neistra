"""Verify installed absolute protocol reviews without starting a calculation."""

import base64
import hashlib

from neistra_api.host_adapter import HostEnvironment, HostSession, Payload
from neistra_api.host_api import _tool
from neistra_api.host_settings import producer_review, reviewed_settings

from tests.support.host_network_qualification import _poses
from tests.support.host_qualification_run import main, reject


def qualify(env: HostEnvironment, tool: Payload) -> None:
    assert not any(_tool(tool)["blockers"].values())
    with HostSession(env, timeout=60) as host:

        def upload(content: bytes, suffix: str) -> list[str]:
            data = base64.b64encode(content).decode()
            return [
                host.request(
                    "upload",
                    dict(suffix=suffix, data=data, sha256=hashlib.sha256(content).hexdigest()),
                )["handle"]
            ]

        receptor = (
            b"ATOM      1  CA  ALA A   1      17.000  17.000 "
            b" 17.000  1.00  0.00           C  \nEND\n"
        )
        molecule, delimiter, _ = _poses().partition(b"$$$$\n")
        draft = dict(
            tool=tool["id"],
            descriptor=tool["descriptor_fingerprint"],
            inputs=dict(
                receptor=upload(receptor, ".pdb"), ligand=upload(molecule + delimiter, ".sdf")
            ),
            settings={"run_quickrun": False},
        )
        assert host.request("validate", draft)["valid"]
        snapshot = host.request("review", draft)["snapshot"]
        (provider,) = reviewed_settings(snapshot)
        summary, warnings = producer_review(snapshot)
        print(
            provider["engine_version"],
            len(provider["fields"]),
            len(provider["schedules"]),
            summary,
            warnings,
        )
        assert provider["engine_version"] == "1.13.0" and len(provider["schedules"]) == 2
        assert not any(w.get("blocking") for w in warnings)
        for path, value in (
            ("complex_lambda_settings.lambda_vdw", [0, 1]),
            ("thermo_settings.temperature", "2 nanosecond"),
        ):
            reject(
                host,
                {**draft, "settings": {"run_quickrun": False, "settings_overrides": {path: value}}},
            )
        print("Verified absolute review, temperature and schedule rejection")


if __name__ == "__main__":
    main(qualify, "fep/openfe-abfe")
