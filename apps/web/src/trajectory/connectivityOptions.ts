export interface Reference {
  format: "smiles" | "sdf" | "mol2";
  text: string;
  map: string;
}
export interface Evidence {
  counts: Record<"explicit" | "template" | "component" | "reference" | "geometry", number>;
  unresolved: number;
  samples: number[];
  issues: { residue_id: number; reason: string }[];
}

export function mappedReferences(references: Reference[]) {
  if (references.reduce((total, ref) => total + ref.text.length, 0) > 65536) {
    throw Error("Use at most 64 KiB of reference text in total.");
  }
  return references.map(({ format, text, map }) => {
    const ids = map.trim().split(/[\s,]+/);
    if (text.split("").some(c => c.charCodeAt(0) > 127 || !c.charCodeAt(0))) {
      throw Error("Use ASCII reference text.");
    }
    if (format === "smiles" && text.length > 2048) throw Error("Use at most 2,048 characters per SMILES.");
    if (!text.trim() || ids.length < 2 || ids.length > 256 ||
      ids.some(id => !/^[1-9]\d{0,6}$/.test(id) || Number(id) > 1_000_000) ||
      new Set(ids).size !== ids.length) {
      throw Error("Provide a ligand reference and a unique particle number for each reference atom.");
    }
    return { format, text, atom_ids: ids.map(Number) };
  });
}
