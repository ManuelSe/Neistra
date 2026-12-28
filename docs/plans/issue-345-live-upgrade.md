# Issue 345 — Prove a running Neistra accepts an unknown tool and its upgrade without a release

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [345](https://github.com/ManuelSe/Neistra/issues/345), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Make this the integration acceptance test for #290, #306 and #296. Use the protocol scenarios in idorsia/caddforge-core#10 with a trusted disposable environment. Keep the same Neistra build, configuration, API process and open browser session throughout. Only the environment adapter may restart.

## Required verification

- [ ] Start without the fixture tool. Add a previously unseen plugin through an authorized environment update. Refresh the catalog without editing a tool list, rebuilding, reloading the page or restarting Neistra.
- [ ] Find the tool, assign ordered workspace inputs, inspect generated defaults, correct a validation error, run locally, follow logs and progress, inspect linked results and undo incorporation.
- [ ] Save a draft and leave a job active. Update the environment with a changed default, enum, optional role, new output and removed setting. Verify new forms and results, stale review rejection, explicit draft reconciliation and original environment pinning for the live job. Reopen historical results after the switch.
- [ ] Verify a missing required editor, unsupported protocol, broken plugin and ambiguous result identity have bounded, actionable outcomes. Other compatible tools remain usable. Test rollback.
- [ ] Automate in integration CI with lightweight installed fixtures. Record the unchanged client build, process identity, environment digests and protocol versions. No fixture names in production code.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-294-external-runs`
  after reconciling its base with released prerequisites.
- External run service, durable storage, project history and result views. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(external-runs): prove a running Neistra accepts an unknown tool and its upgrade without a release`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest tests/integration/test_job_lifecycle.py tests/integration/test_job_websocket.py tests/integration/test_archive_roundtrip.py` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Installed upgrade checkpoint

On Linux x86-64 and Python 3.12.16 the browser test started with no active
installation, selected the previously unknown sample distribution in Jobs
and uploaded a managed text document. The client rejected a fractional
integer. Resetting the override restored the producer default. The operator
advanced the private test catalog while the page, service process, build
and configuration stayed in place. Version 2 invalidated the old review.
The saved draft required acceptance and showed the new default, enum,
annotation input and extra output. After the run completed, restoring the
first installation flagged the removed field and retained the new download.
The test checks the browser navigation time throughout.

Supply a disposable offline catalog with the pinned Core wheel and its
dependencies. Use a fresh directory outside the application store and
repository. Build the sample from the pinned upstream conformance source
at 5ab08300e535e9a3b45d130c021a6a22d75847c7.

```bash
PYTHONPATH=.:apps/api/src:packages/neistra_core/src .venv/bin/python \
  tests/support/prepare_host_upgrade.py "$CATALOG" "$CORE_SOURCE" "$NEW_DIRECTORY"
NEISTRA_ENVIRONMENT_POLICY="$NEW_DIRECTORY" NEISTRA_UPGRADE_TEST="$NEW_DIRECTORY" \
  NEISTRA_MICROMAMBA="$MICROMAMBA" NEISTRA_E2E_DATA_DIR="$FRESH_STORE" \
  corepack pnpm exec playwright test tests/installed/host-upgrade.spec.ts \
    --config=playwright.host-upgrade.config.ts --workers=1 --trace off --project chromium
```

The E2E ports must be unused. These test keys are disposable. Version 1
wheel SHA-256 is d0deda57ad55d038b04a419dfbc13013b024123f62b8a54af4b0ea59b4665b58
and version 2 is fddf1da8ccb6756199af91d2dd4bd262d882227a0737edad9ec2015fe8808901.
The sample accepts a text file. The separate live molecular case in
`managed-host.spec.ts` covers ordered structures and undo. An active
job across a switch is covered by a simulated producer. Integrated CI,
published packages and live interrupted execution remain open.

### Repeatable installed test

The [manual CI runner](../../tests/support/host_upgrade_ci.md) passed on
Linux x86-64 with the pinned Core source and two approved 103-package
locks. It checked the API PID, v2 completion, downgrade and protocol 1.0.
Both a fresh manual run and the isolated CI recipe passed. No production
credentials, shared data or published-package assurance required for this test.

### Installed worker across a switch

The [CI runner](../../tests/support/host_upgrade_ci.md) now extends only
the v1 test sleep before packaging. The isolated Chromium run on client
2a9de3da observed RUNNING before and after the v2 switch. A separate
stale v1 review was rejected. The v2 result completed, then v1 finished
with the original effective count of one and exactly the uploaded bytes.
Both journals matched their respective environment digests. Rollback
restored v1 and the v2 extra download remained available. A single API
PID 1310664 and browser navigation were retained throughout. Protocol
1.0, 103 packages per version.

- v1 b3af662640ca1e9d086b2cace13521e0843ce46c086ee1a8176bc1d80f00c5e1
- v2 3828513d0cb952e4c2280d9ffc02939cbb5cced767cbfbc14bc049d28cb6b5a2

This supersedes the simulated overlap limitation above. The worker was
not interrupted. Published-package verification remains open.

### Ordered molecular extension in the same process

The next CI run also extended the sample v2 wheel in test code with an
optional ordered SDF binding, a copy output and an identity table. See
the [runner](../../tests/support/host_upgrade_ci.md) for both wheel hashes.
The production client at 334eab6f did not change. On one browser navigation
and API PID 1332580, assign two same-title entries in reverse order, check
both linked rows by entry ID, import both copies, undo once and retain
the download. Confirmed the same v1 overlap, stale review, v2 completion
and rollback checks as above. Environment digests were
f268b462e824c85fe16062f82a3022b3c85f845ed181b9756a15d355ec63b855
and 0579d6cde4d7c8a65dfb383fced6bd1496bfc149bba607a0e4ab56dcee962d64.
The original upstream sample remains available through the direct builder.
This test verifies binding and incorporation. PheSA remains the independent
alignment case.

A second pass replaced identical input molecules with two same-title
structures distinguished by a terminal O or N. The downloaded SDF
contained C,C,N then C,C,O, the requested reverse order. This also
checked payload order independently from the row-to-entry links. Protocol
1.0, one API PID 1335041, client 6f31d2c4. Fresh environment digests
b5ce9c2a8f85d40ea6a08e87efa3c43d21e6b358d49c9c0c5b2e00bfb547696d
and 9137856b6672032a68c26f14ca4f02b697006e3d3f75f6d0d54c390ed284d873.

The combined sequence and installed-tool client e3d255cc had one early
Chromium failure with no retained diagnostic. Two fresh runs passed with
API PIDs 1994420 and 1995739 respectively. The second used the updated
runner, which retains only test line numbers on failure. Both used
protocol 1.0 and the same two catalog hashes. The original failure cause
is unresolved. Repeat on the final release candidate.

The published Core 0.27.0 distribution supersedes the development pin for
new runs. The test module changed. Both extracted producer sources and
the two deterministic wheel hashes match the earlier fixture. Bootstrap
passed against two 112-package locks. Repeat the full live run with
the published wheel before release.

Client 936f1972 passed the full Chromium run with published Core 0.27.0
and the two pinned example producers. One API process (2829082) spanned
the live upgrade and rollback. The two environment digests were
`00bf9ce80a2b25fab7c95b586bb2cc5480a9fa5e096c283f1de3db482bd5a001`
and `1fce3009244b27405d7cbaa081cf52a7e308fd90b2445cd2b8e27d32857dc10b`.
