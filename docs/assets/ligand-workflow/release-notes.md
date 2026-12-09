# Neistra 0.41.0

The right pane now shows Ligand information. Open Selection tools from the
workspace to combine atom, residue, chain and structure selections with
predicate queries and distance operations. Selection tools can stay open while
you work in the workspace. Cancelling an operation preserves the prior
selection. The Edit tool now offers More editing tools with explicit molecule
and protein targets. Measurements, movement and Atom details have their own
workspace controls.

Coordinate cleanup preserves the source chemistry and fixed atoms. It
requires known charges, bond orders, and valid conformer geometry. Bond
rotation requires a known nonaromatic single bond. The source upload and
existing history remain available for these operations.

The information pane restores the reading position and disclosure choices for
the same ligand source. The collapsed pane remains operable by keyboard, mouse
and touch. Scientific warnings remain available during selection and editing.

This release removes the saved-selection controls and the standalone numerical
transform panel. Existing selection records, project archives and the underlying
APIs remain supported. The archive format and database schema are unchanged.
Existing-project name and description editing and a dedicated protein
superposition interface remain tracked as #165 and #164 respectively.

Release qualification covers reading supported archives in both directions with
v0.40.0, retained editing and property state, and desktop and mobile ligand
workflows. Selection timings describe the qualification host. Strict-host
latency targets require separate qualification.
