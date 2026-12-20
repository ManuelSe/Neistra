import { DefaultTrackballBindings } from "molstar/lib/mol-canvas3d/controls/trackball";
import { describe, expect, it } from "vitest";
import { pickingShortcut, withoutPickingKeys } from "../viewer/pickingShortcuts";

function key(init: KeyboardEventInit = {}) {
  return new KeyboardEvent("keydown", { key: "a", cancelable: true, ...init });
}

describe("viewport picking shortcuts", () => {
  it.each([["a", "atom"], ["R", "residue"], ["c", "chain"], ["s", "structure"]])(
    "maps the typed letter %s independently of physical layout", (letter, expected) => {
      expect(pickingShortcut(key({ key: letter, code: "KeyQ" }))).toBe(expected);
    },
  );

  it("leaves modified, composed, repeated and consumed keys alone", () => {
    for (const init of [{ altKey: true }, { shiftKey: true }, { metaKey: true }, { ctrlKey: true },
      { repeat: true }, { isComposing: true }, { key: "q", code: "KeyA" }]) {
      expect(pickingShortcut(key(init))).toBeNull();
    }
    const consumed = key();
    consumed.preventDefault();
    expect(pickingShortcut(consumed)).toBeNull();
  });

  it("protects editors, dialog descendants and modal focus transitions", () => {
    const root = document.createElement("div");
    document.body.append(root);
    try {
      root.innerHTML = '<input><textarea></textarea><select></select><div contenteditable><span></span></div><section role="dialog" aria-modal="false"><button></button></section>';
      for (const target of root.querySelectorAll("input, textarea, select, span, button")) {
        const event = key();
        target.dispatchEvent(event);
        expect(pickingShortcut(event)).toBeNull();
      }
      expect(pickingShortcut(key())).toBe("atom");
      root.querySelector("section")!.setAttribute("aria-modal", "true");
      expect(pickingShortcut(key())).toBeNull();
    } finally {
      root.remove();
    }
  });

  it("removes conflicting native keys without mutating defaults or losing gamepad actions", () => {
    const filtered = withoutPickingKeys(DefaultTrackballBindings);
    expect(filtered.keyMoveLeft.triggers).toEqual([]);
    expect(filtered.keyMoveUp.triggers).toEqual([]);
    expect(filtered.keyMoveBack.triggers.map(t => t.code)).toEqual(["GamepadDown"]);
    expect(DefaultTrackballBindings.keyMoveBack.triggers.map(t => t.code)).toEqual(["KeyS", "GamepadDown"]);
    expect(filtered.keyMoveForward).toBe(DefaultTrackballBindings.keyMoveForward);
    expect(filtered.dragPan).toBe(DefaultTrackballBindings.dragPan);
  });
});
