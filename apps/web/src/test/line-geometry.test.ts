import { expect, it } from "vitest";
import { parsePDB } from "molstar/lib/mol-io/reader/pdb/parser";
import { trajectoryFromPDB } from "molstar/lib/mol-model-formats/structure/pdb";
import { Structure, StructureElement } from "molstar/lib/mol-model/structure";
import { LineRepresentationProvider } from "molstar/lib/mol-repr/structure/representation/line";
import { ColorTheme } from "molstar/lib/mol-theme/color";
import type { LinesValues } from "molstar/lib/mol-gl/renderable/lines";
import { Theme } from "molstar/lib/mol-theme/theme";
import { SizeTheme } from "molstar/lib/mol-theme/size";
import { authoredBondInput, canonicalStructureBonds, overlayAuthoredBonds } from "../viewer/authoredBonds";
import { LineSize } from "../viewer/lineSize";
import { molstarRepresentationProfile } from "../viewer/settings";
import { proteinStructure } from "./molecular-fixtures";

async function mixedStructure(waters = 0) {
  const pdb = [
    "HETATM    1  O   HOH A   1       0.000   0.000   0.000  1.00 10.00           O  ",
    "HETATM    2  H1  HOH A   1       0.960   0.000   0.000  1.00 10.00           H  ",
    "HETATM    3  O   LIG B   2       5.000   0.000   0.000  1.00 10.00           O  ",
    "HETATM    4  C   LIG C   3       6.400   0.000   0.000  1.00 10.00           C  ",
    "HETATM    5 ZN    ZN D   4      10.000   0.000   0.000  1.00 10.00          ZN  ",
    ...Array.from({ length: waters }, (_, index) =>
      `HETATM${String(index + 6).padStart(5)}  O   HOH E${String(index + 1).padStart(4)}      15.000   0.000   0.000  1.00 10.00           O  `),
    "END",
  ].join("\n");
  const parsed = await parsePDB(pdb).run();
  if (parsed.isError) throw new Error(parsed.message);
  const model = (await trajectoryFromPDB(parsed.result).run()).representative;
  const source = proteinStructure();
  source.atoms = Array.from({ length: 5 + waters }, (_, source_index) => ({
    ...source.atoms[0], id: (source_index + 1) * 11, source_index,
  }));
  source.bonds = [[11, 22], [33, 44]].map(([atom_1_id, atom_2_id], id) => ({
    id, atom_1_id, atom_2_id, order: 1, aromatic: false, stereo: null, inferred: false,
  }));
  return canonicalStructureBonds(Structure.ofModel(overlayAuthoredBonds(model, authoredBondInput(source))));
}

it.each([4, 501])("draws Lines atoms, both kinds of bonds and a pickable lone ion (%i group preset)", async unitGroupCount => {
  const structure = await mixedStructure();
  const profile = molstarRepresentationProfile("line", { opacity: 1, hydrogenMode: "all", exactTarget: false, unitGroupCount });
  const provider = LineRepresentationProvider;
  const sizeThemeRegistry = SizeTheme.createRegistry();
  sizeThemeRegistry.add(LineSize);
  const repr = provider.factory({ colorThemeRegistry: ColorTheme.createRegistry(), sizeThemeRegistry }, provider.getParams);
  const theme = Theme.createEmpty();
  theme.size = sizeThemeRegistry.create(LineSize.name, { structure });
  repr.setTheme(theme);
  try {
    await repr.createOrUpdate(profile.typeParams, structure).run();
    const objects = repr.renderObjects.filter(object => object.values.drawCount.ref.value > 0);
    const points = objects.filter(object => object.type === "points");
    expect(points.reduce((count, object) => count + object.values.drawCount.ref.value * object.values.instanceCount.ref.value, 0)).toBe(5);
    const lines = objects.filter(object => object.type === "lines");
    // Two half-segments per single bond, three axes on the only unbonded atom.
    expect(lines.map(object => object.values.drawCount.ref.value / 6).sort()).toEqual([2, 2, 3]);
    for (const object of objects) {
      const values = object.values as LinesValues;
      const width = values.uSizeFactor.ref.value * values.uSize.ref.value;
      expect(values.dSizeType.ref.value).toBe("uniform");
      expect(width).toBe(object.type === "points" || values.drawCount.ref.value === 18 ? 8 : 2);
    }
    const cross = lines.find(object => object.values.drawCount.ref.value === 18)!;
    expect(cross.state.pickable).toBe(true);
    const hit = repr.getLoci({ objectId: cross.id, instanceId: 0, groupId: unitGroupCount > 500 ? 4 : 0 });
    if (!StructureElement.Loci.is(hit)) throw new Error("The ion has no atomic locus.");
    expect(StructureElement.Loci.size(hit)).toBe(1);
    expect(hit.elements[0].unit.elements[0]).toBe(4);
  } finally {
    repr.destroy();
  }
});


it("keeps the root point scale on sparse Lines overlays for both small and large entries", async () => {
  for (const waters of [0, 2500]) {
    const root = await mixedStructure(waters);
    expect(root.elementCount).toBe(5 + waters);
    const subset = Structure.create([root.units[0]], { parent: root });
    const location = StructureElement.Location.create(subset, subset.units[0], subset.units[0].elements[0]);
    expect(LineSize.factory({ structure: subset }, {}).size(location)).toBe(waters ? 1 : 4);
  }
});
