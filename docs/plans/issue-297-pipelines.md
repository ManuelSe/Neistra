# Issue 297 — Build a visual pipeline editor with reusable scientific job stages

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [297](https://github.com/ManuelSe/Neistra/issues/297), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Compose and save validated sequences of scientific tools](issue-334-sequences.md), [Monitor durable pipeline parents and recover individual stages](issue-335-pipeline-runs.md), [Edit branching pipelines visually and share reusable templates](issue-336-branching.md).

## Essential outcome

Later milestone. Build a simple visual graph with connected typed ports and the same settings panels as individual jobs. Start with a saved sequence of ordinary tool stages.

## Required verification

- [ ] Populate ordinary stage choices from the same live catalog as #306. Preserve stage versions and reviewed bindings in templates and require revalidation on incompatible changes. Test a newly added stage without updating Neistra.
- [ ] Demonstrate a two-stage workflow with reviewed bindings and durable parent monitoring. Reuse profiles, results and provenance.
- [ ] Add templates and branching. Gate only advanced stage kinds on upstream engine support. Keep single-job delivery independent.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-297-pipelines`
  after reconciling its base with released prerequisites.
- Pipeline graph, staged execution and template editor. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(pipelines): build a visual pipeline editor with reusable scientific job stages`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k pipeline` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local evidence

Jobs opens a movable stage editor. One project draft, at most 32 ordinary
stages. Fixtures cover branching, cycles, removed stages, changed producers,
stale projects, compute hints, template placeholders and unsupported imports.
Chromium verified a real installed distribution tool, CSV binding, save,
reopen and template export without the filename. File annotations can be
reviewed on direct inputs. Do not link constrained inputs automatically.
Built-ins, scatter/reduce and execution remain unavailable. Upstream confirmed
that durable pipeline parent status, recovery and cancellation are outside
the current Host contract in idorsia/caddforge-core#3. Keep #335 open.
