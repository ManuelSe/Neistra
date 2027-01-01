# Local integration verification for issue 290

On 2026-12-29 we verified [v0.58.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.58.0)
against the [delivery ledger](issue-290-caddforge-host.md). The ledger links each plan.
The [release checks](../VERIFICATION.md#local-host-release) cover the exact merge and
public downloads. The [workflow matrix](issue-296-qualification.md) distinguishes
installed producers from recorded outputs and controlled fixtures.

## Specialist agent review

All seven agents assessed the complete change from `31d488be` and reconfirmed the
correction from `1a9b1c98` to `66f3b90ab794a92840b8836b41e097791723269b`.
Review of [PR #354](https://github.com/ManuelSe/Neistra/pull/354) found a stale
workspace after automatic import. The shared run query now watches pending
imports outside run details. Desktop and mobile tests exercised refresh and undo.

| Role | Verdict | Evidence and limits |
| --- | --- | --- |
| Architecture | PASS | Activation, admission, shutdown and archive ownership. An uncertain submission retains capacity until reconciled. |
| Scientific theory | PASS | Reference geometry preserved within serialization tolerance. Reflection and axial stretch rejected. No sampling or convergence claim. |
| Scientific implementation | PASS | Reordering, stereo and isotope checks, partial results and exact restored bytes. |
| Interface design | PASS | Both themes at desktop, phone and landscape sizes. Stacking narrow status rows remains optional. |
| User experience | PASS | Live installation, duplicate titles, retained reuse, keyboard recovery and undo. Additional success details remain optional. |
| Workflow reference | PASS | Explicit source order, cancellation, partial retention and separate import. Child monitoring remains open. |
| Performance | PASS | Shared polling stops after revision catch-up. Measure long histories before changing pagination. Strict timing remains unqualified. |

## Verified outcomes

- [#293](https://github.com/ManuelSe/Neistra/issues/293#issuecomment-8171913900) The generated setup workflow now combines discovery, explicit ordered roles, provider settings and immutable inputs. All five children and the unchanged-client upgrade scenario passed. Missing required capabilities stay visible and block only their affected operations.
- [#301](https://github.com/ManuelSe/Neistra/issues/301#issuecomment-8171868258) Operator grants distinguish local and personal remote administration. The API checks the peer, origin, permission, exact catalog digest and staged file hashes. Policy tests rejected untrusted paths, redirects, incompatible revisions and malformed selections. The operator supplies the offline catalog.
- [#302](https://github.com/ManuelSe/Neistra/issues/302#issuecomment-8171870094) The isolated installer stages and probes a new prefix before activation. Recovery tests exercised interrupted updates and pinned versions. The installed test switched environments with a running job, then restored the previous version. Existing prefixes stay separate.
- [#303](https://github.com/ManuelSe/Neistra/issues/303#issuecomment-8171875198) Jobs → Manage plugins now supports approved package selection, dependency review, progress, repair, version history and rollback. Chromium installed only the selected plugin set and refreshed the running API. The upgrade scenario used separate 112-package locks.
- [#305](https://github.com/ManuelSe/Neistra/issues/305#issuecomment-8171871796) Tools separates planning, Local and allocated-worker checks. Recheck and dependency diagnostics cover missing Java, optional tools and incomplete targets. Readiness does not certify a compute node that has never been probed.
- [#306](https://github.com/ManuelSe/Neistra/issues/306#issuecomment-8171873499) Discovery runs in the selected interpreter using the negotiated Host API. Catalog isolation tests and the unknown-tool switch exercised stale digests, changed defaults and restoration without restarting the API. Internal controllers stay outside ordinary tool setup.
- [#307](https://github.com/ManuelSe/Neistra/issues/307#issuecomment-8171876886) Jobs provides searchable Tools and Runs, favorites, draft recovery and reuse. Browser checks covered keyboard focus, reload and changed schema defaults. Unknown changes require explicit review. The installed upgrade check directly verifies that the assigned file survives reopening.
- [#308](https://github.com/ManuelSe/Neistra/issues/308#issuecomment-8171878551) Generated forms preserve omitted values, explicit nulls, false and zero. Settings tests covered nested choices, provider ownership, quantities and invalid fields. The live upgrade changed the form without a client change. Unsupported controls and unreviewed path overrides fail closed.
- [#309](https://github.com/ManuelSe/Neistra/issues/309#issuecomment-8171880568) Roles keep explicit, ordered assignments when workspace selection changes. Chromium assigned four entries with duplicate labels, checked source and reference links, and exercised keyboard recovery. Atom selections supply whole entries where supported.
- [#310](https://github.com/ManuelSe/Neistra/issues/310#issuecomment-8171882565) Review binds current molecular snapshots, managed uploads and compatible prior results to a project revision. Tests checked ordering, stale evidence, changed files and an empty molecular project. Unsupported conversions are blocked or reported before submission.
- [#311](https://github.com/ManuelSe/Neistra/issues/311#issuecomment-8171911830) Local admission pins the environment and records intent before dispatch. Lost-acknowledgement and crash fixtures passed. Cancellation of an uncertain submission now uses lookup only. Unresolved work can still occupy a slot. A controlled installed worker and its child were both observed alive and then stopped after cancellation. Native minimization and undo also completed while an independent external job kept running.
- [#313](https://github.com/ManuelSe/Neistra/issues/313#issuecomment-8171884473) Result transfer verifies ownership, size and hash while streaming. Tests covered interrupted transfers, quota limits, cleanup and preservation of referenced artifacts. Both schema 8 archive suffixes restored exact retained bytes and failed closed on v0.57.0. Offline retention requires POSIX.
- [#314](https://github.com/ManuelSe/Neistra/issues/314#issuecomment-8171886446) Eligible small primary results can be imported automatically with explicit consent. Grouped import, crash recovery, undo and duplicate delivery tests passed. PR review found a stale project outside Runs. The correction passed desktop and mobile background refresh and undo checks with a real project write and simulated run summary.
- [#315](https://github.com/ManuelSe/Neistra/issues/315#issuecomment-8171888159) Retained results support typed previews, table links, plots, compatible file reuse and guarded property joins. Tests include reordered rows, partial data and opaque downloads. Retained models require the original issuance. A downloaded copy cannot authorize reuse.
- [#316](https://github.com/ManuelSe/Neistra/issues/316#issuecomment-8171890008) Project Results filters and compares retained measurements independently of the running job. Tests covered stable pages, reordered identifiers, missing units, mismatched methods and unreadable receipts. Chromium reopened linked results and reused a retained file.
- [#317](https://github.com/ManuelSe/Neistra/issues/317#issuecomment-8171895668) Site policy validates identity, commands, partitions, account, resource limits and shared paths. Fixtures tested missing resources, scheduler outage and local-only access. Actual scheduler dispatch remains in #321.
- [#318](https://github.com/ManuelSe/Neistra/issues/318#issuecomment-8171897531) Compute can build packs, show progress and retain earlier versions after failure. An installed Core packer produced a 708,521,036-byte archive. A local worker unpacked it and verified imports. That evidence used earlier producer builds. Rebuild before production use.
- [#320](https://github.com/ManuelSe/Neistra/issues/320#issuecomment-8171899329) The profile editor supports Local and Slurm presets, per-run changes and defaults. Persistence tests covered revision conflicts, failure recovery and immutable snapshots. Chromium verified a default across two browsers and a one-run override. Saving a scheduler preset does not dispatch work.
- [#322](https://github.com/ManuelSe/Neistra/issues/322#issuecomment-8171891909) Published Descriptors 0.15.0 passed the edited-reference check with three candidates, including a failed middle row. Successful scores, frames, charge and stereochemistry matched. A separate Chromium run imported three linked alignments and undid once. The reader warned about 2D tags with nonzero Z. Recompute records affected by the earlier producer inversion.
- [#323](https://github.com/ManuelSe/Neistra/issues/323#issuecomment-8171901034) A table-only project accepted managed CSV input and displayed retained distribution quantiles after reload. The installed probes covered scatter diagnostics, filtered rows and bad data. Entry summary export is available. Interactive HTML remains disabled.
- [#325](https://github.com/ManuelSe/Neistra/issues/325#issuecomment-8172168236) The shared pose browser passed GNINA fixture, UniDock batch and flexible-pair fixture, and Java iDockYa checks. The large synthetic screen left the project empty until one pair was selected. Exact receptor hashes, manifest indices, opposite ranking directions, grouped undo and archive restore were checked. The workspace box calculator reports full lengths and midpoint in Å. Transfer to producer settings is manual. PDBQT pairs stay download-only. Native GNINA and live GPU screening are unverified.
- [#326](https://github.com/ManuelSe/Neistra/issues/326#issuecomment-8171902896) The installed descriptor checks preserved repeated parent identities, failed rows and coordinate-free states. CPU ANI fixtures verified rank, energies and selective conformer import. Repeating the selection preserved the revision. GPU execution remains untested.
- [#331](https://github.com/ManuelSe/Neistra/issues/331#issuecomment-8172170036) One unchanged Neistra API project reviewed both scoped editors across FEP 0.11.0 and 0.12.0 using injected isolated prefixes. The new catalog rejected old drafts. Both editors retained ordered poses and their selected edge, rejected empty saves and stale revisions, and supported resume and cancel. Missing or incompatible editor declarations block setup. Frozen reuse and two-edge result checks passed in #340 and #341. The analysis used synthetic measurements. No live simulation or convergence claim.
- [#332](https://github.com/ManuelSe/Neistra/issues/332#issuecomment-8171904596) Installed training checks covered Simple GP, PCA, Model Zoo and Model Factory with reordered identifiers. Retained inputs require exact issuance. Two same-label ANNalog seeds produced 40 indexed 2D products. Generated 2D files remain download-only. Interactive exploration stays in #342.
- [#333](https://github.com/ManuelSe/Neistra/issues/333#issuecomment-8172033159) Published QM 0.4.0 and PySCF 2.9 passed two single-CPU runs on different cores with a 64 MiB stack and single-thread limits. For the methane and ethanol transport fixture at 298.15 K, the concentration and mole-fraction results were −0.07705 and −0.77202 kcal/mol. Replaying all four reports through the numeric preview retained exact values, temperature, declared units and reference context. Effective settings retain the method and state. The Host checked surface hashes and rejected missing density, zero density and unavailable xTB. An invalid basis exposed no output. Local readiness found PySCF and missing xTB. Allocated readiness remains unknown. Two earlier unrestricted native attempts failed, including one at 64 MiB. The cause is unknown. These are transport tests only. Neistra leaves process limits unchanged.
- [#334](https://github.com/ManuelSe/Neistra/issues/334#issuecomment-8171909947) Ordinary pipeline drafts support typed links, direct inputs, compute choices and output policies. Tests rejected cycles, stale projects and incompatible bindings. Chromium reopened a saved installed stage and exported a template without the input filename. Execution awaits #335.
- [#337](https://github.com/ManuelSe/Neistra/issues/337#issuecomment-8171906448) A controlled command fixture covered an exact multi-record pose manifest, score-only output, missing engines and distinct ranking columns. No native GNINA run was made.
- [#338](https://github.com/ManuelSe/Neistra/issues/338#issuecomment-8172156867) The installed UniDock batch reader preserved 1,003 synthetic input labels across 32 batches. Empty input produced zero batches. In a separate shared API fixture, 2,006 flexible poses yielded 1,003 best rows. The last page retained ordered source IDs. Empty candidates yielded no best poses and rejected import. A 101-pose request was refused. One chosen pair added two entries and undo removed both. Readiness reported missing dependencies. Live GPU screening and native PDBQT incorporation remain unverified.
- [#339](https://github.com/ManuelSe/Neistra/issues/339#issuecomment-8171908219) A native Java CPU run returned two poses with the prepared receptor. Tests covered explicit native ligand assignment, source identity, stable inputs after selection changes and duplicate labels.
- [#340](https://github.com/ManuelSe/Neistra/issues/340#issuecomment-8172088176) Hybrid planning passed with published FEP 0.12.0 and OpenFE 1.13.0. The aligned-pose check saved, submitted and reused the exact reviewed bundle. A separate three-ligand fixture round-tripped a connected two-edge network. Removing an edge split the graph. Empty selection, missing OpenFE and simulated 1.14.0 were rejected. The installed aggregator produced −3 and +1 kcal/mol from synthetic repeats. Dropping the second edge’s solvent repeat or whole leg left its estimate blank. Both edge and repeat tables survived two receipt restores in all three cases with every field intact. No sampling or convergence claim.
- [#341](https://github.com/ManuelSe/Neistra/issues/341#issuecomment-8172089984) SepTop planning passed with published FEP 0.12.0 and OpenFE 1.13.0. Unsaved empty selection and stale review failed. The exact reviewed bundle and protocol survived frozen reuse. The installed result writer processed synthetic records in reverse edge order. Complete, missing-repeat and failed-leg tables preserved explicit edge, source and target identities and all producer values through two receipt restores. Partial estimates and spreads stayed blank. These fixtures verify table transport. Live simulation and numerical accuracy remain unverified.
- [#342](https://github.com/ManuelSe/Neistra/issues/342#issuecomment-8172133054) Qualified the finite threshold-editing alternative with published ML 0.6.0. The interactive session contract was unavailable and explicitly rejected, with the threshold operation offered instead. Three edits were observed running concurrently. After the Host client closed and reopened, two independently versioned derivatives linked to the unchanged original by SHA-256. An invalid class exposed no result. Ordinary Host processes exited on normal close and simulated interruption. No interactive server was launched or qualified.
- [#345](https://github.com/ManuelSe/Neistra/issues/345#issuecomment-8171893705) The offline integration runner installed an unknown plugin, changed its schema with work active, rejected stale review and restored v1. One browser navigation and API PID 2016059 covered the merged client, Core 0.27.0 and Host 1.0. Both 112-package locks completed their own jobs. The v2 molecular extension checked reversed duplicate names, download, import and undo. The runner requires a provisioned private catalog.

## Optional profiles

[Release verification for v0.58.1](issue-304-optional-engines.md#release-verification)
supersedes the original managed installation limitations for #292 and #304.
The operator fixture qualified Linux x86-64 on Python 3.12.

## Open outcomes after the local release

These issues still require implementation or evidence. The live allocation
exception applies to real cluster tests. Local simulation remains necessary.
Published Core 0.27.0 and Host 1.0 passed selected local workflows. The full
published-package matrix, live GPU runs and untested native engines remain open.

- **#294** Local dispatch, retained results, comparison and grouped import shipped. The remaining lifecycle and child monitoring requirements are tracked in #312.
- **#295** Site checks, packs and saved profiles shipped. End-to-end pack consumption, scheduler dispatch, monitoring and recovery still require #319 and #321.
- **#296** The qualification matrix covers 32 initial tool cases by capability. Several have partial or simulated evidence. Keep the remaining transformation, trajectory, spatial and free-energy outcomes open.
- **#297** Ordinary stages, branching and sanitized template exchange are available as drafts. Native parent execution, recovery and intermediate status remain in #335 and #336.
- **#312** Run history, status, log excerpts and cancellation are independent of workspace inclusion. Host 1.0 lacks child status and heartbeat. Verify explicit handling of active work on removal and scheduler reconnection before closeout.
- **#319** Registration, checksums, pinning and retirement passed with a local pack. Cache selection is stored. Verify shared visibility and active scheduler-job pinning and reuse through #321.
- **#321** The local pack test covered unpack and imports. Host 1.0 exposes local jobs only. Direct submission, scheduler identifiers, outage recovery and descendant cancellation still need a supported lifecycle and simulated end-to-end verification. The live allocation exception does not cover this missing behavior.
- **#324** CPU repair and bounded minimization ran with mapped input checks. The iteration limit and quality warnings remain visible. Explicit force-field selection, cofactor cases and mapped replacement review need further producer and client verification.
- **#327** Attachment, timing validation, archive restore and undo passed on fixtures. Complete the topology, replica and preparation checks for the remaining producer cases.
- **#328** DCD and XTC probes exercised frame clocks, extraction and ranked representatives. Verify the remaining analysis, centering, GaMD and prior-result chains including restored source navigation.
- **#329** Spatial inputs and template validation shipped. GRAND and Inducia reached validation only. Pocket metadata and exact live atom mapping still need verification.
- **#330** Schedules, temperatures, overrides and missing repeat handling were tested. Six producer-written fixtures preserved uncertainty and missing values through restore. Complete the remaining preparation, plot and matrix checks.
- **#335** The installed pipeline controller lacks a Host execution contract for durable parent submission, monitoring, cancellation and reviewed recovery. A saved graph cannot yet be executed.
- **#336** Branching drafts and template exchange with rebinding passed. Intermediate result and stage status presentation depend on #335. Built-ins and scatter/reduce remain disabled.

For #311 the installed cancellation fixture added a same-group Python child
to the v1 worker. Both were live before cancellation and absent afterward.
This verifies local process cleanup only. If the dispatch acknowledgement
is missing, cancellation looks up the recorded intent without starting work.

## Integrated lifecycle checks

The following checks extend the earlier release. They use isolated wheels
built from [upstream revisions](https://github.com/idorsia/caddforge-core/issues/27)
on Linux with Python 3.12 and Host API 1.0. The [published versions](#published-package-checks) supersede these early builds.

```text
Package Version Revision Wheel-SHA256
caddforge-core 0.28.0 040ad69e520467031789d1b629f21405bce3b36b 7b34d30b2b191c19f42f6eb367be5af282d77e63fc9ebab3770a95fa16a2c8f7
caddforge-md 0.17.0 0ecfcd7c91324e4fa24266fd262b93e893eb5016 3a244ab1f85d55b2baf2ec9ffbc139bb3f7fe6438169ecece899eb4bc2d72063
caddforge-fep 0.13.0 908e3328e325c34d240aef89035e9276cbdfbf04 3d53dd5be1d0d26f1e6c9e491dff630a0424c8566abb1ac7cce511b6e6bc1631
```

- [#294, #295, #312, #319 and #321](issue-321-slurm-lifecycle.md#integration-status)
  cover shared storage, operator checks, scheduler reconciliation and
  pack reuse. Simulated dispatch and cancellation passed. Site policy
  and real worker allocation still need site-specific verification.
- [#296, #324 and #327–330](issue-296-qualification.md#lifecycle-checkpoint)
  cover producer evidence, atom correspondence, grouped trajectory
  identity, source frames and diagnostic display. Recorded outputs
  exercise these interfaces independently of live sampling.
- [#297, #335 and #336](issue-335-pipeline-runs.md#integration-status)
  cover reviewed local execution, intermediate files and restart.
  Chromium exercised review, submit, stage links and recovery controls
  with simulated responses at 340 and 640 pixels. Installed workers
  recovered the second stage without replacing the first.

## Published package checks

The [final release](../VERIFICATION.md#host-lifecycle-release) used public PyPI
packages. Core 0.28.1 superseded 0.28.0 after an upstream resume race. Core,
MD and FEP matched the revised isolated wheels byte for byte. The bundle pins
the tested versions. See [upstream delivery](https://github.com/idorsia/caddforge-core/issues/27).

| Wheel | SHA-256 |
| --- | --- |
| caddforge-0.31.0-py3-none-any.whl | `059050af1074ffa165ae73fa0e38c4ace505d0f7c37204198e8593237dba2a69` |
| caddforge_core-0.28.1-py3-none-any.whl | `119be947eebb2c97ef62dba9401cf13b8dfc452fe0ba1a94983230bb4536b1bb` |
| caddforge_docs-0.10.0-py3-none-any.whl | `e0ebf804c78b4871c0e8350a3c924e072251b102ae6eff7799bde8145df32ea7` |
| caddforge_fep-0.13.0-py3-none-any.whl | `6e8195ca737d55e9e6e351f5149355f3a430a5aa0550844617641ffa03044908` |
| caddforge_md-0.17.0-py3-none-any.whl | `74d5c08b6ee71f9faef884605703c28a3dc143c06064111fc29ef8c392b34766` |

The simulated site completed two jobs, cancelled another and reused a pack.
The installed two-stage pipeline recovered lost replies and retained its first
child. Preparation, recorded frame reuse, 66 MD tests and three FEP diagnostic
tests passed. A partial GaMD ensemble supported diagnostics only. No live Slurm
allocation, production pack, GPU, cofactor minimization, pocket run or sampling
accuracy was qualified. Slurm supports one task on one node. Local graphs share
one profile. Missing correspondence prevents automatic cross-stage import.

Scientific theory, scientific implementation, software architecture, performance,
UI design, UX design and modeling reference specialist agents each returned PASS
on `eda2ea2f85e8f75e2b9cfa8b7f4d9e218cf6f0fc` against `ea8ef003`. Review
corrections preserved pack retirement safety, preparation progress before child
assignment, exact stage identifiers and recovery across clients. Completed results
still require matching child ownership. All seven reassessed the final corrections.
