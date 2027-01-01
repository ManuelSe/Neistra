# Issue 290 — Integrate installed CADDForge tools dynamically through one versioned Host API

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [290](https://github.com/ManuelSe/Neistra/issues/290), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.

Plan `docs/plans/issue-290-caddforge-host.md` on `feat/issue-290-caddforge-host`.
The endpoint includes reviewed implementation, merge, verified release, replies
and cleanup. The owner delegated reversible engineering choices. All 53 native
descendants were open with no comments, as was the parent. Paginated membership
and both dependency directions were checked. The internal graph is acyclic.
External delivery and new scope require separate authority.

## Outcomes and exceptions

Discover compatible installations and upgrades without changing the running client.
Neistra owns workspace interactions, history and execution policy. CADDForge owns
scientific semantics, preparation, validation and execution. Keep every linked
outcome essential, subject to the following owner decisions.

- Use isolated wheels from immutable upstream revisions. Record revisions, wheel
  hashes, interpreter, platform and negotiated versions. Keep published-package
  checks open separately. [Coordination](https://github.com/idorsia/caddforge-core/issues/3#issuecomment-8090871647)
  covers the Core #9 process contract and #10 upgrade fixture. Report producer
  gaps there. Verify capabilities against installed builds before relying on them.
- Simulate scheduler allocation, failure, outage, cancellation races and recovery.
  Live Slurm is expressly waived as a blocker. Qualify available engines, use
  installed fixtures or recorded outputs where unavailable and label all untested
  live targets. These exceptions never substitute for implemented client behavior.
- Exclude shared hosting, SSH submission, detached windows and sidebar docking.
  Defer advanced stage kinds lacking durable producer support. Reject arbitrary
  commands, browser-supplied executables and production per-tool dispatch.
  Do not extend the scope of related projects or issues.

## Delivery units and acceptance

The remaining #294–297 checkpoints share the Host run journal, monitor
and file retention path. Integrate them for one compatibility and release
check on `feat/issue-290-host-lifecycle`. See the [lifecycle evidence](issue-290-host-verification.md#integrated-lifecycle-checks).

C0 persists plans and project progress only. Check links, graph, naming and
`git diff --cached --check`, push the planning branch and verify its SHA.
Start the first unit from C0 and carry these plans into master with that PR.
Each unit uses the branch named in its child plan and a separate worktree or
a clean owned checkout. Reconcile the latest master before each PR. Give #270
release priority, preserve its navigation and isolate ports, stores and fixtures.
Use integrated PRs where a prerequisite alone has no usable workflow. Unit numbers
assign ownership, not a strict order between coupled checkpoints.

1. **291**. Start with Selection and Measurements together (#298). Preserve
   first-use anchors and store validated final placement per tool and browser
   profile outside project state. Keep a single transient stack below modals.
   Retain mounted inert contents on collapse. Test pointer interruption, keyboard,
   snap, reset, focus return, narrow screens, touch, zoom and both themes.
   Migrate inspection routes (#299), then editing, alignment and setup (#300).
   Audit viewer controls, warnings, palettes, movement, information, trajectory
   and custom portals. Record docked navigation and blocking exceptions.
   Move a panel during picking and surface preview. Compare exact target,
   revision, preview coordinates, camera, pick owner and history before and after.
   Cancel independently, apply once and undo once. No database or archive change.
2. **292 and 293**. Begin #301–302, then #306 before #303–305 and #307–310.
   Extend D-009/D-036 for one trusted adapter. Require separate management
   authority on local and personal remote instances. LAN access grants none.
   Verify updateable catalog integrity independently of installation. Stage and
   probe prefixes before atomic activation. Pin active work. Negotiate bounded
   framed requests, timeouts and scoped artifacts in the approved environment.
   Isolate failures. In Jobs, show readiness, explicit ordered roles and producer
   defaults, with advanced details on demand. Hold final adoption for #345.
3. **294 with #322 and #345**. Implement #311–316 in order. Keep admission
   revision checks and built-in retirement intact. Use a distinct external run
   identity persisted before dispatch and reconcile uncertain acknowledgements
   instead of retrying blindly. Stream verified files with bounded memory.
   Keep originals, diagnostics and committed results independent of incorporation.
   Exercise selective installation and one edited SDF reference with three ordered
   candidates, duplicate names and a failing row. Match producer IDs, indices,
   charge, stereo, scores and frames. Compare coordinates in Å to half the last
   serialized decimal place plus roundoff. Withhold ambiguous overlays.
   Verify one undo. Run #345 in integration CI with an unchanged API process,
   browser, build and configuration across installation, upgrade and rollback.
   Release the coupled setup and execution slice only after this succeeds.
4. **295**. Implement policy before packs, profiles and scheduler recovery.
   Test target restrictions and digest pinning independently of browser state.
5. **296**. Qualify the initial 32 tools by capability. Build shared views before
   engine cases, #325 before #337–339 and #331 before #340–341. Check upstream
   FEP #4 (open at intake) and GUI #4 before editor integration. Keep qualification
   separate from eligibility. Record producer versions, identity, units, errors,
   expected results and live versus fixture evidence for each tool.
6. **297**. After single-job adoption, deliver #334 then #335 then #336.
   Verify compatible typed bindings and restart recovery through Core #8 before
   branching and template interchange. Recheck all program workflows together.

## Validation, compatibility and publication

At each checkpoint run linked tests and inspect the full diff. At milestones run
the applicable DEVELOPMENT validation, including lint, types, tests, build and E2E.
For panels run the new browser cases plus
`corepack pnpm exec playwright test tests/e2e/{selection-tools-keyboard,measurement-accessibility,surface-workflow,compact-edit-workflows,minimization-accessibility,protein-alignment,ligand-alignment,demonstration-job}.spec.ts --workers=1`
in isolated resources. Before durable changes record schema and migration decisions,
test upgrade, downgrade and re-upgrade from the actual predecessor, both reader
directions and archive suffixes. Fail closed on incompatible data. Roll back using
matching complete store backups. Never downgrade a live store in place.

Run the full current DEVELOPMENT, VERIFICATION, PERFORMANCE D-148 and
STANDALONE_RELEASE requirements on clean final candidate and exact merged master.
Preserve native science, portable capacity, cold runs, inventory, existing exclusions,
production build and predecessor checks. Distinguish strict-host timing. Review
the full diff and require all seven same-candidate specialist assessments and
corrections before application push. Inspect rendered themes and exercise primary
tasks. Honor current GitHub checks, reviews, protections and conversations.

At intake v0.55.0 targets 633894a4. New workflows are additive minors assuming
compatibility, provisionally v0.57.0 after #270 if it ships v0.56.0. Recheck tags
and compatibility before each release. Update pyproject.toml, uv.lock,
apps/web/package.json, API main.py and archive_service.py together. Commit
`chore(release): prepare v<version>`. First PR `feat(workspace): make floating tool panels movable`.
Use merge commits into master without automatic issue closure. Document implemented,
simplified, deferred and rejected work. Verify annotated tag, release notes,
standalone assets, checksums, anonymous downloads, HTTPS install and upgrade.
Record receipts, reply and close verified children before parents. Remove only owned
branches and worktrees after their last use. Close #290 after integrated verification.

## Scope and delivery ledger

Each row links the issue and its plan. Unit plans own checkpoint details. At intake
all shared the base above. [PR #352](https://github.com/ManuelSe/Neistra/pull/352) delivered #291 and its three
children in [v0.57.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.57.0). See the [release verification](issue-291-workspace-panels.md#release-verification).
[PR #354](https://github.com/ManuelSe/Neistra/pull/354) delivered local integration in
[v0.58.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.58.0). [v0.58.1](https://github.com/ManuelSe/Neistra/releases/tag/v0.58.1) completed managed optional installations. [PR #358](https://github.com/ManuelSe/Neistra/pull/358)
delivered the final 14 issues in [v0.59.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.59.0).
All 53 descendants are closed. The [final verification](issue-290-host-verification.md#published-package-checks)
and release replies supersede earlier checkpoint statuses in the linked plans.

| Issue | Parent | Required outcome and plan | Native prerequisites | Unit | Stage |
| --- | --- | --- | --- | --- | --- |
| [291](https://github.com/ManuelSe/Neistra/issues/291) | 290 | [Make workspace tool panels movable and consistent across Neistra](issue-291-workspace-panels.md) | — | 291 | Released v0.57.0 |
| [298](https://github.com/ManuelSe/Neistra/issues/298) | 291 | [Build an accessible movable panel with persistent placement](issue-298-panel-shell.md) | — | 291 | Released v0.57.0 |
| [299](https://github.com/ManuelSe/Neistra/issues/299) | 291 | [Migrate styling, surfaces and inspection tools to movable panels](issue-299-inspection-panels.md) | #298 | 291 | Released v0.57.0 |
| [300](https://github.com/ManuelSe/Neistra/issues/300) | 291 | [Migrate molecular editing, minimization and job setup panels](issue-300-editing-panels.md) | #298 | 291 | Released v0.57.0 |
| [292](https://github.com/ManuelSe/Neistra/issues/292) | 290 | [Manage scientific plugins and isolated environments from Neistra](issue-292-environments.md) | — | 292 | [Released v0.58.1](https://github.com/ManuelSe/Neistra/issues/292#issuecomment-8206966094) |
| [301](https://github.com/ManuelSe/Neistra/issues/301) | 292 | [Define authorized installation and a verified scientific package catalog](issue-301-package-trust.md) | — | 292 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/301#issuecomment-8171868258) |
| [302](https://github.com/ManuelSe/Neistra/issues/302) | 292 | [Manage versioned micromamba environments with rollback](issue-302-managed-prefixes.md) | #301 | 292 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/302#issuecomment-8171870094) |
| [303](https://github.com/ManuelSe/Neistra/issues/303) | 292 | [Install, repair and remove individual plugins from Jobs](issue-303-plugin-manager.md) | #302 | 292 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/303#issuecomment-8171875198) |
| [304](https://github.com/ManuelSe/Neistra/issues/304) | 292 | [Offer optional OpenMM and OpenFE installation with compatibility checks](issue-304-optional-engines.md) | #302 | 292 | [Released v0.58.1](https://github.com/ManuelSe/Neistra/issues/304#issuecomment-8206963064) |
| [305](https://github.com/ManuelSe/Neistra/issues/305) | 292 | [Show readiness and actionable dependency failures for each target](issue-305-readiness.md) | — | 292 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/305#issuecomment-8171871796) |
| [293](https://github.com/ManuelSe/Neistra/issues/293) | 290 | [Browse installed tools and generate settings with explicit input roles](issue-293-tool-setup.md) | — | 293 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/293#issuecomment-8171913900) |
| [306](https://github.com/ManuelSe/Neistra/issues/306) | 293 | [Discover installed tools through one allowlisted CADDForge adapter](issue-306-discovery.md) | — | 293 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/306#issuecomment-8171873499) |
| [307](https://github.com/ManuelSe/Neistra/issues/307) | 293 | [Add searchable Tools and Runs views with recoverable job drafts](issue-307-job-drafts.md) | #306, #298 | 293 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/307#issuecomment-8171876886) |
| [308](https://github.com/ManuelSe/Neistra/issues/308) | 293 | [Generate validated settings panels from schemas and workbench metadata](issue-308-settings.md) | #306 | 293 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/308#issuecomment-8171878551) |
| [309](https://github.com/ManuelSe/Neistra/issues/309) | 293 | [Assign references, candidates and other input roles explicitly](issue-309-input-roles.md) | — | 293 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/309#issuecomment-8171880568) |
| [310](https://github.com/ManuelSe/Neistra/issues/310) | 293 | [Bind reviewed molecular snapshots and managed nonstructural inputs](issue-310-snapshots.md) | #309 | 293 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/310#issuecomment-8171882565) |
| [294](https://github.com/ManuelSe/Neistra/issues/294) | 290 | [Run external scientific jobs independently and browse durable results](issue-294-external-runs.md) | — | 294 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/294#issuecomment-8282483911) |
| [311](https://github.com/ManuelSe/Neistra/issues/311) | 294 | [Dispatch external jobs durably without blocking interactive work](issue-311-dispatch.md) | #310, #306 | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/311#issuecomment-8171911830) |
| [312](https://github.com/ManuelSe/Neistra/issues/312) | 294 | [Keep external runs and their history independent of workspace inclusion](issue-312-monitoring.md) | #311 | 294 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/312#issuecomment-8282471947) |
| [313](https://github.com/ManuelSe/Neistra/issues/313) | 294 | [Retain large job artifacts with verified streaming and archive recovery](issue-313-artifacts.md) | — | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/313#issuecomment-8171884473) |
| [314](https://github.com/ManuelSe/Neistra/issues/314) | 294 | [Add primary structure results as an undoable group per run](issue-314-incorporation.md) | #313 | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/314#issuecomment-8171886446) |
| [315](https://github.com/ManuelSe/Neistra/issues/315) | 294 | [Inspect typed job results and reuse compatible outputs](issue-315-typed-results.md) | #313 | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/315#issuecomment-8171888159) |
| [316](https://github.com/ManuelSe/Neistra/issues/316) | 294 | [Browse and compare scientific results independently of the job monitor](issue-316-results-browser.md) | #315 | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/316#issuecomment-8171890008) |
| [322](https://github.com/ManuelSe/Neistra/issues/322) | 296 | [Qualify ordered reference and candidate alignment with PheSA](issue-322-phesa.md) | #309, #314, #303 | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/322#issuecomment-8171891909) |
| [345](https://github.com/ManuelSe/Neistra/issues/345) | 296 | [Prove a running Neistra accepts an unknown tool and its upgrade without a release](issue-345-live-upgrade.md) | — | 294 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/345#issuecomment-8171893705) |
| [295](https://github.com/ManuelSe/Neistra/issues/295) | 290 | [Support direct Slurm execution, environment packs and saved compute profiles](issue-295-slurm.md) | — | 295 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/295#issuecomment-8282485039) |
| [317](https://github.com/ManuelSe/Neistra/issues/317) | 295 | [Configure direct Slurm access for a personal login-node instance](issue-317-scheduler-policy.md) | — | 295 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/317#issuecomment-8171895668) |
| [318](https://github.com/ManuelSe/Neistra/issues/318) | 295 | [Create Slurm environment packs from managed scientific environments](issue-318-create-pack.md) | #302 | 295 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/318#issuecomment-8171897531) |
| [319](https://github.com/ManuelSe/Neistra/issues/319) | 295 | [Register, select and retire compatible Slurm environment packs](issue-319-pack-registry.md) | #318 | 295 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/319#issuecomment-8282472940) |
| [320](https://github.com/ManuelSe/Neistra/issues/320) | 295 | [Save and load reusable Local and Slurm compute profiles](issue-320-profiles.md) | — | 295 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/320#issuecomment-8171899329) |
| [321](https://github.com/ManuelSe/Neistra/issues/321) | 295 | [Submit, monitor and recover Slurm jobs on an existing cluster](issue-321-slurm-lifecycle.md) | #317, #319, #312 | 295 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/321#issuecomment-8282474036) |
| [296](https://github.com/ManuelSe/Neistra/issues/296) | 290 | [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md) | — | 296 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/296#issuecomment-8282486051) |
| [323](https://github.com/ManuelSe/Neistra/issues/323) | 296 | [Qualify table-only inputs and plot previews with CSV workflows](issue-323-tables.md) | #310 | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/323#issuecomment-8171901034) |
| [324](https://github.com/ManuelSe/Neistra/issues/324) | 296 | [Qualify mapped structure transformations with repair and minimization](issue-324-transformations.md) | — | 296 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/324#issuecomment-8282475181) |
| [325](https://github.com/ManuelSe/Neistra/issues/325) | 296 | [Build a shared pose browser with exact receptor state links](issue-325-poses.md) | #315 | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/325#issuecomment-8172168236) |
| [326](https://github.com/ManuelSe/Neistra/issues/326) | 296 | [Qualify one-to-many property, conformer and molecular state results](issue-326-molecular-states.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/326#issuecomment-8171902896) |
| [327](https://github.com/ManuelSe/Neistra/issues/327) | 296 | [Attach topology-linked trajectories through the shared workspace player](issue-327-trajectory-results.md) | — | 296 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/327#issuecomment-8282476352) |
| [328](https://github.com/ManuelSe/Neistra/issues/328) | 296 | [Qualify trajectory reuse, frame processing and time-series results](issue-328-trajectory-reuse.md) | — | 296 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/328#issuecomment-8282477632) |
| [329](https://github.com/ManuelSe/Neistra/issues/329) | 296 | [Qualify spatial regions, templates and atom-mapped pocket results](issue-329-spatial-inputs.md) | — | 296 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/329#issuecomment-8282478731) |
| [330](https://github.com/ManuelSe/Neistra/issues/330) | 296 | [Qualify structured protocol settings and uncertainty-bearing results](issue-330-protocols.md) | — | 296 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/330#issuecomment-8282479927) |
| [331](https://github.com/ManuelSe/Neistra/issues/331) | 296 | [Host scoped scientific editors and linked network results](issue-331-network-editors.md) | idorsia/caddforge-fep#4 | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/331#issuecomment-8172170036) |
| [332](https://github.com/ManuelSe/Neistra/issues/332) | 296 | [Qualify model reuse, prediction tables and generated molecules](issue-332-models.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/332#issuecomment-8171904596) |
| [333](https://github.com/ManuelSe/Neistra/issues/333) | 296 | [Qualify scalar scientific results with units and reference conditions](issue-333-scalars.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/333#issuecomment-8172033159) |
| [337](https://github.com/ManuelSe/Neistra/issues/337) | 325 | [Qualify GNINA docking and score-only output](issue-337-gnina.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/337#issuecomment-8171906448) |
| [338](https://github.com/ManuelSe/Neistra/issues/338) | 325 | [Qualify UniDock screening and flexible receptor results](issue-338-unidock.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/338#issuecomment-8172156867) |
| [339](https://github.com/ManuelSe/Neistra/issues/339) | 325 | [Qualify iDockYa native ligand assignment and pose review](issue-339-idockya.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/339#issuecomment-8171908219) |
| [340](https://github.com/ManuelSe/Neistra/issues/340) | 331 | [Qualify Hybrid RBFE planning and reviewed network reuse](issue-340-hybrid-rbfe.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/340#issuecomment-8172088176) |
| [341](https://github.com/ManuelSe/Neistra/issues/341) | 331 | [Qualify SepTop RBFE editing and transformation review](issue-341-septop.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/341#issuecomment-8172089984) |
| [342](https://github.com/ManuelSe/Neistra/issues/342) | 296 | [Qualify scoped interactive sessions with classifier exploration](issue-342-classifier.md) | — | 296 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/342#issuecomment-8172133054) |
| [297](https://github.com/ManuelSe/Neistra/issues/297) | 290 | [Build a visual pipeline editor with reusable scientific job stages](issue-297-pipelines.md) | — | 297 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/297#issuecomment-8282487193) |
| [334](https://github.com/ManuelSe/Neistra/issues/334) | 297 | [Compose and save validated sequences of scientific tools](issue-334-sequences.md) | — | 297 | [Released v0.58.0](https://github.com/ManuelSe/Neistra/issues/334#issuecomment-8171909947) |
| [335](https://github.com/ManuelSe/Neistra/issues/335) | 297 | [Monitor durable pipeline parents and recover individual stages](issue-335-pipeline-runs.md) | #334 | 297 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/335#issuecomment-8282481274) |
| [336](https://github.com/ManuelSe/Neistra/issues/336) | 297 | [Edit branching pipelines visually and share reusable templates](issue-336-branching.md) | #335 | 297 | [Released v0.59.0](https://github.com/ManuelSe/Neistra/issues/336#issuecomment-8282482627) |
