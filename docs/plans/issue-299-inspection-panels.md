# Issue 299 — Migrate styling, surfaces and inspection tools to movable panels

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [299](https://github.com/ManuelSe/Neistra/issues/299), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Make workspace tool panels movable and consistent across Neistra](issue-291-workspace-panels.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #298.

## Essential outcome

Migrate styling, surfaces, interactions and information tools. Preserve picking, live previews and shortcuts. Audit every tool launch route and list exceptions explicitly.

## Required verification

- [ ] Inventory all floating inspection tools and verify that each uses the shared shell or document a genuine modal exception.
- [ ] Move an open panel during a surface preview and while picking. Check light and dark themes, focus and cancellation.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): migrate styling, surfaces and inspection tools to movable panels`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web test -- workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
