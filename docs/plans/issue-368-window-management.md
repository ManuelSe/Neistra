# Issue 368 — Migrate management, Settings, project and file workflows to the shared window

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #368](https://github.com/ManuelSe/Neistra/issues/368) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Retain long lists, selected files, validation and footer access during resize

- Cover project browser and creation, Settings, plugin management, compute, import/export, archive and trajectory workflows, file browsers and their nested windows.
- Resize, move and maximize with realistic content. Keep validation, action buttons and long lists usable while preserving drafts, file choices and focus.
- Check desktop and compact paths and record visual evidence. Keep the plugin catalog and authentication redesign in the administration program.

## Evidence required

Run `corepack pnpm exec playwright test project-lifecycle.spec.ts export-archive.spec.ts workspace-trajectory-storage.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

The [route register](issue-362-window-inventory.md#baseline-route-register)
covers Projects and creation, imports, exports, archives, Settings,
trajectory pairing and file browsers, plugin management and Compute
(rows 1–2, 8–15 and 22–23). These flows use the shared blocking host.
Project creation retains its smaller prompt controls. The docked project
browser and compact drawer use the dock header under #369.

The [import regression](../../tests/e2e/window-management.spec.ts) passed
on both [desktop](../assets/windows/management/import-desktop.png) and
[compact touch](../assets/windows/management/import-compact.png) Chromium.
Before the scroll correction a 360 × 700 window with 12 files scrolled
the complete header out of view when the footer received focus. Now the
body scrolls independently. The test exercises a real malformed PDB,
12 further files, a changed inference option, keyboard resize and movement,
collapse, maximize and exact restoration. The error and Restore remain
visible with Try again focused. Removing the invalid file and cancelling
returns focus to the launcher with no entries or revision change.

All four new management cases passed. From Jobs on desktop and in the
compact drawer, keyboard activation of Manage plugins and Compute focuses
the empty key field. Connect stays disabled after maximize. Escape returns
focus to the correct launcher. Neither flow used operator credentials or
changed the installation.

The three existing suites above passed 12 cases with five existing platform
skips. Nested Settings, the folder browser and retained trajectory choices
passed on both devices. The remaining desktop export case reached the
60-second timeout at different steps on the loaded host.
An isolated rerun with a diagnostic 180-second timeout passed in 55.5
seconds. The next standard run timed out again during entry visibility
changes. Standard release qualification remains outstanding.

The integrated desktop export rerun passed under the standard 60-second
deadline in 16.7 seconds. The full release campaign has separate evidence.
