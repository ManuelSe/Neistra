# Issue 300 — Migrate molecular editing, minimization and job setup panels

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [300](https://github.com/ManuelSe/Neistra/issues/300), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Make workspace tool panels movable and consistent across Neistra](issue-291-workspace-panels.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
Native prerequisites at intake — #298.

## Essential outcome

Migrate editing, ligand and protein tools, minimization and job setup. Cover future alignment panels with the same shell. Preserve draft, preview, cancel and undo semantics. Keep navigation panes docked and true blocking dialogs modal. Test all supported browsers, themes, keyboard-only operation and simultaneous panels.

## Required verification

- [ ] Exercise ligand and protein edits with draft state and selections intact while moving panels. Check undo after applying changes.
- [ ] Verify keyboard focus returns to the launcher and that overlapping panels never intercept hidden controls.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): migrate molecular editing, minimization and job setup panels`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web exec vitest run workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

## Launch route audit

| Route | Placement and ownership |
| --- | --- |
| Viewer → Edit | The custom portal keeps its persistent target, pending status and Close action. Atom, bond, fragment and residue tasks share the same placement. |
| Edit → More editing tools → Molecule or Protein | These are nested tasks inside Edit. The same heading remains available while each draft stays in its original owner. |
| Edit → Inspect placement | A compact action strip replaces the full editor to expose the proposed geometry. Placement tools or Details restores the movable editor and its preview. The strip keeps the readiness row and immediate Apply and Cancel actions at the viewer edge. |
| Transform selection, or Edit → Geometry → Move | Primary transform actions remain in the viewer toolbar. More movement tools and Movement help have individual floating panels. Moving either must leave the coordinate proposal untouched. |
| Minimize selection and Edit → Geometry → Quick or Advanced | Setup, running work, retained proposals and recovery use the same modeless panel. Ctrl+M retains its direct execution behavior. |
| Align, Quick Align and Protein Alignment | The result and advanced form share one movable complementary region. Initial Tab still reaches Reference. |
| Alignment options → Ligand Superposition | A separate movable complementary region keeps the active pick lease. Escape dismisses placement controls before ending a pick. |
| Top bar → Jobs and Jobs → New | Desktop and compact routes use the Run job panel. Keep the monitor in the lower pane or compact drawer. |
| New molecule | The blocking creation form captures the first atom and creates an entry before handing off to Edit. It remains modal. |

## Focused evidence

The editing and alignment worktree passed 136 tests in eight focused suites with
`corepack pnpm --dir apps/web exec vitest run --maxWorkers=1 molecular-edit-panel.test compact-edit-workflows.test interactive-transform-controls.test minimization.test alignment-ligand.test alignment-advanced.test alignment-reference.test more-editing-tools.test`.
The six ligand tests passed again after adding the placement Escape check.
The cases cover retention of an edited atom draft, exact residue operands and
an active ligand pick across movement, collapse and restore. Focused ESLint
passed for the changed editing and alignment sources and tests. Native browser
coverage, integrated gates, specialist review and publication remain pending.

## Release verification

[PR #352](https://github.com/ManuelSe/Neistra/pull/352) shipped this scope in [v0.57.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.57.0). [Verified outcome](https://github.com/ManuelSe/Neistra/issues/300#issuecomment-8140581648).

See [the panel verification](issue-291-workspace-panels.md#release-verification).
