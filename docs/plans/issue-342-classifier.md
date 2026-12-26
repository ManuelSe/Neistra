# Issue 342 — Qualify scoped interactive sessions with classifier exploration

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [342](https://github.com/ManuelSe/Neistra/issues/342), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Treat Explore Classifier as a personal interactive session with explicit lifecycle or the supported threshold-editing alternative. Preserve immutable source models.

## Required verification

- [ ] Negotiate interactive session support separately from batch execution. Use scoped assets and a generic lifecycle. Display an actionable unsupported state if neither provider capability is available.
- [ ] Expose availability and dependencies. Verify session cleanup on close and interruption.
- [ ] Save thresholds into a versioned derivative linked to the source. Test failed saves and concurrent edits.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify scoped interactive sessions with classifier exploration`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local status

See [installed evidence](issue-332-models.md). Readiness reports missing
streamlit.session.v1. The session is disabled and offers target diagnostics.
The installed finite threshold operation accepted an issued model, retained
the original and rejected an invalid class. This does not qualify interactive
launch, cleanup or recovery. No untrusted model uploads are supported.
