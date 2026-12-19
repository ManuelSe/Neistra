"""Qualify a fully observed PDB graph against a bounded phosphate variant of the CCD."""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from hashlib import sha256
from math import isfinite
from types import MappingProxyType
from typing import Any

from rdkit import Chem, rdBase

from neistra_core.hydrogen_protection import AtomProtection
from neistra_core.ligands.ccd_catalog import (
    CATALOG_SHA256,
    CCD_CATALOG_UNAVAILABLE,
    PREPARED_POLICY,
    CcdCatalogError,
    CcdComponent,
    load_component,
)
from neistra_core.ligands.ccd_match import (
    CcdMatch,
    _MatchRefused,
    _pair,
    _validate_current_geometry,
    match_ccd_instance,
)
from neistra_core.molecular import Atom, Bond, NormalizedStructureV1


@dataclass(frozen=True)
class PreparedMatch:
    molecule: Any
    atom_ids: tuple[int, ...]
    component_code: str
    component_revision: str
    evidence_digest: str
    fragment: bool
    missing_heavy_count: int
    heavy_atom_ids: Mapping[str, int]
    observed_hydrogens: Mapping[int, tuple[int, ...]]
    charges: Mapping[int, int]
    phosphate_terminals: frozenset[int]
    uncertain_atom_ids: frozenset[int] = frozenset()
    policy: str = PREPARED_POLICY


@dataclass(frozen=True)
class PreparedResult:
    """Both fields absent means the ordinary interpretation pathways apply."""

    match: PreparedMatch | None = None
    reason: str | None = None


class PreparedSource:
    """Index source-only evidence lost by normalization once per candidate structure."""

    def __init__(self, data: bytes, candidates: Iterable[Atom]) -> None:
        self.digest = sha256(data).hexdigest()
        self.neighbors: dict[int, Counter[int]] = defaultdict(Counter)
        expected = {a.source_index + 1: a for a in candidates}
        self.sites: dict[int, bytes] = {}
        self.site_counts: Counter[bytes] = Counter()
        self.invalid_serials: set[int] = set()
        self.linked: set[bytes] = set()
        self.invalid = False
        for line in data.splitlines():
            try:
                if line.startswith((b"ATOM  ", b"HETATM")):
                    site = line[17:27]
                    serial = int(line[6:11])
                    self.site_counts[site] += 1
                    if serial not in expected:
                        continue
                    try:
                        available = all(
                            isfinite(float(line[i : i + 8])) for i in (30, 38, 46)
                        ) and float(line[54:60]) == 1.0
                    except ValueError:
                        # The site is known. A missing field cannot invalidate
                        # an independent molecule elsewhere in the same file.
                        available = False
                    atom = expected[serial]
                    charge = atom.formal_charge or 0
                    field = f"{abs(charge)}{'+' if charge > 0 else '-'}" if charge else ""
                    if (
                        serial in self.sites
                        or line[78:80].strip() != field.encode()
                        or line[76:78].strip().upper() != atom.element.upper().encode()
                        or not available
                    ):
                        self.invalid_serials.add(serial)
                    self.sites[serial] = site
                elif line.startswith(b"LINK"):
                    self.linked.update((line[17:27], line[47:57]))
                elif line.startswith(b"CONECT"):
                    serial = int(line[6:11])
                    for i in range(11, len(line), 5):
                        if line[i : i + 5].strip():
                            other = int(line[i : i + 5])
                            if serial in expected or other in expected:
                                self.neighbors[serial][other] += 1
            except ValueError:
                self.invalid = True
        # Record even one-way incoming edges, including unresolved crossings.
        for serial, targets in list(self.neighbors.items()):
            for other in targets:
                self.neighbors[other].setdefault(serial, 0)

    def orders(self, atoms: Sequence[Atom], code: str) -> dict[tuple[int, int], int]:
        serials = {a.source_index + 1: a.id for a in atoms}
        sites = {self.sites.get(serial, b"") for serial in serials}
        if (
            self.invalid
            or len(serials) != len(atoms)
            or len(sites) != 1
            or sites & self.linked
            or self.invalid_serials.intersection(serials)
        ):
            raise _MatchRefused("prepared_source_unresolved")
        site = next(iter(sites))
        if site[:3].strip() != code.encode() or self.site_counts[site] != len(atoms):
            raise _MatchRefused("prepared_source_unresolved")
        orders = {}
        for serial, atom_id in serials.items():
            for other, count in self.neighbors.get(serial, {}).items():
                if other not in serials:
                    raise _MatchRefused("ccd_covalent_or_unresolved_attachment")
                if count not in (1, 2, 3) or self.neighbors[other][serial] != count:
                    raise _MatchRefused("prepared_source_order_conflict")
                orders[_pair(atom_id, serials[other])] = count
        return orders


def _variant(
    component: CcdComponent,
    heavy: Mapping[str, Atom],
) -> tuple[CcdComponent, bool, frozenset[int]]:
    """Allow only terminal phosphate O-H loss or a single supported O-C cut.

    A charge change needs an explicit anion. Every retained hydrogen count is
    subsequently verified against the complete current and source edge sets.
    """
    rows = {a.name: a for a in component.atoms}
    if any(n not in rows or rows[n].element != a.element for n, a in heavy.items()):
        raise _MatchRefused("ccd_atom_mapping_unresolved")
    neighbors: dict[str, dict[str, float]] = defaultdict(dict)
    for b in component.bonds:
        neighbors[b.first][b.second] = neighbors[b.second][b.first] = b.order
    omitted = {n for n, r in rows.items() if r.element != "H" and n not in heavy}
    cuts = [(n, m) for n in heavy for m in neighbors[n] if m in omitted]
    if omitted and (len(cuts) != 1 or rows[cuts[0][1]].element != "C"):
        raise _MatchRefused("prepared_fragment_unresolved")
    if cuts:
        # A fragment must account for the entire omitted branch, including
        # any disconnected species that a single boundary could not explain.
        pending = [cuts[0][1]]
        while pending:
            current = pending.pop()
            if current in omitted:
                omitted.remove(current)
                pending.extend(neighbors[current].keys() & omitted)
        if omitted:
            raise _MatchRefused("prepared_fragment_unresolved")
    keep = set(heavy)
    for n in heavy:
        keep.update(m for m in neighbors[n] if rows[m].element == "H")
    terminals: set[str] = set()
    equivalent: set[str] = set()
    for p, atom in heavy.items():
        if atom.element != "P":
            continue
        group = neighbors[p]
        if (
            len(group) != 4
            or any(n not in heavy or rows[n].element != "O" for n in group)
            or sorted(group.values()) != [1, 1, 1, 2]
            or rows[p].charge
        ):
            raise _MatchRefused("prepared_phosphate_unresolved")
        ends = {n for n in group if neighbors[n].keys() & heavy.keys() == {p}}
        if len(ends) < 2:
            raise _MatchRefused("prepared_phosphate_unresolved")
        for n in ends:
            charge = heavy[n].formal_charge or 0
            if group[n] == 2:
                if charge or rows[n].charge or len(neighbors[n]) != 1:
                    raise _MatchRefused("prepared_phosphate_unresolved")
            elif charge != -1:
                raise _MatchRefused("prepared_phosphate_unresolved")
            elif rows[n].charge == 0:
                lost = neighbors[n].keys() - {p}
                if len(lost) != 1 or neighbors[n][next(iter(lost))] != 1:
                    raise _MatchRefused("prepared_phosphate_unresolved")
                keep.difference_update(lost)
            elif rows[n].charge != -1 or len(neighbors[n]) != 1:
                raise _MatchRefused("prepared_phosphate_unresolved")
        if not any(group[n] == 2 for n in ends):
            raise _MatchRefused("prepared_phosphate_unresolved")
        equivalent.add(p)
        terminals.update(ends)
    if cuts and cuts[0][0] not in terminals:
        raise _MatchRefused("prepared_fragment_unresolved")
    for n, a in heavy.items():
        if n not in terminals and (a.formal_charge or 0) != rows[n].charge:
            raise _MatchRefused("ccd_atomic_charge_conflict")
    variant = replace(
        component,
        atoms=tuple(
            replace(row, charge=heavy[row.name].formal_charge or 0)
            if row.name in terminals
            else replace(row, stereo="N")
            if row.name in equivalent
            else row
            for row in component.atoms
            if row.name in keep
        ),
        bonds=tuple(b for b in component.bonds if b.first in keep and b.second in keep),
    )
    return variant, bool(cuts), frozenset(heavy[n].id for n in terminals)


def _source_graph(
    variant: CcdComponent,
    atoms: Sequence[Atom],
    orders: Mapping[tuple[int, int], int],
) -> tuple[CcdComponent, Any]:
    """Require independently sanitized source and variant aromaticity to agree.

    The dictionary may label only a subset of a fused aromatic system. Extend
    labels only where the source graph perceives aromaticity. The strict matcher
    must reproduce every such label from the variant's own bond orders.
    """
    graph = Chem.RWMol()
    ix: dict[int, int] = {}
    for a in atoms:
        node = Chem.Atom(a.element)
        node.SetNoImplicit(True)
        node.SetFormalCharge(a.formal_charge or 0)
        ix[a.id] = graph.AddAtom(node)
    for (i, j), order in orders.items():
        graph.AddBond(ix[i], ix[j], Chem.BondType.values[order])
    Chem.SanitizeMol(graph)
    aromatic = {atoms[a.GetIdx()].name for a in graph.GetAtoms() if a.GetIsAromatic()}
    pairs = {
        frozenset((atoms[b.GetBeginAtomIdx()].name, atoms[b.GetEndAtomIdx()].name))
        for b in graph.GetBonds()
        if b.GetIsAromatic()
    }
    return replace(
        variant,
        atoms=tuple(replace(a, aromatic=True) if a.name in aromatic else a for a in variant.atoms),
        bonds=tuple(
            replace(b, aromatic=True) if frozenset((b.first, b.second)) in pairs else b
            for b in variant.bonds
        ),
    ), graph


def _explicit_model(
    match: CcdMatch,
    atoms: Sequence[Atom],
    source: Any,
) -> Any:
    """Append each observed H to its proven parent, preserving the heavy stereo parity."""
    graph = Chem.RWMol(match.reference_molecule)
    ids = [match.heavy_atom_ids[a.GetProp("ccd_atom_id")] for a in graph.GetAtoms()]
    for index, parent in enumerate(ids.copy()):
        graph.GetAtomWithIdx(index).SetNumExplicitHs(0)
        for hydrogen in match.observed_hydrogens.get(parent, ()):
            ids.append(hydrogen)
            graph.AddBond(index, graph.AddAtom(Chem.Atom("H")), Chem.BondType.SINGLE)
    positions = {atom_id: i for i, atom_id in enumerate(ids)}
    model = Chem.RenumberAtoms(graph, [positions[a.id] for a in atoms])
    view = Chem.Conformer(len(atoms))
    view.Set3D(True)
    for i, atom in enumerate(atoms):
        view.SetAtomPosition(i, atom.coordinates)
        model.GetAtomWithIdx(i).SetNoImplicit(True)
    model.AddConformer(view)
    Chem.SanitizeMol(model)
    for a, b in zip(model.GetAtoms(), source.GetAtoms(), strict=True):
        if (
            a.GetIsAromatic() != b.GetIsAromatic()
            or a.GetNumRadicalElectrons()
            or b.GetNumRadicalElectrons()
            or a.GetFormalCharge() != b.GetFormalCharge()
        ):
            raise _MatchRefused("prepared_source_order_conflict")
    for x in model.GetBonds():
        y = source.GetBondBetweenAtoms(x.GetBeginAtomIdx(), x.GetEndAtomIdx())
        if (
            y is None
            or x.GetBondType() != y.GetBondType()
            or x.GetIsAromatic() != y.GetIsAromatic()
        ):
            raise _MatchRefused("prepared_source_order_conflict")
    return model


def interpret_prepared(
    structure: NormalizedStructureV1,
    source: PreparedSource,
    code: str,
    atoms: Sequence[Atom],
    bonds: Sequence[Bond],
    labels: Mapping[int, str],
    charges: Mapping[int, int],
    protections: Mapping[int, AtomProtection],
    forbidden_pairs: set[tuple[int, int]],
) -> PreparedResult:
    """Refuse any unsupported variation before exposing a disposable current graph."""
    try:
        if (
            len(structure.conformers) != 1
            or len(atoms) > 1024
            or len(bonds) > 4096
            or len({a.name for a in atoms}) != len(atoms)
            or any(
                labels.get(a.id) != a.name
                or a.element not in {"C", "H", "O", "N", "P", "S"}
                # Local reconciliation can reorient a deposited hydrogen.
                # Keep the current geometry checks and reject generated sites.
                or (a.inferred_fields and not (
                    a.element == "H" and a.inferred_fields == ["coordinates"]
                ))
                or a.occupancy != 1
                or a.formal_charge != charges.get(a.id)
                for a in atoms
            )
        ):
            raise _MatchRefused("prepared_source_unresolved")
        orders = source.orders(atoms, code)
        if (
            len(orders) != len(bonds)
            or any(b.inferred or _pair(b.atom_1_id, b.atom_2_id) not in orders for b in bonds)
            or not forbidden_pairs.isdisjoint(orders)
        ):
            raise _MatchRefused("prepared_edge_conflict")
        component = load_component(code)
        if component is None:
            return PreparedResult(reason="ccd_component_unavailable")
        if len(component.atoms) > 1024 or len(component.bonds) > 4096:
            return PreparedResult(reason="ccd_instance_limit")
        heavy = {a.name: a for a in atoms if a.element != "H"}
        variant, fragment, terminals = _variant(component, heavy)
        if len(variant.bonds) != len(orders) or len(variant.atoms) != len(atoms):
            raise _MatchRefused("prepared_edge_conflict")
        ordered = sorted(atoms, key=lambda a: a.id)
        variant, deposited = _source_graph(variant, ordered, orders)
        result = match_ccd_instance(
            structure,
            variant,
            atoms,
            bonds,
            forbidden_pairs=forbidden_pairs,
            protections=protections,
            source_names=labels,
            source_charges=charges,
        )
        match = result.match
        if match is None:
            return PreparedResult(reason=result.reason)
        if not match.hydrogen_complete:
            raise _MatchRefused("ccd_observed_hydrogen_conflict")
        _validate_current_geometry(
            structure, {a.id: a for a in atoms}, set(match.bonds), match.observed_hydrogens
        )
        model = _explicit_model(match, ordered, deposited)
        evidence = json.dumps(
            [
                PREPARED_POLICY,
                rdBase.rdkitVersion,
                CATALOG_SHA256,
                component.code,
                component.revision,
                source.digest,
                structure.active_conformer_id,
                [a.model_dump() for a in ordered],
                [b.model_dump() for b in bonds],
            ],
            sort_keys=True,
            allow_nan=False,
        ).encode()
        return PreparedResult(
            PreparedMatch(
                molecule=model,
                atom_ids=tuple(a.id for a in ordered),
                component_code=code,
                component_revision=component.revision,
                evidence_digest=sha256(evidence).hexdigest(),
                fragment=fragment,
                missing_heavy_count=sum(a.element != "H" for a in component.atoms) - len(heavy),
                heavy_atom_ids=match.heavy_atom_ids,
                observed_hydrogens=match.observed_hydrogens,
                charges=MappingProxyType({a.id: a.formal_charge or 0 for a in atoms}),
                phosphate_terminals=terminals,
            )
        )
    except CcdCatalogError:
        return PreparedResult(reason=CCD_CATALOG_UNAVAILABLE)
    except _MatchRefused as refusal:
        return PreparedResult(reason=str(refusal))
    except (IndexError, KeyError, RuntimeError, ValueError, OverflowError):
        return PreparedResult(reason="prepared_graph_unresolved")
