# Issue 330 — Qualify structured protocol settings and uncertainty-bearing results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [330](https://github.com/ManuelSe/Neistra/issues/330), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

ABFE structured settings, protocol validation and uncertainty-aware results.

## Required verification

- [ ] Request versioned settings and review from the producer. Render values, units and uncertainty from typed results. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Validate protein and ligand preparation, versioned protocol choices and coupled lambda schedules before submission.
- [ ] Compare complete and failed repeats with reference results. Preserve units, uncertainty, leg diagnostics, plots and matrices.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify structured protocol settings and uncertainty-bearing results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local checks

The static provider fixture accepted 129 settings with the supported
composite units. Checked coupled schedule rejection and versioned settings.
No live protocol, preparation or scientific uncertainty assessment has run.
Await the producer result contracts in idorsia/caddforge-fep#6.
