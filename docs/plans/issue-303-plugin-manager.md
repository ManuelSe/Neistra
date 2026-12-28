# Issue 303 — Install, repair and remove individual plugins from Jobs

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [303](https://github.com/ManuelSe/Neistra/issues/303), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #302.

## Essential outcome

Add Manage plugins with transitive dependencies, optional engine selection, size estimates, install progress and failure recovery. Core is required. Install GUI services when needed. Distinguish installation from readiness.

## Required verification

- [ ] Refresh the live catalog after successful changes and rollback through #306. Keep updates to approved environments independent of Neistra releases. Verify previously unknown compatible entries appear without application restart.
- [ ] Install one plugin without the umbrella bundle. Show required Core, optional GUI extras, dependency choices and MD transitive dependencies before confirmation.
- [ ] Verify progress, failure recovery and the difference between installed and runnable tools after an update.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): install, repair and remove individual plugins from Jobs`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local integration evidence

Jobs exposes Manage plugins through a separate operator key. The API verifies
same origin, actual peer, transport, permission and catalog pin. A successful
change invalidates discovery. Progress identifies the current transaction.
Only approved cached packages can be selected. A Conda dependency can use
a conda- prefix to disambiguate a Python distribution with the same name.

The disposable Linux x86-64 browser test in tests/installed/managed-host.spec.ts
used Python 3.12.16, micromamba 2.9.0 and the #306 pinned wheels. It selected
Descriptors and GUI services and verified PheSA discovery through the same API.
Run with a disposable store, operator policy, NEISTRA_TEST_OPERATOR_KEY pointing
to a temporary key file and Playwright tracing off. Never use production keys.
Upgrade, rollback and published builds remain to qualify.
