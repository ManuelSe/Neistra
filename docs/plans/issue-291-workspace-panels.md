# Issue 291 — Make workspace tool panels movable and consistent across Neistra

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [291](https://github.com/ManuelSe/Neistra/issues/291), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Build an accessible movable panel with persistent placement](issue-298-panel-shell.md), [Migrate styling, surfaces and inspection tools to movable panels](issue-299-inspection-panels.md), [Migrate molecular editing, minimization and job setup panels](issue-300-editing-panels.md).

## Essential outcome

Give scientists room to work on visible structures while keeping tools open. Establish one panel design for existing tools and future job setup.

## Required verification

- [ ] Audit all launch routes and migrate floating tools. Preserve docked navigation and blocking dialogs.
- [ ] Verify accessible movement, focus, resizing, collapse, snapping and persistence across themes and viewport sizes. Defer sidebar docking and detached windows.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-291-workspace-panels`
  after reconciling its base with released prerequisites.
- Workspace portals, title controls, browser placement and focus tests. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(workspace-panels): make workspace tool panels movable and consistent across Neistra`
  or use `test` for qualification alone.
- Run `corepack pnpm --dir apps/web test -- workspacePanel` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the launch audits in #299 and #300. Selection and Measurements retain
their established compact coordination. Browser runs covered native surface
preview movement, alignment and job setup. After correcting the Edit scroll
area and supplying the locked AmberTools prefix, 19 accessibility and compact
cases passed with one platform skip. Repeat notice stacking and full gates.

## Placement corrections

Initial specialist checks found that a placed panel retained its expanded
height in compact modes and could cover a warning or lose its header under
one. Preserve the expanded rectangle, measure compact modes independently
and fit around the visible warning without rewriting the preference. Use
44 px placement targets with coarse pointers. The focused rerun passed
134 unit cases and 34 desktop and mobile browser cases.

Placement capture now takes priority over Escape for an active ligand pick.
The native regression opens and dismisses the placement controls, starts a
drag, cancels it, then assigns a mobile and ordered pairs. An ordinary pick
after closing the tool selected a neighbor on desktop even in a control
without the new drag sequence. Require the same exact atom across a 3 by 3
native pick region before sending the test click. Both desktop and mobile
passed with exact identity assertions. Production picking is unchanged.

### Sequence integration

Integrated master 85996f22 from #350. Keep the fitted sequence display
and panel placement in the same alignment workflow. Lint, TypeScript,
4,100 web tests and the production build passed. Of 58 focused browser
cases, 57 passed and the 200% ligand tooltip check timed out. A direct
focus jump scrolled the clipped panel, which dismisses the tooltip.
A repeat also exposed a menu opened during the compact workspace remount.
Wait for the compact layout with both entries loaded and tab into Help
from Mode. Keep the tooltip, zoom, help, preview and target-size assertions.
Four desktop and four touch repeats passed. Complete release checks remain
pending the preceding release.

### Release candidate

Prepare v0.57.0 as an additive minor release. The panel controls
and local placement preferences require no project migration. The
comparison base b2dd7e91 includes the verified sequence release receipt.
Verified the published v0.56.0 predecessor and asset hashes. Preflight
found 886 browser registrations, including four additions. Require the
complete 43-step gate on the candidate and again on the merged commit.

The first gate stopped at the desktop editor focus sequence. The two
new header controls precede More editing tools in Edit and Create surface
in Surfaces. Check both Move and Collapse focus stops explicitly before
continuing each existing keyboard journey. The focused rerun passed
21 cases with one existing desktop-only exclusion. The interrupted
campaign also reported a worker teardown deadline. Keep the deadline
and repeat the complete gate on the corrected commit.

The second gate caught an obscured Collapse control during recovery.
Reserve notice space for nonmodal details, keep the body keyboard
scrollable and preserve Selection placement on dismissal. Keep the
movement tool's 44 px targets. The focused browser run passed 39 cases
with five existing exclusions. The additional short-window case runs
on both profiles, bringing the inventory to 888 registrations.

The third gate passed 436 desktop cases before mobile zoom exposed a
19 px Edit body under a wrapped heading. Measure the heading at its
rendered width and reserve a full touch target. Both themes passed three
repetitions on each profile. The broader mobile check also reproduced
an empty native pick at the exact bond midpoint before opening Edit.
Wait for framing and click 45% along the same bond. Twelve repeats
passed with the original native hit, endpoint, camera and order checks.

The next two attempts timed out at different desktop cases under load.
Keep all deadlines unchanged. The sixth run passed desktop but found
a notice obscuring the collapse button in Measurement targets at 320 px.
Reserve message space above viewer information, keep the bottom anchor,
and remove the duplicate atom prompt. Both profiles passed the four
narrow and actual zoom checks. The remaining mobile files passed 43
cases with two exclusions. Full qualification remains required.

Two preflight refusals stopped before test execution. Retain both. See
D-290-HOST for the new host proof. The adapter refused missing, duplicated,
changed and additional identities in both inventory and closure tests.
A live test excluding the fifth instance also failed as expected.

Specialist review found buttons clipped at minimum size. Reserve the
rendered header and space for a full action, including after wrapping
and restoration. The new minimum-size case runs on both profiles,
bringing the inventory to 890. A reused camera also put a residue
behind the toolbar or on a different chain. Use the planar fixture
camera with the tools collapsed for the native pick, then restore them.
Six repetitions, all 56 affected browser cases, web lint, types, 4,100
tests and build passed. Repeat full qualification on the new commit.

## Release verification

[PR #352](https://github.com/ManuelSe/Neistra/pull/352) shipped this scope in [v0.57.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.57.0). [Verified outcome](https://github.com/ManuelSe/Neistra/issues/291#issuecomment-8140583304).

Candidate `985fa8d717ad13ff72f73c42a6f36823744f8222` and merge
`4310b910fef7e23fae2e1933933d817e0d4b84d4` passed all 43 steps
against v0.56.0. The seven specialist agents passed the same candidate.
UI and workflow review confirmed the minimum-size correction, architecture
and performance review checked lifecycle and scheduling, and both scientific
reviews and the workflow reference review confirmed target preservation.
GitHub review finished without findings. Stable identifiers for localized
labels and a combined ligand movement and undo test remain optional.

All three children closed after publication. No migration required.
See [release checks](../VERIFICATION.md#workspace-panels-291).
