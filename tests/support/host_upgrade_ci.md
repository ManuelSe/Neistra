# Manual installed-plugin CI check

Use a trusted disposable Linux x86-64 runner with loopback and an executable
`/tmp` large enough for the staged lock, two installations and their caches.
Disable external networking. Start with a clean Git checkout, Python 3.12
in `.venv` provisioned from the project lock, Node and cached Corepack pnpm
from `package.json`, dependencies installed from `pnpm-lock.yaml`, the matching
Playwright Chromium and its system libraries, curl and Git.

Provide three absolute paths on that runner. Never give this job production
credentials or a production data directory.

- `CATALOG` holds an approved offline `policy.json`, `catalog.json` and
  `artifacts/` with the published Core 0.27.0 wheel and its locked Linux Python 3.12
  environment, including Conda Python and pip. Use operator-owned files
  without redirects or group or world write permissions.
- `CORE_SOURCE` is the local Core conformance checkout at
  `5cb1e672b5e8944c1379784dc66314a1f1210a7a`, matching the locked wheel.
- `MICROMAMBA` is the approved local micromamba executable.

Invoke this step from the repository root. Allow at least 12 minutes for
startup, the 10-minute browser test and cleanup.

```bash
PYTHONPATH=.:apps/api/src:packages/neistra_core/src \
  .venv/bin/python -m tests.support.run_host_upgrade \
  --catalog "$CATALOG" --core-source "$CORE_SOURCE" --micromamba "$MICROMAMBA"
```

Append `--check-only` for an offline bootstrap check. It stages and verifies
the locked artifacts, builds and checks both fixture wheels and resolves
both selections. It skips installation, server startup and browser testing.

The full step uses an ephemeral operator key and store, unused loopback
ports and one Chromium worker. It rejects server reuse, skipped tests,
repeated API launches, missing completions and missing rollback. For
this runner only, the verified v1 fixture's half-second sleep becomes
120 seconds before packaging (wheel SHA-256
a261349e70f848daaa4405b74ec6df3b8583556d99f795eaa526b3783ff1b4e4).
For v2 the runner adds an optional ordered SDF role with a byte-copy
workflow and an identity manifest to the upstream test producer. The
extended v2 SHA-256 is
9bf5a768b2ad09116a5b0181477ebd53fbea7c7f62f0ab716f00220d181296a1.
The browser reverses two identically named entries, checks the ordered
source links, imports both copies, undoes once and checks the download.
The browser observes RUNNING on both sides of the switch and verifies
the original environment, copy count and exact downloaded bytes. The
script independently checks one completed run per installation. If the
upgrade takes longer than the delay, the overlap check fails. The direct
fixture builder without this runner still produces the upstream sample.

Keep the console summary with the checkout, Core revision, catalog digests,
API PID, protocol and environment digests. The browser test checks page
continuity. Raw reports may contain the temporary key and are discarded
with the private staging directory. On failure, check the bootstrap first
and reproduce the browser test in a trusted disposable environment.
No job runs automatically.

On failure the runner reports only line numbers matching test stack
frames. If the report is missing or contains no matching frame, check
the local test server and launch prerequisites. Do not upload the raw
JSON or enable recording.

Other installed checks live in `tests/installed`. Use
`corepack pnpm exec playwright test --config=playwright.installed.config.ts --list`
to inspect the inventory. Select the specific file or case for the provisioned
disposable environment. These checks need their own stores, policies and engine
fixtures. A skipped case gives no qualification evidence. The standard browser
suite exercises unconfigured operation on both desktop and mobile.
