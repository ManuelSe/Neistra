"""Three ordered water sites crossing a box face, with no PDB bonds."""

from pathlib import Path

import numpy as np


def water_pair(root: Path) -> tuple[Path, Path]:
    from openmm import Vec3
    from openmm.app import Topology, XTCFile, element

    pdb, xtc = root / "water.pdb", root / "water.xtc"
    topology = Topology()
    residue = topology.addResidue("HOH", topology.addChain())
    xyz = np.array([[19.6, 1, 1], [0.56, 1, 1], [19.36, 1.93, 1]])
    records = []
    for i, name in enumerate(("O", "H1", "H2"), 1):
        topology.addAtom(name, element.oxygen if i == 1 else element.hydrogen, residue)
        x, y, z = xyz[i - 1]
        records.append(
            f"HETATM{i:5d} {name:>4} HOH A   1    {x:8.3f}{y:8.3f}{z:8.3f}"
            f"  1.00  0.00          {name[0]:>2}"
        )
    pdb.write_text("\n".join(records) + "\nEND\n")
    topology.setPeriodicBoxVectors((Vec3(2, 0, 0), Vec3(0, 2, 0), Vec3(0, 0, 2)))
    out = XTCFile(str(xtc), topology, 0.002)
    for i in range(5):
        out.writeModel((xyz + np.array([0, i * 0.1, 0])) / 10)
    return pdb, xtc
