# Issue 301 — Define authorized installation and a verified scientific package catalog

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [301](https://github.com/ManuelSe/Neistra/issues/301), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

Define local management authorization, administrator policy, reviewed package catalog, compatibility locks, integrity checks and independent storage. Existing LAN access alone cannot authorize installation or scheduler use.

## Required verification

- [ ] Keep reviewed package sources and integrity policy independent of the Neistra binary. Consume updateable verified release metadata. Allow compatible tools within approved environments to appear without editing a per-tool allowlist. Test trusted updates and rejection of tampered metadata.
- [ ] Document the explicit extension of D-009 for both local and personal remote instances. Keep ordinary LAN access outside management authority.
- [ ] Reject unknown package IDs, arbitrary URLs, executable commands, untrusted paths and hash mismatches on the server.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): define authorized installation and a verified scientific package catalog`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
