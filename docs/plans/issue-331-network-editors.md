# Issue 331 — Host scoped scientific editors and linked network results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [331](https://github.com/ManuelSe/Neistra/issues/331), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — idorsia/caddforge-fep#4. Required children — [Qualify Hybrid RBFE planning and reviewed network reuse](issue-340-hybrid-rbfe.md), [Qualify SepTop RBFE editing and transformation review](issue-341-septop.md).

## Essential outcome

Hybrid RBFE and SepTop editor handoff, retained bundles, child diagnostics and network results. Require editor save or explicit cancel before submission.

## Required verification

- [ ] Negotiate editor versions and isolate the producer-supplied UI through idorsia/caddforge-gui#4. Exercise a compatible editor upgrade and a missing mandatory editor. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Hand off prepared receptor and aligned, stereo-defined ligands through scoped assets. Validate network identity and retain the exact reviewed bundle. Only Neistra submits.
- [ ] Test both editors for unsaved changes, cancel, reopen and stale hashes. Show transformation status, failed legs, estimates and uncertainty without treating partial networks as complete.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): host scoped scientific editors and linked network results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Synthetic editor handoff

On Linux x86-64 and Python 3.12.16 with Core 7d83e39f and GUI 9faff287,
tests/support/host_editor_fixture.py built an installed editor from the pinned
upstream handoff test. Chromium verified parent DOM isolation, rejected save,
dirty resume, reload, explicit save and review, and cancellation. No submission
was made in the browser. Simulated producer tests exercised stale hashes,
lost acknowledgement, reservation and competing admissions. The producer subsequently delivered planning via
[idorsia/caddforge-fep#4](https://github.com/idorsia/caddforge-fep/issues/4).

## Installed network editors

On the [native profile](issue-304-optional-engines.md) use Host 1.0 with these
source revisions and corresponding wheel SHA-256 values.

| Distribution | Source | Wheel |
| --- | --- | --- |
| Core 0.26.1 | `04a99bb06a821a7f0c336ccdba1cc0d56c29ccdf` | `2ee196bef597aff3af0695a93b5eb36649ee9c1eef2a98610091a0c0a5563c01` |
| GUI 0.11.0 | `6b2224339c204c55fe9754944ab2e9242fb4d5e1` | `19ab8565b14e35a12ee7ab18bb1fa0f85414195e728dab4a8c6588dff29868bf` |
| FEP 0.11.0 | `6b82670e5cb641b6788c7dbf8bf7a5bdaf18639f` | `5e1ac44ded889e8e875f909338cf77f8d52f9321444cac6da9f7f080bdbda992` |

Run `python -m tests.support.host_network_qualification PYTHON DIGEST` from
the Neistra test environment with the repository and pytest source paths
on PYTHONPATH. The fixture injects the isolated installation into Neistra's
review API, then submits the saved receipt directly through the Host.
For each planner it supplies one synthetic PDB and two aligned SDF ligands,
checks both input hashes, rejects an empty selection, resumes dirty state,
saves one edge, rejects a stale revision and verifies the exact published
ZIP digest, ligand IDs and edge ID. No simulation was requested. Retained
reuse, failed legs, estimates and uncertainty remain open.

The two Chromium cases in `tests/installed/network-host.spec.ts` passed using
the same injected prefix. Set NEISTRA_NETWORK_TEST_SDF to an absolute
two-ligand SDF path from the probe for a configured instance. Both rendered
two molecular diagrams, recovered an unchecked edge, saved the restored
edge, reached confirmation and discarded the draft. The browser did not
submit. The Host regression subset passed 291 cases.

### Retained plans with separate settings

Using the [updated builds](issue-330-protocols.md), both Chromium cases
passed again. The API probe published each plan, rejected an upload in
the retained role, bound the issued network to a frozen editor and
verified its SHA-256 and selected edge. After discarding that editor a
fresh session used the previous settings receipt and reviewed two repeats.
Hybrid returned 59 controls and SepTop 168 with two schedules. An earlier
Hybrid revision lacked a settings schema version. It failed closed and
the producer fixed the omission. No sampling was submitted.
