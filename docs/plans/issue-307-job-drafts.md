# Issue 307 — Add searchable Tools and Runs views with recoverable job drafts

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [307](https://github.com/ManuelSe/Neistra/issues/307), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Browse installed tools and generate settings with explicit input roles](issue-293-tool-setup.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #306, #298.

## Essential outcome

Build searchable Tools and Runs in Jobs, favorites, draft recovery, readiness and navigation from a run to a new draft. Use the shared movable panel for setup.

## Required verification

- [ ] Report discovery, setup, target readiness and result support separately. On environment changes, revalidate drafts using producer migration guidance, flag removed fields and changed defaults, retain explicit values and require renewed review. Keep historical runs readable.
- [ ] Filter by task, find favorites and see why a tool is unavailable. Reopen a draft without losing inputs or focus.
- [ ] Test navigation from completed runs, schema-version changes and panel closure while monitoring continues.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-293-tool-setup`
  after reconciling its base with released prerequisites.
- Host subprocess client, Jobs forms and immutable bindings. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(tool-setup): add searchable Tools and Runs views with recoverable job drafts`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k host_adapter` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Local checkpoint

Jobs opens Tools in the movable setup panel. Search, favorites and target checks use the negotiated catalog. The #345 browser run verified migration for added and removed fields, defaults and enum options. Drafts are per browser, project and tool. Metadata for producer-specific migration instructions was unavailable.

Integrated review, release and closeout are pending.
