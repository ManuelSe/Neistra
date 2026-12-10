import { expect, type Page } from "@playwright/test";

async function closeCompactPanel(page: Page) {
  const panel = page.locator("aside.mobile-panel[role=dialog]:visible");
  if (!await panel.isVisible()) return;
  await panel.focus();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}

/** Open the sole information presenter without changing its inspected entry. */
export async function openLigandInformation(page: Page) {
  const panel = page.getByRole("region", { name: "Ligand information panel", exact: true });
  const mobile = page.getByRole("button", { name: "Ligand information", exact: true });
  const compact = await page.evaluate(() => matchMedia("(max-width: 840px)").matches);
  await expect(mobile).toHaveCount(compact ? 1 : 0);
  if (!await panel.isVisible()) {
    if (compact) {
      await closeCompactPanel(page);
      await mobile.click();
    } else await page.getByRole("button", { name: "Expand ligand information", exact: true }).click();
  }
  await expect(panel).toBeVisible();
  return panel;
}

/** Open the independent nonmodal selection task without entering information tools. */
export async function openSelectionTools(page: Page) {
  await closeCompactPanel(page);
  const tools = page.getByRole("dialog", { name: "Selection tools", exact: true });
  if (!await tools.isVisible()) await page.getByRole("button", { name: "Selection tools", exact: true }).click();
  await expect(tools).toBeVisible();
  await expect(tools).not.toHaveAttribute("aria-modal", "true");
  return tools;
}

/** Use the task's owned Close action and leave its normal focus return intact. */
export async function closeSelectionTools(page: Page) {
  const tools = page.getByRole("dialog", { name: "Selection tools", exact: true });
  const wasOpen = await tools.isVisible();
  if (wasOpen) await tools.getByRole("button", { name: "Close selection tools", exact: true }).click();
  await expect(tools).toBeHidden();
  if (wasOpen) await expect(page.getByRole("button", { name: "Selection tools", exact: true })).toHaveAttribute("aria-expanded", "false");
}

/** Enter retained advanced editing through the current Edit task and an explicit category. */
export async function openMoreEditingTools(page: Page, category?: "Molecule" | "Protein") {
  await closeCompactPanel(page);
  const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
  if (!await editor.isVisible()) await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
  await expect(editor).toBeVisible();
  const tools = editor.getByRole("region", { name: "More editing tools", exact: true });
  if (!await tools.isVisible()) await editor.getByRole("button", { name: "More editing tools", exact: true }).click();
  await expect(tools).toBeVisible();
  if (category) {
    const choice = tools.getByRole("group", { name: "More editing categories", exact: true }).getByRole("button", { name: category, exact: true });
    if (await choice.getAttribute("aria-pressed") !== "true") await choice.click();
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(tools.getByRole("combobox", { name: category === "Molecule" ? "Ligand" : "Protein", exact: true })).toBeVisible();
  }
  return tools;
}

export async function showEntries(page: Page) {
  const tab = page.getByRole("tab", { name: "Entries", exact: true });
  if (await tab.isVisible()) await tab.click();
}

export async function browseComponents(page: Page, entryName: string) {
  await showEntries(page);
  await page.getByRole("button", { name: `Actions for ${entryName}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Components", exact: true }).click();
  await expect(page.locator(".component-parent")).toContainText(entryName);
  await expect(page.getByRole("region", { name: "Component browser", exact: true })
    .getByRole("heading", { name: "Components", exact: true })).toBeFocused();
}
