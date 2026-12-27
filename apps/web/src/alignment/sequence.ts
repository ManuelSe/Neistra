import type { SequenceRow } from "../components/ProteinSequence";

export type SequenceFit = {
  revision: number;
  command_id: string;
  reference_id: string;
  reference_artifact_id: string;
  mobiles: {
    output_entry_id: string;
    output_artifact_id: string;
    fit: { mapping: number[][]; atom_pairs: number[][]; fit: { retained: number[] }; method: string };
  }[];
};

type Report = SequenceFit["mobiles"][number]["fit"];
type Row = SequenceRow & { alignment: NonNullable<SequenceRow["alignment"]> };
type Position = { row: Row; index: number };
type Link = { reference: Position; mobile: Position; support: string };

function indexRows(rows: Row[]) {
  const residues = new Map<number, Position>();
  const atoms = new Map<number, number>();
  for (const row of rows) {
    row.residues.forEach(({ id }, index) => {
      residues.set(id, { row, index });
      for (const atom of row.residueAtoms.get(id) ?? []) atoms.set(atom, id);
    });
  }
  return { residues, atoms };
}

// Retention indices address atom pairs. A mapped residue may have no fit atoms
// (regional selection), or only a subset may have survived rejection.
function supportLabels(report: Report, reference: Map<number, number>, mobile: Map<number, number>) {
  const counts = new Map<string, { kept: number; total: number }>();
  const retained = new Set(report.fit.retained);
  report.atom_pairs.forEach(([left, right], index) => {
    const key = reference.get(left) + ":" + mobile.get(right);
    const count = counts.get(key) ?? { kept: 0, total: 0 };
    count.total++;
    if (retained.has(index)) count.kept++;
    counts.set(key, count);
  });
  return (left: number, right: number) => {
    const count = counts.get(left + ":" + right);
    if (!count) return "No fit atoms";
    const state = !count.kept ? "excluded" : count.kept === count.total ? "retained" : "partial";
    return `Fit ${state} (${count.kept}/${count.total} atom pairs retained)`;
  };
}

// A manual atom fit can have several partner residues. Count links before
// filtering hidden chains, so hiding an alternative cannot create uniqueness.
function repeatedIds(mapping: number[][], side: number) {
  const seen = new Set<number>(), repeated = new Set<number>();
  for (const pair of mapping) {
    if (seen.has(pair[side])) repeated.add(pair[side]);
    seen.add(pair[side]);
  }
  return repeated;
}

function explain(position: Position | undefined, label: string) {
  if (!position) return;
  const labels = position.row.alignment.labels;
  if (labels[position.index] === "Unmapped") labels[position.index] = label;
}

// Exclude both endpoints of every inversion without choosing one of several
// possible registers, while preserving unambiguous matches outside a crossing.
function crossings(links: Link[]) {
  const conflicts = new Set<Link>();
  let high = -1, low = Infinity;
  for (const link of links) {
    if (link.reference.index < high) conflicts.add(link);
    high = Math.max(high, link.reference.index);
  }
  for (let i = links.length - 1; i >= 0; i--) {
    const link = links[i];
    if (link.reference.index > low) conflicts.add(link);
    low = Math.min(low, link.reference.index);
  }
  return conflicts;
}

function joinMobile(report: Report, reference: ReturnType<typeof indexRows>, rows: Row[], warnings: Set<string>) {
  const mobile = indexRows(rows);
  const ambiguousLeft = repeatedIds(report.mapping, 0);
  const ambiguousRight = repeatedIds(report.mapping, 1);
  const support = supportLabels(report, reference.atoms, mobile.atoms);
  const byRow = new Map<Row, Link[]>();
  for (const [left, right] of report.mapping) {
    const a = reference.residues.get(left), b = mobile.residues.get(right);
    if (ambiguousLeft.has(left) || ambiguousRight.has(right)) {
      warnings.add("Ambiguous residue pairs are shown separately.");
      explain(a, "Ambiguous");
      explain(b, "Ambiguous");
    } else if (!a || !b) {
      warnings.add("Some mapped chains are hidden or unavailable.");
      explain(a, "Counterpart unavailable");
      explain(b, "Counterpart unavailable");
    } else {
      const links = byRow.get(b.row) ?? [];
      links.push({ reference: a, mobile: b, support: support(left, right) });
      byRow.set(b.row, links);
    }
  }

  for (const [row, links] of byRow) {
    links.sort((a, b) => a.mobile.index - b.mobile.index);
    const anchor = links[0].reference.row;
    const split = links.some(link => link.reference.row !== anchor);
    const conflicts = split ? new Set(links) : crossings(links);
    for (const link of links) {
      const { reference: a, mobile: b } = link;
      if (conflicts.has(link)) {
        const reason = split ? "Ambiguous chain assignment" : "Crossing residue pairs";
        warnings.add(reason + " · correspondence unavailable.");
        explain(a, reason);
        explain(b, reason);
        continue;
      }
      const ref = anchor.residues[a.index];
      const group = String(ref.id); // unique within the single reference artifact
      const substitution = ref.name !== row.residues[b.index].name;
      anchor.alignment.groups[a.index] = group;
      anchor.alignment.labels[a.index] = "Reference · mapped";
      row.alignment.block = anchor.key;
      row.alignment.groups[b.index] = group;
      row.alignment.columns[b.index] = a.index;
      row.alignment.substitutions[b.index] = substitution;
      row.alignment.labels[b.index] = [report.method, substitution ? "Substitution" : "Mapped", link.support].join(" · ");
    }
  }
}

// Assign a private span to each run of unpaired observed residues before
// the next anchor. No two insertions share a column, even at the same boundary.
// Work and storage scale with observed residues rather than padded width × rows.
function layoutBlock(reference: Row, mobiles: Row[]) {
  const width = reference.residues.length;
  const insertions = new Array<number>(width + 1).fill(0);
  for (const { alignment } of mobiles) {
    let start = 0;
    for (let i = 0; i <= alignment.groups.length; i++) {
      if (i < alignment.groups.length && alignment.groups[i] === null) continue;
      const boundary = i === alignment.groups.length ? width : alignment.columns[i];
      for (let j = start; j < i; j++) alignment.columns[j] = insertions[boundary]++;
      start = i + 1;
    }
  }
  let column = 0;
  const starts = insertions.map((size, i) => {
    const start = column;
    column += size;
    if (i < width) reference.alignment.columns[i] = column++;
    return start;
  });
  reference.alignment.width = column;
  for (const { alignment } of mobiles) {
    alignment.width = column;
    let boundary = width;
    for (let i = alignment.groups.length - 1; i >= 0; i--) {
      if (alignment.groups[i] === null) alignment.columns[i] += starts[boundary];
      else {
        boundary = alignment.columns[i];
        alignment.columns[i] = reference.alignment.columns[boundary];
      }
    }
  }
}

export function alignedRows(rows: SequenceRow[], fit: SequenceFit): { rows: SequenceRow[]; warnings: string[] } {
  const warnings = new Set<string>();
  const artifacts = new Map([[fit.reference_id, fit.reference_artifact_id]]);
  for (const mobile of fit.mobiles) {
    if (artifacts.has(mobile.output_entry_id)) return { rows: [], warnings: ["Duplicate alignment entry."] };
    artifacts.set(mobile.output_entry_id, mobile.output_artifact_id);
  }
  const entries = new Map<string, Row[]>();
  for (const row of rows) {
    if (!artifacts.has(row.entryId)) continue;
    if (!row.current || artifacts.get(row.entryId) !== row.artifactId) {
      return { rows: [], warnings: ["Alignment sources changed or are loading."] };
    }
    const chainRows = entries.get(row.entryId) ?? [];
    chainRows.push({ ...row, alignment: {
      reference: row.entryId === fit.reference_id, block: row.key,
      width: row.residues.length, columns: row.residues.map((_, i) => i),
      labels: row.residues.map(() => "Unmapped"), groups: row.residues.map(() => null),
      substitutions: row.residues.map(() => false),
    } });
    entries.set(row.entryId, chainRows);
  }
  const anchors = entries.get(fit.reference_id);
  if (!anchors || entries.size < 2) return { rows: [], warnings: ["Display the reference and a fitted protein."] };
  const reference = indexRows(anchors);
  const blocks = new Map(anchors.map(row => [row.key, [] as Row[]]));
  const unpaired: Row[] = [];
  for (const mobile of fit.mobiles) {
    const chains = entries.get(mobile.output_entry_id) ?? [];
    joinMobile(mobile.fit, reference, chains, warnings);
    for (const row of chains) (blocks.get(row.alignment.block!) ?? unpaired).push(row);
  }
  const result = anchors.flatMap(row => {
    const chains = blocks.get(row.key)!;
    layoutBlock(row, chains);
    return [row, ...chains];
  });
  return { rows: result.concat(unpaired), warnings: [...warnings] };
}
