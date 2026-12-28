# Issue 321 — Submit, monitor and recover Slurm jobs on an existing cluster

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [321](https://github.com/ManuelSe/Neistra/issues/321), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Support direct Slurm execution, environment packs and saved compute profiles](issue-295-slurm.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #317, #319, #312.

## Essential outcome

Integrate Slurm submission, staging, monitoring, reconnect, cancellation, child tracking and results. Qualify with a simulated scheduler including scheduler outage, failed unpacking, stale checksums and worker restart.

## Required verification

- [ ] Capture resolved settings and scheduler identifiers. Reconcile with the CADDForge registry after restart without duplicate dispatch. Confirm descendants have stopped before showing cancellation as complete.
- [ ] Verify simulated allocation, pack unpacking, logs, result adoption, scheduler outage and cancellation races. Record cluster-specific limitations.

Live allocation is outside the gate by owner decision. Report site behavior as unverified.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-295-slurm`
  after reconciling its base with released prerequisites.
- Compute policies, packs, profiles and registry reconciliation. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(slurm): submit, monitor and recover Slurm jobs on an existing cluster`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k slurm` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Integration status

The [compute checks](issue-295-slurm.md) verify policy and simulated unpack.
Host submission only supports local work. Do not mark scheduler dispatch,
outage recovery or child cancellation complete. Live allocation is waived.
