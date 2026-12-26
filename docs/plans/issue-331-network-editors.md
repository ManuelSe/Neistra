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
lost acknowledgement, reservation and competing admissions. Real network
editors and scientific result associations remain pending idorsia/caddforge-fep#4.
