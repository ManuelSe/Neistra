# Issue 337 — Qualify GNINA docking and score-only output

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [337](https://github.com/ManuelSe/Neistra/issues/337), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Build a shared pose browser with exact receptor state links](issue-325-poses.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Exercise the shared pose browser against a qualified GNINA executable. Keep scoring and docking modes distinct.

## Required verification

- [ ] Use this engine as a regression fixture for #325. Verify the same client path works from declared capabilities alone. Fix missing engine semantics in the producer and report the tested environment under #296.
- [ ] Test missing binaries and reviewed search inputs. Preserve separate score meanings and ranking directions.
- [ ] Verify an optional pose manifest, score-only success and exact multi-record SDF mapping.

Use recorded producer evidence if unavailable and identify the live target as unverified.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify GNINA docking and score-only output`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local qualification

Pinned docking 603388a1. See [shared evidence](issue-325-poses.md).

The installed GNINA adapter with a command fixture returned exact pose
records and a score-only row without a pose. No native engine run.
Release checks and publication remain open.
