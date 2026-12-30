# Issue 296 — Qualify reusable workspace capabilities against installed CADDForge workflows

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [296](https://github.com/ManuelSe/Neistra/issues/296), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Integrate installed CADDForge tools dynamically through one versioned Host API](issue-290-caddforge-host.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake. Required children — [Qualify ordered reference and candidate alignment with PheSA](issue-322-phesa.md), [Qualify table-only inputs and plot previews with CSV workflows](issue-323-tables.md), [Qualify mapped structure transformations with repair and minimization](issue-324-transformations.md), [Build a shared pose browser with exact receptor state links](issue-325-poses.md), [Qualify one-to-many property, conformer and molecular state results](issue-326-molecular-states.md), [Attach topology-linked trajectories through the shared workspace player](issue-327-trajectory-results.md), [Qualify trajectory reuse, frame processing and time-series results](issue-328-trajectory-reuse.md), [Qualify spatial regions, templates and atom-mapped pocket results](issue-329-spatial-inputs.md), [Qualify structured protocol settings and uncertainty-bearing results](issue-330-protocols.md), [Host scoped scientific editors and linked network results](issue-331-network-editors.md), [Qualify model reuse, prediction tables and generated molecules](issue-332-models.md), [Qualify scalar scientific results with units and reference conditions](issue-333-scalars.md), [Qualify scoped interactive sessions with classifier exploration](issue-342-classifier.md), [Prove a running Neistra accepts an unknown tool and its upgrade without a release](issue-345-live-upgrade.md).

## Essential outcome

Use PheSA as the first vertical slice. The seven initial scientific plugins provide regression examples. New compatible tools must work before individual qualification. Track interactive sessions separately from finite jobs.

## Required verification

- [ ] Pass #345. Across all child issues, verify named tools through shared controls, execution and result capabilities. Keep tool names in qualification fixtures and reports only, with no production ID or version switches. Report missing scientific declarations to the producing plugin.
- [ ] For each tool record tested versions, inputs, expected outputs, unavailable states and a representative scientific regression.
- [ ] Verify roles and identity across results, preserve original artifacts and warnings and keep engine-specific behavior outside core. Report unqualified platforms explicitly.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify reusable workspace capabilities against installed CADDForge workflows`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

### Producer isolation

On Python 3.12.16 with Core ef911612, Descriptors 3d0e1394, MD 950f3687
and Docking 64ef4cd7, tests.support.host_molecule_availability verified
that six molecular tools lacking Host contracts remained unavailable while
PheSA stayed discoverable. The MD and docking wheels were installed for
discovery without optional engines. Keep #324–329 and #337–339 open
pending contracts and positive scientific checks. See idorsia/caddforge-md#7,
#8 and #9 in that repository, idorsia/caddforge-docking#1 and
idorsia/caddforge-descriptors#2.

## Initial tool inventory

Local Linux x86-64, Python 3.12. Pinned installations are isolated. Each
linked plan records the producer revision and limits where a probe ran.
None of these checks certifies a published combination, GPU, scheduler,
another OS or the accuracy of an engine. A missing contract means discovery
withheld execution. An open case lists the expected check only.

| Tool | Input and observation | Evidence or remaining gate |
| --- | --- | --- |
| datascience/csv-scatter | Managed CSV, filtered points and reports | [Installed](issue-323-tables.md) |
| datascience/distribution-diagnostics | Eight values, retained quantile plot on reopen | [Installed](issue-323-tables.md) |
| descriptors/ani-psa | Pentanol and ethanol, recalculated averaging in Å² | [CPU, weight access caveat](issue-326-molecular-states.md) |
| descriptors/ani-conformers | Four regenerated records, ranks, selective import | [CPU](issue-326-molecular-states.md) |
| descriptors/cluster-molecules | Repeated labels, skipped second seed, exact parent links | [Installed](issue-326-molecular-states.md) |
| descriptors/dimorphite | Four states and a failed seed, no 3D claims | [Installed](issue-326-molecular-states.md) |
| descriptors/phesa | Edited reference and ordered candidates, stereo, failed row, undo | [Installed, corrected producer](issue-322-phesa.md) |
| docking/unidock | Flexible receptor pairs with separate bytes | [Fixture, GPU unavailable](issue-338-unidock.md) |
| docking/idockya | Separate native ligand and one pose per success | [Java CPU](issue-339-idockya.md) |
| docking/gnina | Two poses and a score-only row | [Command fixture](issue-337-gnina.md) |
| fep/rbfe | Network planning and reviewed reuse | [Installed plan and reuse review](issue-340-hybrid-rbfe.md) |
| fep/openfe-abfe | Coupled schedules, repeat diagnostics and uncertainty | [Installed review and synthetic repeats](issue-330-protocols.md) |
| fep/openfe-rbfe-septop | Edited transformation and review | [Installed plan and reuse review](issue-341-septop.md) |
| md/openbpmd | Prepared system and replica manifest | [Missing contract](issue-327-trajectory-results.md) |
| md/trajectory-analysis | Paired recording and time-series columns | [Missing contract](issue-328-trajectory-reuse.md) |
| md/plain-md | Prepared system and timed recording | [Missing contract](issue-327-trajectory-results.md) |
| md/fix-structure | Capped peptide, heavy atoms and normalization | [Installed](issue-324-transformations.md) |
| md/center-and-align | XTC and DCD, mapped atoms and native times | [Installed](issue-327-trajectory-results.md) |
| md/extract-frames | Selected original frames 1 and 2, steps and coordinates | [Installed](issue-328-trajectory-reuse.md) |
| md/cluster-representative | Rank, population and exact archive member | [Installed](issue-328-trajectory-reuse.md) |
| md/grand | Complex and template constraints | [Validation only](issue-329-spatial-inputs.md) |
| md/inducia | Query, reference and box conflicts | [Validation only](issue-329-spatial-inputs.md) |
| md/minimize | Capped peptide and ethanol, nine atom links | [CPU, iteration limit](issue-324-transformations.md) |
| md/gamd | Biased trajectory, topology and clock | [Missing contract](issue-327-trajectory-results.md) |
| md/gamd-analysis | Bias records and units | [Missing contract](issue-328-trajectory-reuse.md) |
| ml/simple-gp | Reordered IDs 003 and 001 with predictions | [Installed](issue-332-models.md) |
| ml/pca | Variance ratio 0.9 | [Installed](issue-332-models.md) |
| ml/model-zoo | Ridge predictions 5.8 and 2.6 | [Installed](issue-332-models.md) |
| ml/model-factory | Ridge predictions and model identity | [Installed](issue-332-models.md) |
| ml/explore-classifier | Issued classifier and threshold derivative | [Finite alternative only](issue-342-classifier.md) |
| ml/annalog | Duplicate seeds, 40 generated 2D records | [CPU](issue-332-models.md) |
| qm/transfer-free-energy | Methane and ethanol conditions, units and sign | [CPU, native instability](issue-333-scalars.md) |

MD discovery used the [MD #11 build](issue-328-trajectory-reuse.md). Five
missing contracts were reported independently of the seven available tools.

## Published wheels on Linux x86-64

Client 936f1972, Python 3.12, Host API 1.0. Selective combinations only.
The six base pins are in the [progress record](../PROGRESS.md). The
additional PyPI wheel versions, tag commits and SHA-256 digests follow.

```text
caddforge-docking 0.9.0 ceb9a59745379ca75ce2c90c9e72c2a200500e5b 44b40483a043395fae0e0e87e2f95a2ade12b43c99564bd0c71fb96559f3a7c8
caddforge-fep 0.12.0 8864fcc8cd99fab50884778b063f606d78ea7727 161c5dc9b45ebfb6e12edaa83c0f1dadf1e8e87d5888c601feaaae1c6e4892d2
caddforge-md 0.16.0 71bdf9261d1325353abaa4a9d83a6216e94c8812 f74ed004aa19cc1dfc5af8d153b68de1c09d5252ac5b7901693e6481bbf7a54b
```

- Chromium installed Descriptors and GUI, discovered PheSA without restart,
  and tested ordered roles, import and undo. Cluster and variant links,
  draft save and resume, pipeline restoration, retained classifier reuse
  and distribution diagnostics passed. The first editor save assertion
  timed out under load. All five cases passed on the unchanged rerun.
  ANI was excluded from this published-wheel run.
- A restricted MD and Docking environment passed DCD and XTC time mapping,
  frame extraction and representatives, repair, bounded CPU minimization,
  native Java iDockYa paired scenes and fixture pose checks. UniDock was
  blocked. GNINA was simulated. GRAND and Inducia validation did not
  execute either engine. The environment lacked caddforge-unidock-tools,
  pdb4amber, plumed and gemmi. This is partial evidence only.
- FEP on a Python overlay failed local readiness. A fresh locked Conda
  environment with OpenFE 1.13.0 passed absolute review, invalid temperature
  and schedule rejection, SepTop and Hybrid network planning, editor scope,
  frozen network reuse and changed overrides. No sampling. Pip reported
  missing openff-forcefields despite a Conda record for 2026.11.0.
  Keep the metadata warning visible when reproducing this combination.

These runs do not qualify the entire bundle, a GPU, a live scheduler or
production deployment. The Core declaration for pipeline/run still lacks
a Host execution contract.

## Lifecycle checkpoint

Pinned Core 0.28.0, MD 0.17.0 and FEP 0.13.0 builds extend the
earlier evidence. Keep published wheel checks separate.

- Preparation review rejected a missing dependency and accepted the
  cofactor case with AmberTools. Retained minimization output matched
  31 atoms including nine ligand atoms. Both pocket fixtures linked
  the selected atom to the corresponding output and original frame.
  Partial correspondence remains visible. No live cofactor minimization
  or pocket simulation was run in this check.
- Recorded Plain MD, GaMD and OpenBPMD outputs passed extraction and
  native attachment with mapped steps and times. Swapping replica inputs
  failed even with identical bytes. For JSON topology or conflicting
  native clocks, extract all atoms with the producer before attaching.
- Recorded free-energy tables with 12, five and zero rows survived two
  archive restores. Keyboard checks covered series and matrix disclosure
  in light and dark layouts. No live sampling was attempted.
