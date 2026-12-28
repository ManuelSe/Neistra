# Issue 304 — Offer optional OpenMM and OpenFE installation with compatibility checks

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [304](https://github.com/ManuelSe/Neistra/issues/304), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #302.

## Essential outcome

Qualify optional OpenMM and OpenFE installations separately by operating system and Python version. Show dependency conflicts and allow separate profiles. Support admin-provided Java or other external engines. Recheck on demand.

## Required verification

- [ ] Obtain engine choices and compatibility constraints from the trusted release metadata and environment readiness contract. Use the named engines as qualification cases. Verify a new optional profile appears without editing Neistra.
- [ ] Let the user opt in separately and record tested Python and platform combinations. Avoid modifying the system Python.
- [ ] Test incompatible requirements, a failed optional download and externally provided Java becoming available after recheck.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): offer optional OpenMM and OpenFE installation with compatibility checks`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local evidence

Versioned catalog profiles expose editable package sets and tested Python
versions independently of compatibility. On Linux x86-64, 104 backend and
nine manager cases passed. Synthetic OpenMM, OpenFE and unknown profile
locks test optional staging, compatibility, failed offline acquisition and
recovery. Java readiness recheck uses a simulated producer. See [CPU minimization](issue-324-transformations.md) with OpenMM 8.4.0.

### Optional native profile

An isolated Linux x86-64 conda-forge prefix used Python 3.12.16, OpenFE
1.13.0, OpenMM 8.4.0 and AmberTools 24.8. Explicit lock SHA-256
`93dbace7069021732f685938f366ae90e13fad586d0d2a255944bb3b5b7d5e65`.
Installed the three pinned [Host wheels](issue-331-network-editors.md)
offline. All three FEP tools reported planning and local dependencies ready.
Allocated status remained unknown. The installed openff-forcefields
2026.11.0 distribution identifies itself to pip as openforcefields.
Consequently pip check reports an unsatisfied openff-toolkit requirement.
Keep managed installation and release metadata checks open. These probes
used an operator-built prefix. No GPU, simulation or other OS was tested.
