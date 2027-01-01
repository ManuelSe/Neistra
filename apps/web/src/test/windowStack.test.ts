import { expect, it } from "vitest";
import { registerWindow } from "../components/windowStack";

it("preserves the activation order across modal and nonmodal dismissal", () => {
  const [a,b,c,modal] = Array.from({ length: 4 }, () => {
    const root = document.createElement("div");
    root.setAttribute("role", "dialog");
    return root;
  });
  modal.setAttribute("aria-modal", "true");
  a.append(modal);
  const remove = [a,b,c,modal].map(registerWindow);
  const layer = (el: HTMLElement) => el.style.getPropertyValue("--window-layer");
  modal.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect([a,b,c,modal].map(layer)).toEqual(["41","42","43",""]);
  a.dispatchEvent(new Event("focusin"));
  b.dispatchEvent(new Event("pointerdown"));
  expect([a,b,c].map(layer)).toEqual(["42","43","41"]);
  remove[3]();
  remove[1]();
  expect([a,b,c].map(layer)).toEqual(["43","","42"]);
  expect(a.hasAttribute("data-raised")).toBe(true);
  remove[0]();
  remove[2]();
});
