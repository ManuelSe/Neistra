# Selection styling

New structure imports open in Lines with all components enabled. Isolated
atoms have a cross. Change the representation in viewer controls. Reopening
a project or recalling a scene uses its saved display.

Select atoms, residues or entries, then activate **Style selection** in the viewer
toolbar. The palette stays open while you pick atoms, change selection in other
panels, or move the camera. Its count always describes the current selection.

- Click a representation illustration to apply it. Atom detail and polymer are
  independent channels. A solid pressed button applies throughout the selection;
  a dashed border and dash mark partial membership. Unavailable polymer styles
  have a **Why unavailable?** disclosure explaining their complete-residue rule.
- The channel summary distinguishes entry defaults, explicit overrides, mixed
  assignments and atom-detail hiding. It describes saved display intent, not a
  guarantee that geometry is currently rendered. **Backbone trace** is the
  existing polymer trace representation; its stored identifier is unchanged.
- For a partial supported-residue selection, explicitly preview expansion to
  complete residues and accept it before applying a polymer style. Expansion
  uses the central selection and includes hidden atoms; it never edits chemistry.
- Use **Hide** in Atom detail to hide the selected atoms and incident bonds.
  Use **Hide** in Polymer to hide Backbone or Cartoon for the selected complete
  residues. **Show** removes the local hide mask and restores the saved style
  in that channel. A dashed tile indicates mixed visibility. The other channel
  and surfaces have their own visibility. Entry, component, isolation and
  hydrogen settings still govern display, and hidden atoms remain selectable.
- Open **Appearance** under Atom detail or Polymer to see its effective color
  theme and opacity. Choose a theme, enter opacity from 0% to 100%, or choose
  **Inherit** for either property. **Apply** saves both changed properties in
  one action. **Cancel** or Escape discards the draft. Changing the target
  closes a draft that belongs to the earlier selection.
- **Carbon only** is selected when the application starts. Choose **All atoms**
  or **Carbon only**, then click a color swatch. Mode changes alone do not alter
  atoms. Carbon-only uses the chosen color on selected carbon and element colors
  on other selected atoms; outside atoms are unchanged.
- Open **Custom…** to choose a custom color and press **Apply color**. The coloring
  mode is remembered across palette and project changes for the current application
  run, then resets to Carbon only after reload. The custom color is remembered only
  while the palette is open and resets when you reopen it.
- Use **Reset representation** to return the two representation choices to
  their entry defaults and show atom detail. The channel resets handle local
  polymer hiding, theme and opacity. The quick color reset restores its underlying
  theme, including removal of explicit element overrides.
- Channel resets return the target to its entry representation, remove that
  channel’s hide mask and clear its local theme and opacity. Reapplying an
  already-visible assigned style or resetting an already-default target
  preserves revision, dirty state and Redo.
- The prominent **H** icon, below Atom detail and before Polymer, switches between
  **All** and **Polar** hydrogen preferences. A check means All; a dash means
  mixed effective preferences, and clicking mixed chooses All. Its tooltip gives
  the current mode and next action. The separate reset restores entry inheritance.
  Keyboard users can press Enter or Space; focus stays on the action while saving.
- Hydrogen targets include existing selected H and existing H directly bonded in
  the current graph to selected heavy atoms, including hidden H. The molecular
  selection is unchanged. Missing bonds are not guessed and missing hydrogens
  are not created. Master hydrogen, entry/component visibility and isolation still
  apply. Preferences can be edited while the master switch is off. Loading,
  unavailable structure data and a valid target without existing H are distinct
  disabled states; hydrogen help explains the scope.
- Open **Expand by distance** to search included workspace entries,
  with a positive cutoff. The default includes complete residues within 5 Å.
  Choose matching atoms to limit newly added atoms to the cutoff.
  The search preserves seeds, assumes a common Cartesian frame, and can be cancelled.

Representation, visibility, color, opacity and hydrogen edits use undo/redo.
While an action is pending, its target remains the selection captured at activation.
You may change the selection, but further palette mutations wait until it finishes.
Errors for an older target are labeled **Previous selection**. Empty selection
keeps the palette open with its actions disabled.

Hydrogen targets are captured against the current selection, project epoch and
entry artifacts. If those change before dispatch, the action is refused rather
than applied to a different selection. Already dispatched actions retain their
captured target; revision conflicts use the existing refresh/retry feedback.

Close with the close button, toolbar toggle, or Escape while focus is inside the
palette. Outside clicks do not close it. Switching projects closes it. Help and
secondary actions use keyboard-operable disclosures. On narrow screens the palette
sits at the bottom and scrolls; the rest of the workspace remains available.

## Visual comparison

These actual 1366×768 browser captures use the same ethanol/hidden-copy fixture.
The original 460×680 dialog hid color controls below its initial scroll position;
the compact 340 px palette exposes representation and color controls immediately.
Scientific rendering, data and control behavior are verified separately from these
screenshots; the expanded instructions are intentionally not always visible.

| v0.6.0 | Compact palette |
| --- | --- |
| ![Original styling dialog](assets/selection-styling/before-desktop.png) | ![Compact styling palette](assets/selection-styling/after-desktop.png) |

Additional capture: [Pixel 7, dark](assets/selection-styling/after-mobile-dark.png).

Qualification uses pinned Chromium/SwiftShader and Pixel 7 emulation, light/dark
and actual 100%/200% desktop zoom. It does not establish physical-device or other
browser support. These v0.6.1 comparison captures predate the later surface and Hide/Show additions.
The compact-layout release itself added no persisted setting or public API; current
surface and visibility behavior is described here. No presets or hover previews are added.

## Independent surface objects

Use **Surface → Create** for captured fragments and **Manage** for saved objects.
Repeated creation makes distinct objects; selections spanning entries create one
object per owner atomically. Entry surfaces come from Display; protein pockets
come from Surface options. The manager provides whole-object activation, independent
appearance, source selection/replacement, visibility, removal and per-object status.
Molecular selection remains separate from object activation. See the current
[surface workflow](SURFACES.md) for controls, source scopes, scientific limits,
compatibility and rollback. Historical singleton Add/Remove controls are retired.


## Hiding, saving and exporting

Atom detail hiding suppresses atomic representations and atom labels, including
bonds incident to hidden atoms. Polymer hiding suppresses the selected traces.
Residue and chain labels, measurements, atom references, supplied conformers,
coordinates and bonds remain available. Surfaces keep their own display settings.

Hidden IDs survive undo/redo, saved scenes, checkpoints/restart, duplication and
project archives. Deleting atoms prunes the mask with undo support; adding atoms
does not hide them automatically. Hierarchy, sequence, queries and saved selections
remain ways to select hidden atoms; visible polymer/surface picks can select them.

**Visible** molecular export still exports complete visible entries. Project
archive schema 4 preserves the new local appearance in entries and named scenes.
Older readers may refuse these archives. Projects representable with the previous
archive schema continue to export in that format. Both archive suffixes use the
same rules.

## Saved protein pocket views

Choose **Surface options → Pocket…** to create a new owner-bound view from captured
seeds and radius (default5Å). Each creation makes another independent object. Edit
existing radius/seeds in **Manage surfaces**, and use **Select source atoms** to
select complete protein calculation context rather than seeds. Multiple pockets,
fragments and entry surfaces coexist. Saved definitions survive scene/history,
checkpoint/restart/duplication and archives. Hidden seed coordinates remain valid;
previews hide obsolete dependent patches. See [Surfaces](SURFACES.md) and
[scientific limits](SCIENTIFIC_LIMITATIONS.md#protein-pocket-geometry-issue-36).
