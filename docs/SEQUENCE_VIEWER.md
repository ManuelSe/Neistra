# Protein sequence viewer

The sequence area sits below the 3D canvas, above Properties / History / Jobs.
Every displayed protein chain has its own horizontal, nonwrapping row. Entry and
chain labels stay fixed. Scroll horizontally to move all rows together and
vertically to reach additional chains. The area initially accommodates up to
three rows and uses at most one-third of the available viewer region.
Drag the header grip to resize, or focus it and use Up/Down or Home/End.
Double-click the grip to restore the default height.

Use the header arrow to collapse or expand sequences. Close hides the area;
**Show sequences** in the viewer toolbar restores it. These controls are
independent of the lower panel. The expanded/collapsed/hidden preference is saved
in optional browser storage, not in a project or archive.

## Display and molecular identity

Rows follow application display settings: visible entries, protein visibility,
representations, atom-detail masks where applicable, and isolation. A row retains
the complete observed chain while any part of that chain is displayed. Visible
protein surfaces retain their source-chain context. Camera clipping, occlusion,
and cropped surface triangles do not change the listed sequence.

Only assigned protein chains appear. DNA, RNA, other polymers and unclassified
material remain accessible through Components and existing molecular tools.
Classification warnings remain available there and through the viewer's existing
warning/error information; the sequence does not reclassify molecules.

Standard amino acids use one-letter codes. Other residues retain recorded names.
Numbers use author numbering, then label numbering, including insertion codes.
If neither exists, an explicitly marked internal ID is shown. Gaps do not invent
missing residues, atoms, alignment columns or biological sequence. Hover or focus
a residue for its full recorded name, number, chain and entry context.

## Selection and keyboard navigation

- Click replaces selection with all existing atoms of the residue, including
  hidden members, without revealing them or changing the camera/picking mode.
- Ctrl/Cmd-click completes a partial residue or removes a complete residue.
- Shift-click adds the inclusive source-order range from the shared fixed start.
  Across entries, source components or chains, it adds only the target residue.
- Alt-click subtracts. Combined modifiers retain Alt, Ctrl/Cmd, then Shift
  precedence.

Viewer, Components and Sequence share the same selection and residue-range start.
Full and partial selections update together; partial coverage uses a dashed
border as well as the pressed/mixed accessible state.

Completely selected residues in Lines or Cartoon can show a passive outline
even when selected in Atom mode. In Residue mode, hover over a residue to
preview eligible atoms and their internal bonds, including side chains on
a ribbon. A single ion has no internal bond. Hidden atoms and atoms outside
isolation stay out of the preview. Residues already showing other atom
detail keep that representation. The
viewer information strip gives the residue name, author number with any
insertion code, and chain for a ribbon hit in either mode. Direct atom hits
give atom details. Selection and measurement readouts stay alongside them.

Tab reaches the active residue. Left/Right and Home/End move within its row;
Up/Down move between chain rows, clamping to an available residue. Enter/Space
selects with the same modifiers. Moving focus reveals its target without
selecting. Selections elsewhere do not automatically scroll the sequence.

Scroll and valid focus context survive responsive remounts within the current
project. Project changes and reload clear transient browsing and range starts;
saved selections/scenes retain their normal explicit reference contracts.
Updating or failed molecular projections cannot publish stale residue actions.

## Inspect a fitted alignment

After Quick Align or Apply, an expanded viewer shows **Alignment**. A closed
viewer stays closed. Use **Sequence** to return to the original chains.
The latest applied protein fit can reopen from local command history while
the reference and all outputs remain included with the same artifacts.
Aligned copies use their own identities. Undo, deletion, exclusion and edits
can make a result unavailable. Redo can restore it. A fit that changes no
coordinates has no new history record. Its correspondence lasts until the
project revision or visit changes. Portable archives omit command history.

Each reference chain starts a block marked **Ref**. Compare columns within
that block. Each mobile insertion gets its own space. A dash marks a gap
in the observed correspondence. A dotted underline marks an unpaired
residue. A solid underline marks a substitution. A cross marks a mapped
pair excluded from the fit. Focus or hover to see retained atom counts
and whether a pair had any fit atoms. Check the warning icon for hidden,
ambiguous or crossing pairs. A numbering jump alone cannot identify an
unobserved loop. The viewer uses the actual protein fit without realigning.

**Reveal selected residue** scrolls to the first selected residue in row
order. **Add counterparts** extends the selection across displayed structures
through unique reference pairs. A partially picked source stays partial.
Gaps and unverified pairs have no targets. Normal gestures remain local.

## Compatibility and limits

The viewer uses the read-only current alignment API and existing project
history. No new migration is needed. Sequence editing, reconstruction,
new alignment algorithms and deviation overlays are outside this workflow.
