# Issue 292 — Manage scientific plugins and isolated environments from Neistra

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [292](https://github.com/ManuelSe/Neistra/issues/292), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Define authorized installation and a verified scientific package catalog](issue-301-package-trust.md), [Manage versioned micromamba environments with rollback](issue-302-managed-prefixes.md), [Install, repair and remove individual plugins from Jobs](issue-303-plugin-manager.md), [Offer optional OpenMM and OpenFE installation with compatibility checks](issue-304-optional-engines.md), [Show readiness and actionable dependency failures for each target](issue-305-readiness.md).

## Essential outcome

Allow individual CADDForge installations and optional engines without changing the application runtime. Use personal instances and explicit management authority.

## Required verification

- [ ] Verify fresh installs, repairs and upgrades with locked dependencies. Preserve active jobs and project artifacts.
- [ ] Exercise partial tool availability, administrator-managed dependencies and packable micromamba environments.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-292-environments`
  after reconciling its base with released prerequisites.
- Management policy, environment transactions and Jobs administration. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(environments): manage scientific plugins and isolated environments from Neistra`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k environment` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.
