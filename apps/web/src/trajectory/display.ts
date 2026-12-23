export interface DisplaySettings {
  pbc: "off" | "whole" | "wrap" | "solvent" | "continuous";
  center: "off" | "system" | "protein" | "ligand" | "molecule" | "selection";
  center_ids: number[];
  fit: "off" | "backbone" | "ca" | "heavy" | "selection";
  fit_ids: number[];
  reference: number;
  show_box: boolean;
}

export const recorded: DisplaySettings = {
  pbc: "off", center: "off", center_ids: [], fit: "off", fit_ids: [], reference: 0, show_box: false,
};

export function hasDisplay(display?: DisplaySettings) {
  return !!display && (display.pbc !== "off" || display.center !== "off" || display.fit !== "off" || display.show_box);
}
