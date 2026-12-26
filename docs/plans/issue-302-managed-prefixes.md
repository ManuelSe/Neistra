# Issue 302 — Manage versioned micromamba environments with rollback

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [302](https://github.com/ManuelSe/Neistra/issues/302), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #301.

## Essential outcome

Implement transactional environment creation, update, repair and removal. Prefer micromamba for managed environments. Support Conda-compatible prefixes from the outset for packable targets. Pin queued and running jobs. Test rollback, interruption and application upgrades.

## Required verification

- [ ] Stage a packable prefix outside replaceable releases, probe it and activate atomically. Preserve compatible existing Conda prefixes.
- [ ] Interrupt an update, restart, restore the prior version and verify that removal cannot invalidate queued jobs or retained results.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): manage versioned micromamba environments with rollback`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Transaction checkpoint

Use one private, operator-configured root per profile outside application
releases, trust files, projects and results. Restrict POSIX access to the
service user (0700) and configure equivalent Windows ACLs. Use a local
filesystem that supports exclusive file locks and atomic replacement. Only
authorized server operations may call the management methods after checking
current [operator policy](issue-301-package-trust.md).

Each install, update and repair creates a fresh installation identity by
hashing a random nonce and the catalog-bound selection. Keep that identity
distinct from artifact content hashes. Record the full selected package lock,
platform, Python target and Host API major. Build directly at
`<root>/<digest>/prefix` to keep embedded Conda paths stable. Only the
transaction sees that prefix until publication. Verify all local artifacts
in a private staging directory, build offline, discard staging, check Conda
metadata, run the required probe and recheck policy before switching the
active digest. Probe and verification callbacks must raise on failure.
Repair requires the same reviewed lock. Select a new lock explicitly for an
upgrade. Rollback re-probes a previously approved retained version against
the current target before switching.

`registry.json` schema 1 stores the active digest, versions, job pins and
one pending cleanup digest. A management lock serializes builds, rollback
and removal. A separate short write lock serializes atomic registry updates
so a build can coexist with job admission. Retry lock contention after
refreshing state. Pin the reviewed active digest before queue admission,
retain it through execution and release only after terminal reconciliation.
A repeated pin for the same job and digest is idempotent. An active version
can be removed only when unpinned, leaving the profile inactive. Retired
prefixes cannot be selected while awaiting collection.

On startup call `recover()`. The next management operation also collects
an interrupted build or retirement. A failure after atomic replacement can
leave the new state committed. Read the registry before retrying. Unknown
schema versions and invalid references fail closed. Restore the complete
matching profile backup if damaged. Keep old versions for rollback until
explicitly retired.

Adoption requires a separately configured immutable external prefix, a
read-only verifier for all expected packages and a successful probe.
The operator owns its availability and immutability while referenced.
Removal forgets only the registration. A changed configured path cannot
resolve an existing registration. The manager never repairs an external
prefix in place.

## Verification

Focused Ruff check and format check and strict mypy passed on
`managed_environments.py` and `test_managed_environments.py`.
`.venv/bin/uv run pytest -q tests/integration/test_{managed_environments,environment_builder}.py tests/security/test_environment_policy.py -k environment`
passed 60 cases. A real offline micromamba build used a synthetic Conda
package to exercise activation, repair, rollback and removal. A spawned
process exited during probing and restart recovered the prior activation
and pin. Other cases covered interrupted removal, failed registry publication,
changed policy, concurrent job admission, incompatible registry versions,
corrupt links, independent retained files and read-only external registration.

Live scientific qualification, packing and unpacking, HTTP admission, real
queue integration, application upgrade qualification and release review
remain pending. The synthetic package checks the installation lifecycle
only.
