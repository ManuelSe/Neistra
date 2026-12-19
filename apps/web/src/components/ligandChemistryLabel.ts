function fragmentLabel(component: string | undefined, missing: string | undefined): string {
  const fragment = component ? `Current ${component} fragment` : "Current fragment";
  if (!missing) return fragment;
  return `${fragment} · ${missing} heavy ${missing === "1" ? "atom" : "atoms"} missing`;
}

const inferred = "Current · inferred chemistry";

export function drawingChemistryLabel(provenance?: string | null): string | undefined {
  if (!provenance) return;
  if (provenance === "standalone_capped") return "H-capped derivative · calculation only";
  if (provenance === "standalone_coordinated") return "Current · external coordination omitted";
  if (provenance === "working_current") return inferred;
  if (/^prepared_current:[A-Z0-9]+$/.test(provenance)) return inferred;
  const fragment = /^prepared_fragment:([A-Z0-9]+):([1-9]\d*)$/.exec(provenance);
  if (fragment) return fragmentLabel(fragment[1], fragment[2]);
}

export function propertyChemistryLabel(provenance: string[]): string | undefined {
  if (provenance.includes("prepared_fragment")) {
    const component = provenance.find(item => /^prepared_component_[A-Z0-9]+$/.test(item));
    const missing = provenance.find(item => /^prepared_missing_heavy_[1-9]\d*$/.test(item));
    return fragmentLabel(component?.slice("prepared_component_".length), missing?.slice("prepared_missing_heavy_".length));
  }
  if (provenance.includes("prepared_current")) return inferred;
  return provenance.map(drawingChemistryLabel).find(Boolean);
}
