# Issue 301 — Define authorized installation and a verified scientific package catalog

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [301](https://github.com/ManuelSe/Neistra/issues/301), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Define local management authorization, administrator policy, reviewed package catalog, compatibility locks, integrity checks and independent storage. Existing LAN access alone cannot authorize installation or scheduler use.

## Required verification

- [ ] Keep reviewed package sources and integrity policy independent of the Neistra binary. Consume updateable verified release metadata. Allow compatible tools within approved environments to appear without editing a per-tool allowlist. Test trusted updates and rejection of tampered metadata.
- [ ] Document the explicit extension of D-009 for both local and personal remote instances. Keep ordinary LAN access outside management authority.
- [ ] Reject unknown package IDs, arbitrary URLs, executable commands, untrusted paths and hash mismatches on the server.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): define authorized installation and a verified scientific package catalog`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Policy checkpoint

This extends D-009 and D-036 for a single operator-approved host adapter.
Existing built-in plugins retain their startup allowlist. Only the operator
grants package management on a personal instance. The adapter may discover
compatible tools in an approved prefix without a tool-name allowlist. The
browser cannot provide code, sources, executables, environment paths or
installer arguments. Management confers no scheduling rights.

### Operator configuration

The API integration supplies an absolute, operator-controlled directory outside
the checkout, replaceable releases, project storage, uploaded files and
environment transactions. Keep its parent chain protected against replacement.
Use private directories (0700) and files (0600) on POSIX. The reader checks
root or effective-user ownership and rejects group or other write permission.
On Windows restrict access through administrator-managed ACLs. Keep the
policy and token out of project archives, browser storage, URLs and logs.

- `policy.json` has integer `schema_version` 1, `mode` (`disabled`, `local` or
  `personal_remote`), `permissions` (defaults to empty, supports `manage` and
  `schedule` independently), `token_sha256` and `catalog_sha256`. Both hashes are
  64 lowercase hexadecimal characters. Generate a separate 32-byte random
  operator token encoded as lowercase hex. Hash the ASCII token without a
  newline. Never reuse LAN credentials. Missing or invalid policy must deny
  privileged operations.
- Load the current policy for every privileged operation. Require explicit
  proof even on loopback. Local mode requires a loopback peer. Personal remote
  mode requires HTTPS. Derive the peer and transport from the trusted server
  connection. Reject untrusted forwarding, cross-origin requests and duplicate
  credentials at the HTTP boundary. Use a private personal deployment.
- `catalog.json` is an offline operator-reviewed lock. Pin the SHA-256 of the
  exact bytes in the independent policy after verifying provenance. Stage all
  artifacts under `artifacts/` before replacing the catalog and policy files
  atomically one at a time. An intermediate mismatch blocks selection. Re-read
  both files on refresh and confirmation. Require the client to review a new
  digest after any change. The operator can restore the previous reviewed pair.

### Release lock assumptions

[Upstream metadata](https://github.com/idorsia/caddforge-bundle/issues/1)
remains open. The provisional local format holds one platform lock per catalog
with integer `schema_version` 1, Conda `platform` such as `linux-64`, inclusive
integer Host API major versions `host_api_min` and `host_api_max`, and
`packages`. The operator approves the complete dependency graph and its
compatibility. Check actual installation and protocol readiness separately.

Each package records a unique normalized `package_id`, exact `version`,
`kind` (core, plugin, gui, engine or dependency), `revision` (40 lowercase
hex digits, required for Core, GUI and plugins), `artifact_type` (wheel or
conda), plain `filename`, byte `size`, `sha256`, inclusive `python_min` and
`python_max` such as `3.12`, and `qualification` (tested or unknown). Optional
`requires` and `conflicts` refer to locked IDs. Express GUI and engine options
as packages with their dependency closure. Use separate catalogs for
incompatible locks. Qualification is evidence, separate from eligibility.

Pass only `package_ids` and `catalog_sha256` from the browser to selection.
Supply the actual target platform, Python major.minor and supported Host API
major server-side. Selection adds the single required Core and all transitive
dependencies. The transaction must consume only the verified copies in its
private staging directory after every copy succeeds. Disable network resolution
and automatic dependency fetching. The operator owns release review and pin
rotation. No upstream signature service or remote fetching is assumed.

### Verification

`apps/api/src/neistra_api/environment_policy.py` and
`tests/security/test_environment_policy.py` passed focused Ruff check and
format check, strict mypy and
`.venv/bin/uv run pytest -q tests/security/test_environment_policy.py -k environment`
(45 passed). Tests use synthetic files in isolated temporary directories.
HTTP admission and transaction integration, producer qualification, full
review and release remain pending.
