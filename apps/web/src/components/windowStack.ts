// Only nonmodal windows participate. Dialog hosts retain their own modal layers,
// focus return and picking ownership. Activation never remounts a window.
const stacks = new WeakMap<Document, HTMLElement[]>();

export function registerWindow(root: HTMLElement) {
  if (root.matches('[aria-modal="true"]')) return () => {};
  const doc = root.ownerDocument;
  const stack = stacks.get(doc) ?? [];
  stacks.set(doc, stack);
  const paint = () => stack.forEach((item, index) => {
    item.toggleAttribute("data-raised", index === 0);
    // Reserve 44 and above for application notices, menus and modal layers.
    item.style.setProperty("--window-layer", String(43 - index));
  });
  const activate = (event?: Event) => {
    if (event && (!(event.target instanceof Element)
      || event.target.closest('[role="dialog"], [data-floating-panel]') !== root
      || root.closest('[inert], [aria-hidden="true"]'))) return;
    if (stack[0] === root) return;
    const previous = stack.indexOf(root);
    if (previous >= 0) stack.splice(previous, 1);
    stack.unshift(root);
    paint();
  };
  activate();
  root.addEventListener("pointerdown", activate, true);
  root.addEventListener("focusin", activate);
  return () => {
    root.removeEventListener("pointerdown", activate, true);
    root.removeEventListener("focusin", activate);
    const index = stack.indexOf(root);
    if (index >= 0) stack.splice(index, 1);
    root.removeAttribute("data-raised");
    root.style.removeProperty("--window-layer");
    paint();
  };
}
