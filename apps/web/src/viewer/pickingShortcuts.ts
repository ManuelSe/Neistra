import type { Canvas3DAttribs } from "molstar/lib/mol-canvas3d/canvas3d";
import type { SelectionGranularity } from "../api/types";

const modes = new Map<string, SelectionGranularity>([
  ["a", "atom"], ["r", "residue"], ["c", "chain"], ["s", "structure"],
]);

/** The caller owns viewport focus and movement mode. Use the typed letter across keyboard layouts. */
export function pickingShortcut(event: KeyboardEvent): SelectionGranularity | null {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const mode = modes.get(event.key.toLowerCase());
  if (!mode) return null;
  const target = event.target instanceof Element ? event.target : document.activeElement;
  if (target?.closest('input, textarea, select, [role="textbox"], [role="combobox"], [contenteditable]:not([contenteditable="false"]), dialog, [role="dialog"], [role="alertdialog"]')
    || document.querySelector('dialog[open], :is([role="dialog"], [role="alertdialog"]):not([aria-modal="false"]):not([aria-hidden="true"])')) return null;
  return mode;
}

type TrackballBindings = Canvas3DAttribs["trackball"]["bindings"];

/** Keep shared defaults intact, including gamepad movement on the same action. */
export function withoutPickingKeys(bindings: TrackballBindings): TrackballBindings {
  const filtered = { ...bindings };
  for (const action of Object.keys(bindings) as (keyof TrackballBindings)[]) {
    const binding = bindings[action];
    const triggers = binding.triggers.filter(({ code, modifiers }) =>
      !code || !modes.has(code.replace(/^Key/, "").toLowerCase())
      || (modifiers && Object.values(modifiers).some(Boolean)));
    if (triggers.length !== binding.triggers.length) filtered[action] = { ...binding, triggers };
  }
  return filtered;
}
