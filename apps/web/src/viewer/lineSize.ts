import { StructureElement } from "molstar/lib/mol-model/structure";
import { getStructureQuality } from "molstar/lib/mol-repr/util";
import type { SizeTheme } from "molstar/lib/mol-theme/size";

// Each Lines visual has homogeneous locations. Resolve one uniform per visual
// so atom dots extend beyond their bonds without an extra layer or size texture.
export const LineSize: SizeTheme.Provider<Record<string, never>> = {
  name: "neistra-line-size",
  label: "Lines",
  category: "",
  getParams: () => ({}),
  defaultValues: {},
  isApplicable: ctx => Boolean(ctx.structure),
  factory: ({ structure }, props) => {
    // Use the same automatic quality tier as the native renderer, always
    // on the root so selection, isolation and visibility cannot change scale.
    const atomSize = structure && getStructureQuality(structure.root) === "higher" ? 3 : 1;
    return {
      factory: LineSize.factory,
      granularity: "uniform",
      size: location => StructureElement.Location.is(location) ? atomSize : 1,
      props,
    };
  },
};
