import { selectedResidues, selectionIndex } from "../alignment/selectedResidues";
import { canonicalSelection } from "../selection/selection";
import { describe, expect, it } from "vitest";
import { alignedRows, type SequenceFit } from "../alignment/sequence";
import type { SequenceRow } from "../components/ProteinSequence";

function chain(entryId: string, ids: number[], chainId = 1): SequenceRow {
  return {
    entryId, entryName: "Protein", artifactId: entryId + "-current", current: true,
    key: entryId + chainId, componentId: "protein", chainId, chainName: String(chainId), qualifier: "",
    residues: ids.map((id, i) => ({
      id, chain_id: chainId, name: "ALA", author_number: i === 0 ? 42 : i + 90,
      label_number: null, insertion_code: i === 0 ? "A" : null, component_type: "polymer",
    })),
    residueAtoms: new Map(ids.map(id => [id, [10 * id, 10 * id + 1]])),
  };
}

function mobile(id: string, mapping: number[][], atom_pairs: number[][] = [], retained: number[] = []) {
  return { output_entry_id: id, output_artifact_id: id + "-current",
    fit: { mapping, atom_pairs, fit: { retained }, method: "structure" } };
}

function fit(...mobiles: SequenceFit["mobiles"]): SequenceFit {
  return { reference_id: "ref", reference_artifact_id: "ref-current", revision: 2, command_id: "c", mobiles };
}

describe("confirmed sequence correspondence", () => {
  it("anchors structural pairs, reserving separate slots for terminal and same-boundary insertions", () => {
    const ref = chain("ref", [1, 3, 7]);
    const x = chain("x", [9, 1, 4, 5, 7, 8]);
    const y = chain("y", [1, 4, 7, 8]);
    x.residues[1].name = "GLY";
    // Mapping a GLY to ALA beats an apparent same-position ALA to ALA match.
    const report = fit(mobile("x", [[7, 7], [1, 1], [3, 5]]), mobile("y", [[1, 1], [3, 7], [7, 8]]));
    const result = alignedRows([x, ref, y], report);
    expect(result.warnings).toEqual([]);
    const [a, b, c] = result.rows;
    expect(a.alignment?.columns).toEqual([1, 4, 5]);
    expect(b.alignment?.columns).toEqual([0, 1, 2, 4, 5, 6]);
    expect(c.alignment?.columns).toEqual([1, 3, 4, 5]);
    expect(result.rows.map(r => r.alignment?.width)).toEqual([7, 7, 7]);
    expect(a.alignment?.groups).toEqual(["1", "3", "7"]);
    expect(b.alignment?.groups).toEqual([null, "1", null, "3", "7", null]);
    expect(c.alignment?.groups).toEqual(["1", null, "3", "7"]);
    expect(b.alignment?.substitutions).toEqual([false, true, false, false, false, false]);
    expect(b.alignment?.labels[1]).toMatch(/structure · Substitution/);
    expect(a.residues[0]).toMatchObject({ author_number: 42, insertion_code: "A" });
    expect(a.residues).toBe(ref.residues);
    expect(ref.alignment).toBeUndefined();
  });

  it("leaves a gap for an unmapped reference position without inventing a loop from author numbering", () => {
    const result = alignedRows([chain("ref", [40, 22, 14]), chain("x", [1, 3])],
      fit(mobile("x", [[40, 1], [14, 3]])));
    expect(result.rows[0].alignment?.labels[1]).toBe("Unmapped");
    expect(result.rows[1].alignment?.columns).toEqual([0, 2]);
    expect(result.rows[1].alignment?.width).toBe(3);
  });

  it("uses atom-pair indices and both memberships to separate retained, partial, excluded and untested pairs", () => {
    const report = fit(mobile("x", [[1, 6], [2, 7], [3, 8], [4, 9]],
      [[30, 80], [20, 70], [10, 60], [21, 71]], [2, 3]));
    const x = chain("x", [6, 7, 8, 9]);
    x.residues[2].name = "SER";
    const { rows } = alignedRows([chain("ref", [1, 2, 3, 4]), x], report);
    expect(rows[1].alignment?.labels).toEqual([
      "structure · Mapped · Fit retained (1/1 atom pairs retained)",
      "structure · Mapped · Fit partial (1/2 atom pairs retained)",
      "structure · Substitution · Fit excluded (0/1 atom pairs retained)",
      "structure · Mapped · No fit atoms",
    ]);
    expect(rows[1].alignment?.groups).toEqual(["1", "2", "3", "4"]);
  });

  it("orders chains by the reference block despite repeated numbering and excludes unrelated source entries", () => {
    const report = fit(mobile("copy", [[1, 8], [2, 6]]));
    const { rows } = alignedRows([chain("ref", [1]), chain("ref", [2], 2), chain("source", [6]),
      chain("copy", [6]), chain("copy", [8], 2)], report);
    expect(rows.map(row => row.key)).toEqual(["ref1", "copy2", "ref2", "copy1"]);
    expect(rows.map(row => row.alignment?.block)).toEqual(["ref1", "ref1", "ref2", "ref2"]);
    expect(rows.map(row => row.alignment?.groups[0])).toEqual(["1", "1", "2", "2"]);
  });

  it("rejects ambiguous endpoints including hidden alternatives and both sides of crossings", () => {
    const report = fit(mobile("x", [[1, 5], [1, 99], [2, 6], [3, 8], [4, 7], [5, 9], [6, 9], [7, 10]]));
    const { rows, warnings } = alignedRows([chain("ref", [1, 2, 3, 4, 5, 6, 7]), chain("x", [5, 6, 7, 8, 9, 10])], report);
    expect(rows[1].alignment?.groups).toEqual([null, "2", null, null, null, "7"]);
    expect(rows[0].alignment?.groups).toEqual([null, "2", null, null, null, null, "7"]);
    expect(warnings.join(" ")).toMatch(/Ambiguous.*Crossing/);
  });

  it("does not merge separate reference chains into the same axis", () => {
    const { rows, warnings } = alignedRows([chain("ref", [1]), chain("ref", [2], 2), chain("x", [8, 9])],
      fit(mobile("x", [[1, 8], [2, 9]])));
    expect(rows[2].alignment?.groups).toEqual([null, null]);
    expect(rows[2].alignment?.block).toBe("x1");
    expect(warnings.join(" ")).toMatch(/Ambiguous chain/);
  });

  it("shows partial evidence only for current visible rows", () => {
    const report = fit(mobile("x", [[1, 6], [2, 8]]));
    const rows = [chain("ref", [1, 2]), chain("x", [6])];
    const partial = alignedRows(rows, report);
    expect(partial.rows[0].alignment?.labels[1]).toBe("Counterpart unavailable");
    expect(partial.warnings.join(" ")).toMatch(/hidden or unavailable/);
    expect(alignedRows([rows[0]], report).rows).toEqual([]);
    expect(alignedRows([rows[1]], report).rows).toEqual([]);
    expect(alignedRows([rows[0], { ...rows[1], current: false }], report).rows).toEqual([]);
    expect(alignedRows([{ ...rows[0], artifactId: "changed" }, rows[1]], report).rows).toEqual([]);
    expect(alignedRows(rows, fit(report.mobiles[0], report.mobiles[0])).rows).toEqual([]);
  });
});

describe("selection through verified reference groups", () => {
  it("adds only whole mapped partners, preserving partial picks and ignoring other chains and insertions", () => {
    const rows = alignedRows([chain("ref", [1]), chain("ref", [2], 2), chain("x", [3, 4]), chain("y", [9])],
      fit(mobile("x", [[1, 4]]), mobile("y", [[1, 9]]))).rows;
    const result = selectedResidues(selectionIndex(rows), canonicalSelection([{ structure_id: "x", atom_id: 41 }]));
    expect(result.first).toEqual({ rowKey: "x1", residueId: 4 });
    expect(result.operand().atoms).toEqual([
      { structure_id: "ref", atom_id: 10 }, { structure_id: "ref", atom_id: 11 },
      { structure_id: "y", atom_id: 90 }, { structure_id: "y", atom_id: 91 },
    ]);
    expect(selectedResidues(selectionIndex(rows), canonicalSelection([{ structure_id: "x", atom_id: 30 }])).operand().atoms).toEqual([]);
  });

  it("does not propagate ambiguous pairs or missing projections", () => {
    const rows = alignedRows([chain("ref", [1]), chain("x", [2, 3])], fit(mobile("x", [[1, 2], [1, 3]]))).rows;
    const result = selectedResidues(selectionIndex(rows), canonicalSelection([{ structure_id: "ref", atom_id: 10 }]));
    expect(result.skipped).toBe(1);
    expect(result.operand().atoms).toEqual([]);
  });
});
