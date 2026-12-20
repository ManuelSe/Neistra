# Issue [227](https://github.com/ManuelSe/Neistra/issues/227) — Make chemical assumptions easy to inspect, correct and undo

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

A scientist can work immediately with a plausible model, see what was assumed and correct it without first learning the implementation details.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Keep routine controls compact and icon-led. Use a small accessible indicator for inferred or capped chemistry, with details on demand. Avoid routine modal confirmations. Distinguish missing information, assumptions, explicit choices and real computational blockers.
- Explain changes at the affected atoms or bonds, including inferred order and charge, H additions/removals, external coordination and virtual caps. Make it easy to locate a site, change an assignment and return to automatic interpretation. Reuse existing editing controls where practical.
- Respect deliberate overrides. Show their consequences for geometry, properties and contacts immediately after commit. Undo and redo must restore both the decisions and their derived results.
- In the PN0 workflow, avoid presenting a routine coordination edge as a lost ligand. Verify the default view, expanded details, correction and recovery on desktop and mobile, keyboard and touch, both themes. Test genuinely ambiguous and contradictory evidence with clear next actions.
- Document the workflow and limits. Keep the separate interaction diagram #153 and general marker redesign #171 outside this work.

## C7 — Editing and ligand panels, selection, feedback, accessibility, help and browser coverage

Walk the integrated PN0 and ambiguous examples with keyboard and touch in both themes. Inspect, locate, correct, reset, cancel and replay. Verify focus, narrow screens and stale response recovery.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
corepack pnpm --dir apps/web exec vitest run molecular-edit-panel ligand-information-panel ligand-information-publications edit-api-contract
corepack pnpm exec playwright test ligand-information-access compact-edit-workflows
```

Expected commit `feat(editing): inspect and correct chemical assumptions`. Revert dependent checkpoints first.

## Evidence

C7 adds a revision-bound inspection and correction workflow documented in
[editing](../MOLECULAR_EDITING.md#check-and-correct-a-site). Details use
real endpoints and drill down from up to 200 prioritized sites. Larger
ligands support direct inspection of one or two atoms in the editor.
The integrated test exposed missing action forwarding through the
workspace, now corrected. Both PN0 edit routes passed on desktop and
mobile, covering keyboard and touch, light and dark, current drawing,
14 available values and charge pin/reset. All 26 focused browser checks
passed, as did 69 web tests and four API checks. Python emitted a threaded
fork warning. Web lint and type checks, Ruff and mypy passed.

## Release

[Closed with verification](https://github.com/ManuelSe/Neistra/issues/227#issuecomment-7880065898)
in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) through
[PR #228](https://github.com/ManuelSe/Neistra/pull/228).
Both 43-step runs passed. See the [integrated results](issue-220-working-chemistry.md#release-verification)
for compatibility and limitations.
