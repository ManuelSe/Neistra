# Issue 341 — Qualify SepTop RBFE editing and transformation review

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [341](https://github.com/ManuelSe/Neistra/issues/341), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Host scoped scientific editors and linked network results](issue-331-network-editors.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Exercise the SepTop editor with retained ligand sets and protocol-specific settings. Keep SepTop protocol identity through reload.

## Required verification

- [ ] Use this engine as a regression fixture for #331. Verify the same client path works from declared capabilities alone. Fix missing engine semantics in the producer and report the tested environment under #296.
- [ ] Reject unsaved or stale network changes. Verify exact bundle identity at submission.
- [ ] Link each transformation to the correct network edge and compare partial and complete diagnostics with producer output.

Use recorded producer evidence if unavailable and identify the live target as unverified.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify SepTop RBFE editing and transformation review`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [editor prerequisites](issue-331-network-editors.md). Release checks and closeout remain open.

The [installed editor probe](issue-331-network-editors.md) verified plan
publication and exact edge identity. Sampling and analysis remain open.

The [retained plan checks](issue-331-network-editors.md) subsequently
verified reuse and repeat changes through a fresh review. The live
sampling and scientific analysis checks remain open.
