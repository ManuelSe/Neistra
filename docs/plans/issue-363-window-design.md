# Issue 363 — Design the common title bar, window states and controls

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #363](https://github.com/ManuelSe/Neistra/issues/363) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #362.

## Compare real content and long titles with active, inactive, hover, disabled and focus examples

- Show compact headers with optional tool icon, legible title, aligned controls, subtle boundaries and restrained active/inactive treatment. Keep movement arrows out of normal view.
- Provide rendered examples for scientific tools, large settings, information panels, blocking dialogs and compact layouts. Include long titles, warnings and disabled controls.
- Review both themes, hover, focus, keyboard, touch targets and 200% zoom. Specify which controls each category offers and how they behave.

## Evidence required

Run `corepack pnpm exec playwright test workspace-panels.spec.ts viewer-warning-details-zoom.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

See the pilot evidence below. Full migration and final qualification remain open.

## Rendered pilot

Keep the tool icon optional. Let names and descriptions wrap and keep the
trailing controls together. Show a small active tint and a separate inset
keyboard outline. Place companion and workflow actions before the window menu,
collapse, maximize or restore and close. Keep directional controls behind the
ellipsis. Use the same order after wrapping. Preserve 44 px targets on touch
and compact screens. Small prompts show only the menu and close. Their footer
owns explicit cancellation and confirmation. Large blocking windows keep
modality, including while folded. Docks keep their axis and existing actions.

| Real content | Light | Dark |
| --- | --- | --- |
| Selection with keyboard focus | [Desktop](../assets/windows/pilot/desktop-light-selection.png) · [320 px](../assets/windows/pilot/compact-light-selection.png) | [Desktop](../assets/windows/pilot/desktop-dark-selection.png) · [320 px](../assets/windows/pilot/compact-dark-selection.png) |
| Settings with hover and disabled Save | [Desktop](../assets/windows/pilot/desktop-light-settings.png) · [320 px](../assets/windows/pilot/compact-light-settings.png) | [Desktop](../assets/windows/pilot/desktop-dark-settings.png) · [320 px](../assets/windows/pilot/compact-dark-settings.png) |
| New molecule with initial field focus | [Desktop](../assets/windows/pilot/desktop-light-input.png) · [320 px](../assets/windows/pilot/compact-light-input.png) | [Desktop](../assets/windows/pilot/desktop-dark-input.png) · [320 px](../assets/windows/pilot/compact-dark-input.png) |
| Structure warnings | [100%](../assets/windows/pilot/light-100-window.png) · [200%](../assets/windows/pilot/light-200-window.png) | [100%](../assets/windows/pilot/dark-100-window.png) · [200%](../assets/windows/pilot/dark-200-window.png) |

The first zoom run exposed a 32 px Close control. The compact rule now
includes fine pointers. The existing warning accessibility and actual zoom
checks passed after correction. Selection and Settings keep the controls
together on the second line at 320 px. Check longer titles again during
the movement and ligand migrations. Retain compact inspection as a workflow
state separate from ordinary collapse.
