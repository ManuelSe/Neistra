# Protein PDB hydrogen connectivity fixtures

`3tda-prepared.pdb` is the prepared [3TDA structure](https://www.rcsb.org/structure/3TDA)
supplied with issue #172. One provenance remark was omitted from the
regression copy. All atom records, coordinates and connectivity records
match the supplied bytes. The deposited structure is experimental.
The preparation and its hydrogens are modeled.

The copy has SHA-256
`2cfbb7d85cf7726fddd3644c5ba8d133acc9e07fb093ffe91b27ec01c831341f`.
OpenMM 8.4 PDBFile topology and a fixed-column coordinate audit independently
agreed on every hydrogen parent. Sorting all 3,751 pairs numerically by PDB
serial and writing each as `hydrogen,parent\n` yields SHA-256
`a1a8ddc2c3aaea2533bacd2d5d2bed89e0b9067394b8ad9e87fe28e5f5f1e304`.

`rdkit-agst.pdb` is a synthetic Ala–Gly–Ser–Thr peptide from RDKit 2026.3.4.
The browser uses a frozen output of `Chem.MolToPDBBlock(mol, flavor=2)`
after `Chem.AddHs(Chem.MolFromSequence("AGST"), addResidueInfo=True)` and
`AllChem.EmbedMolecule(mol, randomSeed=82)`. The adapter test produces the
same kind of input and compares it with the graph before export.
