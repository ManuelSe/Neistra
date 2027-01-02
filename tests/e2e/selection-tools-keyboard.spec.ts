import { expect, test, type Page } from "@playwright/test";
import { prepare } from "./support/interactions";
import { openSelectionTools } from "./support/navigation";

async function usableWorkspaceFocus(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body || active.tabIndex < 0
      || active.hasAttribute("data-radix-focus-guard") || active.closest('.selection-tools')
      || active.matches(":disabled") || active.getAttribute("aria-disabled") === "true") return false;
    const rect = active.getBoundingClientRect(), style = getComputedStyle(active);
    return active.isConnected && rect.width > 0 && rect.height > 0
      && style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
  });
}

test("leaves Selection tools in both Tab directions without closing or changing its draft", async ({ page, request }) => {
  const project = await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Selection keyboard traversal");
  const tools = await openSelectionTools(page);
  const value = tools.getByRole("textbox", { name: "Value", exact: true });
  await value.fill("C");
  const close = tools.getByRole("button", { name: "Close selection tools", exact: true });
  const companion = tools.getByRole("button", { name: "Show Measurements", exact: true });
  const first = await companion.isVisible() ? companion : tools.getByRole("button", { name: "Move Selection tools", exact: true });
  await first.focus();
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => usableWorkspaceFocus(page)).toBe(true);
  await expect(tools).toBeVisible();
  await expect(value).toHaveValue("C");

  const last = tools.getByRole("combobox", { name: "Result", exact: true });
  await last.focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => usableWorkspaceFocus(page)).toBe(true);
  await expect(tools).toBeVisible();
  await expect(value).toHaveValue("C");

  // An independently opened modal keeps its normal loop and Escape ownership.
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  const projects = page.getByRole("dialog", { name: "Projects", exact: true });
  await expect(projects).toBeVisible();
  const modalClose = projects.getByRole("button", { name: "Close dialog", exact: true });
  await modalClose.focus();
  await page.keyboard.press("Shift+Tab");
  expect(await projects.evaluate(node => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(projects).toBeHidden();
  // Let the modal finish returning focus before closing the modeless tools.
  await expect(page.getByRole("button", { name: "Projects", exact: true })).toBeFocused();
  await expect(tools).toBeVisible();
  await expect(value).toHaveValue("C");

  await close.focus();
  await page.keyboard.press("Escape");
  await expect(tools).toBeHidden();
  await expect(page.getByRole("button", { name: "Selection tools", exact: true })).toBeFocused();
  expect(await (await request.get(`/api/v1/projects/${project.id}`)).json()).toEqual(project);
});
