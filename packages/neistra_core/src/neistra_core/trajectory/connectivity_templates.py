"""Local name templates. Match on temporary names without changing particle identities."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass
from functools import cache
from importlib.resources import files

from neistra_core.ligands.ccd_catalog import load_component
from neistra_core.molecular import Residue

from .topology import _Site

type Edge = tuple[int, int]


@dataclass(frozen=True, slots=True)
class Template:
    label: str
    family: str
    aliases: dict[str, str]
    names: set[str]
    required: set[str]
    pairs: tuple[tuple[str, str], ...]


@cache
def templates() -> dict[str, Template]:
    directory = files("openmm.app").joinpath("data")
    definitions = ET.fromstring(directory.joinpath("residues.xml").read_bytes())
    names = ET.fromstring(directory.joinpath("pdbNames.xml").read_bytes())
    aliases = {
        r.attrib["name"]: {
            spelling: atom.attrib["name"]
            for atom in r.findall("Atom")
            for spelling in atom.attrib.values()
        }
        for r in names
    }
    result: dict[str, Template] = {}
    for r in names:
        label = r.attrib["name"]
        definition = definitions.find(f"Residue[@name='{label}']")
        if definition is None or label == "UNK":
            continue
        family = r.attrib.get("type", "")
        # Inter-residue links are evaluated separately against chain and distance evidence.
        pairs = tuple(
            (bond.attrib["from"], bond.attrib["to"])
            for bond in definition.findall("Bond")
            if not any(name.startswith(("-", "+")) for name in bond.attrib.values())
        )
        known = {name for pair in pairs for name in pair}
        required = {name for name in known if not name.startswith("H")} - {"OXT"}
        if family == "Nucleic":
            required -= {"P", "OP1", "OP2", "OP3"}
        if label == "HOH":
            required = known
        template = Template(
            label,
            family,
            aliases["All"] | aliases.get(family, {}) | aliases[label],
            known,
            required,
            pairs,
        )
        for key, value in r.attrib.items():
            if key == "name" or key.startswith("alt"):
                result[value] = template
    return result


@dataclass(frozen=True, slots=True)
class Terminals:
    family: str
    start: int | None
    end: int | None


def match_standard(
    template: Template, sites: tuple[_Site, ...], ids: range
) -> tuple[set[Edge], Terminals]:
    found: dict[str, int] = {}
    for site, particle in zip(sites, ids, strict=True):
        name = template.aliases.get(site.name, site.name)
        # Standard templates use only single-letter element prefixes (CA is carbon).
        if name in found or name not in template.names or site.element != name[0]:
            raise ValueError("Ambiguous or unsupported template atom names or elements.")
        found[name] = particle
    required = template.required
    if "P" in found:
        required = required | {"OP1", "OP2"}
    if not required.issubset(found):
        raise ValueError("Incomplete standard residue.")
    edges = set()
    for first, second in template.pairs:
        if first in found and second in found:
            a, b = found[first], found[second]
            edges.add((min(a, b), max(a, b)))
    if template.family == "Nucleic":
        start = found.get("P") if "OP3" not in found else None
        end = found.get("O3'") if "HO3'" not in found else None
    else:
        start = found.get("N")
        if template.label not in {"NME", "NH2"} and ({"H2", "H3"} & found.keys()):
            start = None
        end = found.get("C") if template.label != "NME" and "OXT" not in found else None
    return edges, Terminals(template.family, start, end)


def adjacent(before: Residue, after: Residue) -> bool:
    if before.chain_id != after.chain_id:
        return False
    a, b = before.author_number, after.author_number
    if a is None or b is None:
        return False
    if b == a + 1 and not after.insertion_code:
        return True
    i, j = before.insertion_code or "@", after.insertion_code or ""
    return b == a and len(i) == len(j) == 1 and "A" <= j <= "Z" and ord(j) == ord(i) + 1


def match_component(label: str, sites: tuple[_Site, ...], ids: range) -> set[Edge] | None:
    component = load_component(label)
    if component is None:
        return None
    inventory = {atom.name: atom for atom in component.atoms}
    found: dict[str, int] = {}
    for site, particle in zip(sites, ids, strict=True):
        atom = inventory.get(site.name)
        if (
            atom is None
            or site.name in found
            or atom.element.upper() != site.element.upper()
            or (site.charge is not None and atom.charge != site.charge)
        ):
            raise ValueError("Component identity is ambiguous. Check the particle map.")
        found[site.name] = particle
    if any(atom.name not in found and atom.element != "H" for atom in component.atoms):
        raise ValueError("Component heavy atom inventory does not match.")
    edges = set()
    for bond in component.bonds:
        if bond.first in found and bond.second in found:
            a, b = found[bond.first], found[bond.second]
            edges.add((min(a, b), max(a, b)))
    return edges
