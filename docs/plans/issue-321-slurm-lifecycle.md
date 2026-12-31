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

The local checkpoint on `feat/issue-295-slurm` builds on `ea8ef003`.
The Core 0.28.0 wheel from `040ad69e520467031789d1b629f21405bce3b36b`
had SHA-256 `7b34d30b2b191c19f42f6eb367be5af282d77e63fc9ebab3770a95fa16a2c8f7`.
On Linux x86-64 Python 3.12, the upstream scheduler module passed ten
tests. The Neistra API exercise used a simulated scheduler, a fixture
installation registry, administrator archive with a forwarding interpreter
and the installed echo producer. A dropped reply and outage left work
pending. Reopening the API recovered scheduler ID 10000 with one submission.
Two workers returned the original five bytes. Cache observations were
installed then reused. Cancellation of job 10002 reached terminal state.
The registered pack stayed pinned until each job ended.

Focused tests covered operator denial, stale review, unsupported capability,
pack identity, journal recovery, paged child state and cancellation races.
The browser harness used simulated responses at widths 340 and 640,
including keyboard access, 72 children and cancellation focus return.
The existing application has no project deletion operation. Switching
projects or closing a view does not cancel a run. No real allocation,
production worker pack or published release was verified in this check.
