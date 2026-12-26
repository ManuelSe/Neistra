# Issue 309 — Assign references, candidates and other input roles explicitly

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [309](https://github.com/ManuelSe/Neistra/issues/309), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Browse installed tools and generate settings with explicit input roles](issue-293-tool-setup.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Build a reusable role picker with explicit assignment, cardinality, compatible sources and frozen bindings. Allow a pinned reference as a visible suggestion. Selecting rows alone must never replace a committed role. Distinguish atom selections, entry rows, included structures and groups.

## Required verification

- [ ] Derive roles, ordering, multiplicity, grouping and alternatives from idorsia/caddforge-core#5. Exercise equivalent bindings under different tool IDs. Block ambiguous assignments instead of inferring roles from field names.
- [ ] Support assign, add, replace, remove, clear and compatible 3D picking. Show counts and enforce overlap rules per tool.
- [ ] Assign a reference then add candidates by group. Changing selection or visibility must leave assigned roles intact. Check duplicate names and keyboard operation.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-293-tool-setup`
  after reconciling its base with released prerequisites.
- Host subprocess client, Jobs forms and immutable bindings. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(tool-setup): assign references, candidates and other input roles explicitly`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k host_adapter` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

Explicit assignment supports ordered whole static structures, selected rows, whole entries from atom selections, groups, pinned references, inline values and managed files. The live browser selected four duplicate-title entries individually. Unsupported pairing, selectors and constraints still block use.

Integrated review, release and closeout are pending.
