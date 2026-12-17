# Issue 203 — Inclusion across workspace operations

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #203](https://github.com/ManuelSe/Neistra/issues/203) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## A1 — Essential outcome and acceptance

Prerequisite — C0.

Separate row management from explicit molecular selection. Keep rename, organization, deletion, inclusion, duplicate, original downloads and archives. The owner also keeps All and Selected exports and project-wide descriptor filtering. Isolate filter demand from inspector and viewer admission. Visible export requires inclusion. No other excluded molecular source is authorized.

Audit API reads, commands and background publication alongside App state, projection loading, picking, components, sequence, selection tools, ligands, property demand, measurements, geometry, styling, editing, jobs, minimization, interactions, surfaces and indirect dependencies. Check every source, including fixed context and captured seeds. Prune transient selections, previews and stale picks immediately. Suspend saved dependent displays with a reason and recovery. Never redirect pending work. Keep assignments, settings, history and saved definitions recoverable.

Compare overlapping A/B plus distant C with A/C alone after exclusion of active B. Include pending work and exclude/reinclude races, excluded inspection beside a valid target, direct commands, empty workspace, reopen, hidden hydrogen chemistry and both approved project exceptions. Verify no excluded projection fetch or cached hit.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_selection_visibility.py tests/integration/test_selection_edits.py tests/integration/test_interactions.py tests/integration/test_pocket_surfaces.py tests/integration/test_archive_roundtrip.py
corepack pnpm --dir apps/web test -- selection-expansion interaction-target pocket-inputs ligand-designation-controls
corepack pnpm exec playwright test tests/e2e/synchronized-selection.spec.ts tests/e2e/selection-tools-operations.spec.ts tests/e2e/entry-filters.spec.ts
```

Expected commit — `fix(workspace): restrict molecular operations to included entries`.

## Progress

C0 planned against `1f177d06`.

A1 implements D-278. The name selects a project row. The separate pointer
selects molecular atoms. Project filters declare their demand explicitly.
The viewer subscribes to included projections and suspends dependent pockets
and measurements. Exclusion retires transient operations, drafts, affected
jobs and inspector leases. Publication checks use the committed revision,
including on rapid exclusion and reinclusion. Undo and Redo refresh under
the publication lock. Scene recall restores eligible selection only for the
committed revision, project visit and current camera intent.

Interim architecture review found stale history, scene selection and loaded
minimization context defects. All three were corrected and reassessed.
Both history regressions failed before the fix. Verification included 119
history and compatibility tests with 44 frozen originals, 117 scope and
filter checks, 95 minimization and structure-loading tests, and 12 job
tests. Counts from different runs overlap. The full release and specialist
gates remain outstanding for the integrated unit.

The extended A1 pytest command passed 191 tests including viewer state
and the new workspace and ligand scope suites. The complete web suite
passed 3,918 tests in 201 files with six workers after updating the strict
filter request witnesses. Concurrent runs with default worker counts
also exposed timeout contention. Timeouts and assertions are retained.
Lint, type checks, production build and whitespace checks passed.
Playwright covered filters and selection tools on both profiles. The
desktop synchronized workflow passed after an explicit atom selection
replaced a management row click. Desktop and mobile movement passed four
cases. Desktop scene recall verified the saved selection after reload.
The broader browser check passed 41 with seven existing profile exclusions.

The A1 implementation is `d2ee6331`. The additional export regression
compares two-record SDF bytes before and after exclusion, checks no
structure reads and verifies zero selected atoms. Running it separately
keeps the original export deadline. Both profiles passed, as did the
original desktop export case. The updated measurement, sequence, editing
and hierarchy checks passed all ten applicable profile cases.

A wider integration run found one disposable worker control that submitted
its bulk filter request without the new scope. Its 1,000-row staging case
passed after declaring project-filter demand. The worker still runs through
the API, actual scheduler and original order and cleanup witnesses.

The retained-store readers now create measurements with included anchors,
then suspend them by exclusion. Checks cover exact persisted order, history,
recovered coordinates and remapped imports. Rich-project operations explicitly
include the receptor after verifying saved scenes. All ten reader diagnostics
passed across the v0.45.0 and development runtimes, including both archive
suffixes. The measurement regression, focused lint and gate type checks passed.

An exploratory suite with a forced data directory stopped before completion.
The migration tests require their own stores. All 133 passed when rerun with
their fixture-managed paths. Six worker failure tests passed in isolation
after concurrent browser contention. Integrated release checks remain pending.

A second integration review found three edge cases. A first modified
row action now extends the highlighted rows without changing molecular
selection. The Properties table releases trailing structure subscriptions,
including on transition to an empty workspace. D-281 keeps uncertain edit
recovery available after exclusion. Regression tests reproduced dropped
rows and two retained observers before correction. The targeted navigation,
table and outline run passed 37 tests. All 23 edit-owner tests passed
including cached exclusion and reinclusion between review and Continue.
Both interim reviewers rechecked their findings.

In a private browser exercise, A plus a distant control served as baseline.
Both orders with overlapping B produced 55 B neighbors of a 12-atom seed
before exclusion. Excluding active B pruned selection. The 5 Å results
matched baseline by identity, with 50 nearby A atoms and 140 after residue
completion. The distant control contributed none. Both the warm-cache and
reopen checks observed zero excluded projection subscriptions, cache reads,
imperative reads or network requests. The excluded inspector allowed the
included target. Reinclusion recovered B. Original byte hashes matched.

Candidate `fa71526f` passed both earlier desktop failure points. The
1,000-entry performance client then submitted excluded bulk sources
without declaring its project-filter scope. Give only the five bulk
consumers, renewals and aggregate reads that explicit scope. Keep the
active edit and ordinary job on the included entry. The focused driver
needs the repository Python import paths for its fixture subprocess.
With those paths, all four repeated and distinct input cases passed on
desktop and mobile with the dedicated worker trace enabled.

Candidate `f80c3d9b` passed bulk performance but the selection prerequisite
test waited on a read from an excluded row. Invalidate the included target
in the real query cache without refetching. Both delayed success and
failure now exercise that prerequisite on desktop and mobile (four passes).

Additional browser diagnostics covered 202 cases. 174 passed initially,
18 were profile skips and ten failed. All ten passed in focused reruns.
Exercise revision recapture by locking the former target. Exclusion
retires the draft. Select atoms explicitly before inspecting details,
check Line and None channel defaults after reset, collapse controls for
the canvas pick and verify actual notice overlap on the narrow toggle.
Wait for the Projects dialog to return focus before closing Selection tools.

Surface checks retain a hidden but included seed and test mixed-owner
refusal, suspension and restoration. 34 passed initially with one profile
skip and one mobile failure. The native bond hit near an endpoint became
an atom during interaction. Require an unambiguous native hit on the
projected atom before replaying the exact click. Both profiles passed.
All test titles, deadlines and the profile inventory remain unchanged.

Candidate `416fa971` passed all 43 release steps, including 5,852 backend
and 3,933 web tests, 408 desktop and 349 mobile browser passes and 75
profile exclusions. Repeat inspection of all four inputs passed. The
architecture assessment found a delayed job admission gap. The regression
reproduced HTTP 201 for stale work before D-282. With revision capture it
receives 409 before and after an intervening structure edit. Neither
attempt creates jobs or events. Fresh submission uses the new artifact.
The browser refreshes the affected project without replay. Adopt the UI
suggestion to fill the atom pointer independently of row highlighting.
Eight job lifecycle and 46 web tests passed, along with lint on changed
sources, web type checking and 13 browser passes with three profile skips.
Requalify and repeat assessments on the new candidate.

After an interrupted run, `ab918a2c` passed 408 desktop cases before
mobile property timing failed during a compact edit. The trace showed the
expected value in the document before scrolling but no visible row after
scrolling. Opening the drawer focuses a control on the next frame. Wait
for focus inside the drawer before the measured scroll, preserving the
original clocks, thresholds and visibility checks. The focused mobile
case passed all five cold contexts and twenty paired edits.

## Delivered in v0.46.0

[Verified closeout for #203](https://github.com/ManuelSe/Neistra/issues/203#issuecomment-7818219166) ·
[Unit A release evidence](issue-202-workspace-ligands.md#unit-a-release-evidence)
