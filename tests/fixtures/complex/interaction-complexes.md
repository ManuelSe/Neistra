# Deposited protein–ligand regression complexes

These files are unmodified PDBx/mmCIF downloads from the [wwPDB archive](https://www.wwpdb.org/about/usage-policies).
Identifiers below use the author chain and residue numbering in the observed
coordinates. The fixtures complement prepared 3TDA and existing 1STP and 2REG.

| File | Independent evidence | SHA-256 |
| --- | --- | --- |
| [3hs4.cif](https://files.rcsb.org/download/3HS4.cif) | Human carbonic anhydrase II. Deposited local `metalc4`: Zn A301 ZN and acetazolamide A701 N1, 1.940 Å. Additional AZM sites distinguish otherwise identical residue names. Three histidines also coordinate the same Zn. The deposit and a free-component drawing do not establish the bound sulfonamide's hydrogen or charge state. [Entry](https://www.rcsb.org/structure/3HS4) | `84e006ac301979de150f351fdc235a97ba73bffec8514dfe6c96447517da91d6` |
| [1fjs.cif](https://files.rcsb.org/download/1FJS.cif) | Human factor Xa with noncovalent Z34. The primary publication describes a Trp215 aromatic stack and Asp189 salt bridge. The neutral CCD structure alone does not establish the ligand charge used in an ionic oracle. The deposit also contains a separate Ca site with explicit coordination. [Entry and primary publication](https://www.rcsb.org/structure/1FJS) | `749e29d07fa1eefe6e4c51883d324444d8913b19bcf59daceec1142284e92d04` |
| [6oim.cif](https://files.rcsb.org/download/6OIM.cif) | Human KRAS. Deposited local `covale1`: Cys A12 SG to MOV A303 C25, 1.805 Å. `metalc2` records Mg A301 MG and GDP A302 O2B, 2.157 Å, within the same entry. [Entry](https://www.rcsb.org/structure/6OIM) | `0ab0ab91e9dd078b83cf4149118e31b3f3ac7252eb1e47b1ff11e77574d97de9` |
| [3fwa.cif](https://files.rcsb.org/download/3FWA.cif) | Plant berberine bridge enzyme with reticuline REN A2. The two complete 24-heavy-atom alternatives have occupancies 0.62 and 0.38 within one author residue. [Entry](https://www.rcsb.org/structure/3FWA) | `cc395e0f3c8a60f4a6fef57981deef597e0add133d86952f0d0ee186644545dc` |
| [2inq.cif](https://files.rcsb.org/download/2INQ.cif) | Neutron structure of DHFR with methotrexate, MT1. The observed N1-deuteron D1 at partial occupancy toward Asp27 tests isotope and occupancy preservation without filling a missing bound model. [Entry](https://www.rcsb.org/structure/2INQ) · [Primary study](https://pmc.ncbi.nlm.nih.gov/articles/PMC1664550/) | `a08e48a2fbd885b1dc64fd1d223b1315a1c2b86c0e512d4b7649febf3f262b9b` |
| [1fap.cif](https://files.rcsb.org/download/1FAP.cif) | Human FKBP12 and FRB with rapamycin. Separate polymer chains share a ligand environment. RAP includes zero-occupancy atoms and is also a negative control for a fully observed match. [Entry](https://www.rcsb.org/structure/1FAP) | `03dd48652923966827a7843eb25a7aa1989329be91f48ef937394d8b1f524265` |

The prepared 3TDA fixture preserves the seven pairs from the same local image
in [the deposited 3TDA mmCIF](https://files.rcsb.org/download/3TDA.cif)
(SHA-256 `e9c16e599995ca8aa55aaaafc489ba0c79466ebafbf3935a0d112c75d40480dd`).
Its PDB serial pairs are 3596–7449, 3795–7449, 3841–7449, 6201–7450, 6246–7450,
6518–7418 and 7418–7471 (`metalc1`, `metalc2`, `metalc3`, `metalc5`,
`metalc6`, `metalc7` and `metalc8`). The last is HEM A800 FE to PN0 A503
N2, 2.194 Å. The original PN0
[CCD record](https://files.rcsb.org/ligands/download/PN0.cif) dated 2021-03-13
has SHA-256 `3862040cfc6100e796b0a9a62ec417b8db54f2ca31a3cde07497f3443162c242`.
The prepared PN0 has 28 heavy atoms and 21 modeled H, with the same C2
configuration determined from the deposited coordinates. Its reference diagram
has its own provenance and carries no measured composition or interaction
assignment.
