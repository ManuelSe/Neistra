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

### Managed qualification on the 0.58.1 candidate

The original profile failed Python dependency checks. A fresh Conda
solve pinned OpenFF Toolkit and Toolkit Base 0.19.0 build 1 and included
python-constraint 1.4.0. This retained the actual force field package
and passed pip check without modifying distribution metadata.
A 408-package offline catalog on Linux x86-64, Python 3.12, had SHA-256
`b34ba4c35d8b14bb7d877418052c061319a3c13512ff97c3297c1a44976a7d6e`.
The operator supplied this test catalog. It is outside the application.

OpenMM 8.4.0 plus GUI installed with 79 packages and no OpenFE module. Selecting
OpenFE 1.13.0 with FEP 0.12.0, GUI 0.12.0 and Core 0.27.0 installed all
408. Both selections passed dependency checks and reopening. Switching
back and forward succeeded. The same full package set also passed an
absolute protocol review with 144 fields, including rejection of invalid
temperature and schedule inputs. No dynamics, sampling, GPU, scheduler
or other operating system was qualified.

## Release verification

[PR #356](https://github.com/ManuelSe/Neistra/pull/356) shipped in
[v0.58.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.58.1). See the [verified issue reply](https://github.com/ManuelSe/Neistra/issues/304#issuecomment-8206963064)
and [public asset checks](../VERIFICATION.md#optional-engine-release).
This completes the managed installation checks for [#292](https://github.com/ManuelSe/Neistra/issues/292#issuecomment-8206966094).
The earlier metadata mismatch still applies to the original lock.

All seven specialist agents passed candidate `3871f4f7` against `86663da5`.
Architecture checked both catalog generations and registry recovery.
Scientific implementation verified installed records and package hashes.
Scientific theory checked protocol rejection and the limits of the evidence.
Interface design inspected locked dependency labels and wrapping. User
experience checked selection and restoration. Workflow reference checked
isolation and package naming. Performance measured a 7.77 ms median
catalog read for 408 packages over 15 warm reads. This is a local observation.
The receipt clarifies GUI inclusion and distinguishes the decision heading
from the earlier frame access decision. No executable code changed here.
