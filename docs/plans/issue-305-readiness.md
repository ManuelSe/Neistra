# Issue 305 — Show readiness and actionable dependency failures for each target

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [305](https://github.com/ManuelSe/Neistra/issues/305), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Probe individual tools on their actual execution targets. Disable unavailable combinations with actionable reasons. Distinguish setup host requirements from compute-only requirements. Probe failures must not hide unrelated tools.

## Required verification

- [ ] Consume target reports from idorsia/caddforge-core#6 through #306. Invalidate on environment or target changes. Keep package and engine probe logic in CADDForge.
- [ ] Check planning and execution targets separately. Disable only the affected tool and target with a remedy or administrator guidance.
- [ ] Test missing Java, wrong engine version, probe timeout and unknown node capability without running computation on a login node.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): show readiness and actionable dependency failures for each target`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Workspace API checkpoint

The tools route reads the active installation from the server registry. It
returns a browser projection of public descriptors, including only client-owned
editable settings, their reachable schema definitions, port declarations and
presentation groups. It omits process instructions and private host fields.
A failed provider leaves other tools available. A changed installation causes
fresh discovery. Readiness checks require both catalog and descriptor identity
and reject a changed active environment at response time.

Planning and local checks use fresh host reports. The workspace API never probes
an allocated target on the login node. It returns unknown with guidance until
worker evidence is available. Unavailable checks fail closed while preserving
the catalog. No management token is required to inspect tools or check readiness.

Focused Ruff formatting, Ruff lint and strict mypy passed for the router and
its tests. The command
`.venv/bin/uv run --frozen pytest tests/unit/jobs/test_environment_host_api.py tests/unit/jobs/test_host_adapter.py -q`
passed 22 cases. Eight router cases used simulated host responses including
missing Java, incompatible version, timeout, unknown capability, stale identity,
a switch during a probe, private metadata and unavailable configuration.
The other 14 cases exercised the subprocess adapter. This is server evidence.
Browser behavior, worker-side checks, full integration and review remain open.

## Optional workbench provider evidence

[Core #19](https://github.com/idorsia/caddforge-core/pull/19) at
`5ab08300e535e9a3b45d130c021a6a22d75847c7` adds `workbench_provider` to
the fingerprinted contract. The public tools route keeps this evidence separate
from the tool distribution. A null object means unreported, including hosts at
`75d89d980465cf98c33314b91497abd911c88113` and tools without an opt-in.

Only `absent` confirms a missing provider. `workspace_required`, `ambiguous`,
`invalid_metadata` and `discovery_failed` have no identified distribution.
`ready`, `load_failed`, `invalid_provider` and `description_failed` include
the provider distribution and version. Basic settings and operation blockers
remain those reported by the host. Invalid or contradictory evidence excludes
only the affected public descriptor.

The focused command above now passes 38 cases including 16 new simulated
provider cases. Ruff formatting, Ruff lint and strict mypy passed for the
router and its tests. This checks the response contracts for both revisions.
Live wheel qualification is tracked separately.

The Linux x86-64 installed run with Core at 5ab08300 reported
`caddforge-gui` 0.11.0 ready. It completed PheSA with four independently
imported entries and five verified downloads. No published release was used.
