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
in every frame. Underdetermined fits are refused. A mapping that favors a reflection
is fitted by the best proper rotation instead. Inspect the remaining
displacement, particularly when comparing different torsional states.

## Atom mappings

- **Identical** compares stereochemical graphs, including isotope and hydrogen
  inventories, and tests up to 128 heavy-atom mappings for equivalent sites.
- **Common scaffold** searches for one maximum connected substructure by
  atom count, matching element, formal charge, bond order and ring context.
  Each mapping must preserve tetrahedral orientation and the relative
  sides of paired substituents at double bonds. A priority change can
  reverse E/Z labels even when those sides agree. If no compatible mapping
  survives, the search does not retry with a smaller scaffold. Rings must be complete. The search stops after one second and a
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

## Overlap methods

Overlap scores range from zero to one. Higher means closer overlap for
that objective. Never compare unlike scores or read a feature score as
an atom RMSD. These searches are approximate and can miss orientations.
Symmetry and similar principal dimensions can make orientation ambiguous.

- **Shape** uses RDKit shape alignment with colors disabled. The score is a
  Tanimoto overlap of heavy-atom Gaussian volumes. It can be high even when
  chemical groups at corresponding positions differ.
- **Shape + features** gives equal optimization weight to shape and
  same-family Gaussian feature overlap. Each feature uses a 1 Å radius.
  Inspect the two Tanimoto scores separately. A zero self-overlap or no
  shared families makes this method unavailable. Shape below 0.5 or feature
  overlap below 0.25 prompts review.
- **Pharmacophore** fits three noncollinear same-family feature pairs,
  then matches sites one-to-one within 1.5 Å. Maximize the count and break
  ties by minimum summed separation. The score is twice the matched count
  divided by the sum of both site counts (Dice coefficient). Search at most
  8,192 candidate triplets and 256 valid fits with up to 64 sites per side.
  Triplet sides must differ by at most 1.5 Å. Check warnings for truncation
  and competing orientations. This is a point match without directional
  constraints or excluded volumes.

Both chemical methods use the installed RDKit BaseFeatures definitions for
hydrogen-bond donors and acceptors, aromatic rings, positive and negative
ionizable groups, and individual hydrophobic sites. Feature positions use
the definition's weighted atom centers. One atom can contribute to multiple
families. No new protonation or tautomer state is generated. Check hydrogen
state, formal charge, valence and aromaticity before interpreting the result.

## Automatic selection

Choose a method separately for each mobile, in this order.

1. Use Identical for matching stereochemical graphs.
2. Otherwise choose a Common scaffold if a proper fit covers at least
   four heavy atoms and at least half of each ligand.
3. Otherwise try Shape + features when at least three same-family site
   pairs are possible and chemical overlap can be scored on both sides.
4. Use Shape if feature support is limited. Stereo and isotope differences
   on an otherwise matching graph rule out a chemical mapping.

An incomplete chemical input or a search timeout requires review. Automatic
does not silently substitute geometry in those cases. See Details for the
reason, mappings and method-specific scores. Choose another method explicitly
to test an alternative. This policy never ranks unlike scores against each other.

## Flexible fitting

Flexible mode replaces only the active mobile conformation. Other conformers
remain in their previous positions. Review the change before applying. The
internal change is the RMSD in Å between corresponding heavy atoms of the
input and proposed conformations after removing rigid motion, without any
symmetry reassignment. An alternative conformation need not improve the
original rigid score. Undo restores the previous stored coordinates.

All methods accept Flexible for supported molecules. Choose 1–16 samples
(default 8). Require 1–12 strict RDKit rotatable bonds, at most 64 heavy
atoms, no perceived rings of nine or more atoms, resolved stereo and
complete MMFF94 parameters. Do not reintroduce intentionally removed
hydrogens. Ordinary implicit hydrogens are added only on a disposable copy
for sampling. Keep the assigned method and admissible atom correspondences
fixed across the search. Manual pairs remain constraints on the final fit,
not fixed positions during energy minimization.

Each attempt uses single-thread ETKDGv3 with chirality enforcement, at most
100 embedding iterations and seed 269 plus the zero-based sample index.
MMFF94 minimization must converge within 300 iterations. Reject changed
stereo, unchanged internal geometry (below 0.0001 Å RMSD), unsupported
fits and poses above the lowest converged sample by more than 10 kcal/mol.
Select the lowest mapped RMSD or highest applicable overlap score, using
equal shape and feature weights for the combined method. Break ties by
lower sampled energy. Repeated conformers may occur. Details reports the
RDKit version, seed, counts and any rejections. No usable conformation
means a failure. No rigid result is substituted.

These are bounded exploratory samples in isolation. Relative energies
screen grossly strained poses within this search. They are not binding
energies or equilibrium populations. Results may vary across library
versions. Cancel an in-progress preview to stop the batch.
