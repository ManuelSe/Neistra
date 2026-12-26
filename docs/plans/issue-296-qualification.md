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

Intake only. Implementation, validation, review, publication and closeout pending.

### Producer isolation

On Python 3.12.16 with Core ef911612, Descriptors 3d0e1394, MD 950f3687
and Docking 64ef4cd7, tests.support.host_molecule_availability verified
that six molecular tools lacking Host contracts remained unavailable while
PheSA stayed discoverable. The MD and docking wheels were installed for
discovery without optional engines. Keep #324–329 and #337–339 open
pending contracts and positive scientific checks. See idorsia/caddforge-md#7,
#8 and #9 in that repository, idorsia/caddforge-docking#1 and
idorsia/caddforge-descriptors#2.
