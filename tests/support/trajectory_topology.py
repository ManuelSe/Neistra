"""A topology-only Amber subset accepted by OpenMM, paired with a PDB."""

from pathlib import Path


def write_topologies(directory: Path) -> tuple[Path, Path]:
    """An ethanol ligand and two waters in the same particle order."""
    pdb, amber = directory / "pair.pdb", directory / "pair.prmtop"
    names = ["C1", "C2", "O1", "H1", "H2", "H3", "H4", "H5", "HO"] + ["O", "H1", "H2"] * 2
    labels = ["ETH", "WAT", "WAT"]
    heavy = [(1, 2), (2, 3)]
    hydrogen = [
        (1, 4),
        (1, 5),
        (1, 6),
        (2, 7),
        (2, 8),
        (3, 9),
        (10, 11),
        (10, 12),
        (13, 14),
        (13, 15),
    ]
    records = []
    for i, name in enumerate(names, 1):
        residue = 1 if i <= 9 else (2 if i < 13 else 3)
        records.append(
            f"HETATM{i:5d} {name:>4} {labels[residue - 1]} A{residue:4d}    "
            f"{i:8.3f}{0:8.3f}{0:8.3f}{1:6.2f}{0:6.2f}          {name[0]:>2}"
        )
    records.extend(f"CONECT{a:5d}{b:5d}" for a, b in heavy + hydrogen)
    pdb.write_text("\n".join(records) + "\nEND\n")
    pointers = [0] * 31
    pointers[:4] = [15, 3, 10, 2]
    pointers[11:13] = [3, 2]
    pointers[15] = 1
    pointers[28] = 9
    lines = ["%VERSION  VERSION_STAMP = V0001.000  DATE = 01/01/01  00:00:00"]

    def field(flag: str, values: list[int] | list[str]) -> None:
        integer = isinstance(values[0], int)
        lines.extend(["%FLAG " + flag, "%FORMAT(10I8)" if integer else "%FORMAT(20a4)"])
        width = 10 if integer else 20
        for offset in range(0, len(values), width):
            lines.append(
                "".join(
                    f"{v:8d}" if isinstance(v, int) else f"{v:<4}"
                    for v in values[offset : offset + width]
                )
            )

    field("POINTERS", pointers)
    field("ATOM_NAME", names)
    field("ATOMIC_NUMBER", [{"C": 6, "O": 8, "H": 1}[n[0]] for n in names])
    field("RESIDUE_LABEL", labels)
    field("RESIDUE_POINTER", [1, 10, 13])
    lines.extend(
        [
            "%FLAG BOND_FORCE_CONSTANT",
            "%FORMAT(5E16.8)",
            f"{300:16.8E}",
            "%FLAG BOND_EQUIL_VALUE",
            "%FORMAT(5E16.8)",
            f"{1:16.8E}",
        ]
    )
    for label, pairs in [("BONDS_INC_HYDROGEN", hydrogen), ("BONDS_WITHOUT_HYDROGEN", heavy)]:
        field(label, [v for a, b in pairs for v in ((a - 1) * 3, (b - 1) * 3, 1)])
    amber.write_text("\n".join(lines) + "\n")
    return pdb, amber
