# Issue 310 — Bind reviewed molecular snapshots and managed nonstructural inputs

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [310](https://github.com/ManuelSe/Neistra/issues/310), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Browse installed tools and generate settings with explicit input roles](issue-293-tool-setup.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #309.

## Essential outcome

Add immutable snapshots for ordered molecular inputs, managed uploads, table exports, prior artifacts and trajectories. Handle file-only jobs. Test structure loss warnings, duplicate names, nested selectors, stale inputs and atom mapping.

## Required verification

- [ ] Export current edits while preserving original uploads, source hashes, roles, record order, charge, stereochemistry, coordinates and atom mapping. Surface conversion loss before dispatch.
- [ ] Reject stale revisions and unresolved file mappings. Permit zero entries only for compatible tools. Restore file, trajectory and previous-result bindings after reload.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-293-tool-setup`
  after reconciling its base with released prerequisites.
- Host subprocess client, Jobs forms and immutable bindings. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(tool-setup): bind reviewed molecular snapshots and managed nonstructural inputs`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k host_adapter` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

The integration cases exercise current single-conformer SDF export and readback, hashes, atom order, stereo warnings, stale revisions and chunked managed files. A zero-structure workspace ran the installed text fixture. Trajectory, table export and reusable result sources remain open.

Integrated review, release and closeout are pending.
