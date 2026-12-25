# Ligand superposition

Use a fixed ligand to compare observed poses. Similarity of aligned compounds
cannot establish a binding mode, binding affinity or biological activity.

## Inputs and coordinates

A mobile must be a connected standalone small molecule. The reference can
also be a specific ligand inside a complex. The complex stays fixed. Use
3 to 128 heavy atoms and at most 384 total atoms per ligand. Supply spatial
coordinates, resolved sites, supported bond orders, charges and isotope
evidence. Ordinary terminal hydrogens travel with a pose. Scores use heavy
atoms. Models with missing sites, separate fragments, radicals or unsupported
hydrogens can fail. No chemistry or protonation edits are made.

Methods that need an embedded graph reject external bonds. If its current
graph is incomplete, a verified complete component dictionary match can
supply a comparison hypothesis for the observed sites. Charge and hydrogen
state can differ from the bound system. A warning identifies this assumption.
Explicit edits take precedence. Manual reference picking can instead use the
observed sites directly without interpreting the embedded chemistry.

Rigid fitting uses active conformations and applies one proper rotation and
translation to all mobile conformers. The graph and original files stay
unchanged. Supplied tetrahedral and E/Z intent is checked against geometry
in every frame. Reflections and underdetermined fits are refused.

## Atom mappings

- **Identical** compares stereochemical graphs, including isotope and hydrogen
  inventories, and tests up to 128 heavy-atom mappings for equivalent sites.
- **Common scaffold** searches for one maximum connected substructure by
  atom count, matching element, formal charge, bond order, ring context and
  stereo. Rings must be complete. The search stops after one second and a
  timeout discards partial results. Check up to 32 embeddings on each side
  and compare at most 128 distinct valid mappings. Equally large alternative
  scaffold graphs can exist. A truncated comparison may miss a better pose.
- **Manual pairs** uses the chosen correspondence, even for different elements.
  Choose at least three distinct noncollinear heavy atoms on both sides.

A mapped fit minimizes unweighted RMSD in Å over the specified pairs,
without rejecting outliers. Lower is closer. Inspect the pairs and both
heavy-atom coverage fractions. The lowest RMSD wins among admitted mappings.
Ambiguity, RMSD above 2 Å and coverage below half on either side are review
prompts. These are practical thresholds and have no statistical significance.
