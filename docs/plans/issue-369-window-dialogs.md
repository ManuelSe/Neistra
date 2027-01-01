# Issue 369 — Unify specialized dialogs, confirmations, warnings and docked panel headers

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #369](https://github.com/ManuelSe/Neistra/issues/369) is an essential checkpoint of the
[window program](issue-360-windows.md). Its invocation, branch, review,
compatibility, rollback and publication terms apply here.
Prerequisites are #365, #366.

## Retain explicit choices, compact drawers and resizable dock regions

- Use the shared header for movable input dialogs, destructive confirmations, scientific warnings and recovery prompts. Keep blocking interactions modal and omit unnecessary controls.
- Cover custom ligand dialogs, nested reviews and compact drawers. Match existing docked panel header styling and appropriate resize and collapse behavior.
- Verify keyboard dismissal, cancel versus confirm, focus return and no click-through. Document any remaining exceptions. Leave transient notices and popovers lightweight.

## Evidence required

Run `corepack pnpm exec playwright test ligand-designation-access.spec.ts entry-menu-accessibility.spec.ts --workers=1`
with the isolated environment from the parent. Extend coverage for the criteria
above and link route evidence and limitations here before accepting this step.
Use `feat(windows)` for the checkpoint and record its identity in the program ledger.

## Progress

Web type checking and 121 focused ligand designation and property tests passed. Both nested management keyboard routes passed. Final browser accessibility checks continue under #370 and #373.

### Adoption

The compact shell delegates to the same Project browser, Ligand information
and lower panel dock headers as desktop. Preserve the shell's focus trap and
existing splitter and rail controls. The sequence and trajectory docks keep
their own collapse and timeline controls. Both custom ligand dialogs now
use a configuration frame with their existing close and focus callbacks.

The inventory sweep also found alignment recovery after interrupted publication.
This nonmodal fallback uses a movable prompt without a close action. The user
can check status while preserving the unresolved edit. The two trajectory
jump inputs and the installed run cancellation prompt omit sizing controls.
