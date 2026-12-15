# Issue 211 — Collapsible viewer tools

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #211](https://github.com/ManuelSe/Neistra/issues/211) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## A3 — Essential outcome and acceptance

Prerequisite — Independent design, integrate after #210.

Group fit, center, orientation and representation under View, level and styling under Selection, editing, measurements, interactions and surfaces under Modeling. Inventory existing actions and shortcuts before moving them. Use compact icons, names, tooltips and active states. Collapse together to one reachable edge control. Restore in one action or with a documented shortcut outside text inputs. Persist preference locally with safe fallback.

Keep active operation, cancellation, errors and critical warnings available. Move focus to restore then back to the invoking group. Preserve camera, molecular data, selection and drafts without opening other panels. Check mouse, touch, keyboard, zoom, both themes, narrow and desktop screenshots, reload, overlap, reclaimed-space picking and cancellation while collapsed. No project schema change.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
corepack pnpm --dir apps/web test -- viewer-controls viewer-adapter
corepack pnpm exec playwright test tests/e2e/viewer-controls.spec.ts tests/e2e/viewer-theme.spec.ts tests/e2e/viewer-information-zoom.spec.ts tests/e2e/viewer-native-ui.spec.ts
```

Expected commit — `feat(viewer): group and collapse workspace tools`.

## Progress

C0 planned against `1f177d06`. Implementation and verification pending.
