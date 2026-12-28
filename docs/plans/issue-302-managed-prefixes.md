# Issue 302 — Manage versioned micromamba environments with rollback

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [302](https://github.com/ManuelSe/Neistra/issues/302), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #301.

## Essential outcome

Implement transactional environment creation, update, repair and removal. Prefer micromamba for managed environments. Support Conda-compatible prefixes from the outset for packable targets. Pin queued and running jobs. Test rollback, interruption and application upgrades.

## Required verification

- [ ] Stage a packable prefix outside replaceable releases, probe it and activate atomically. Preserve compatible existing Conda prefixes.
- [ ] Interrupt an update, restart, restore the prior version and verify that removal cannot invalidate queued jobs or retained results.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): manage versioned micromamba environments with rollback`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
