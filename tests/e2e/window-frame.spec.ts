import { expect, test, type Locator } from "@playwright/test";
import { prepare } from "./support/interactions";
import { openSelectionTools, closeSelectionTools } from "./support/navigation";

async function checkControls(frame: Locator, touch: boolean) {
  const heading = frame.locator(".window-heading").first();
  await expect(heading).toBeVisible();
  await expect.poll(() => heading.evaluate((element, min) => {
    const buttons = Array.from(element.querySelectorAll("button")).filter(button => button.offsetWidth);
    return buttons.length > 0 && buttons.every(button => {
      const box = button.getBoundingClientRect();
      return box.width >= min && box.height >= min && box.left >= 0 && box.right <= innerWidth
        && button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
  }, touch ? 44 : 24)).toBe(true);
}

for (const theme of ["light", "dark"]) test(`shared frames preserve drafts and explicit choices in ${theme}`, async ({ page, request }, info) => {
  const touch = info.project.name === "mobile-chromium";
  await prepare(page, request, ["tests/fixtures/editing/ethanol-3d.mol"], "Window controls");
  const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
  if (await button("Dismiss message").isVisible()) await button("Dismiss message").click();
  if (await button(`Use ${theme} theme`).isVisible()) await button(`Use ${theme} theme`).click();
  if (touch) await page.setViewportSize({ width: 320, height: 700 });
  const tools = await openSelectionTools(page);
  const draft = tools.getByRole("textbox", { name: "Value", exact: true });
  await draft.fill("C");
  const maximize = button("Maximize Selection tools");
  if (touch) await maximize.tap();
  else await maximize.click();
  await checkControls(tools, touch);
  await button("Restore Selection tools").click();
  await expect(draft).toHaveValue("C");
  await maximize.focus();
  await page.keyboard.press("Tab");
  await expect(button("Close selection tools")).toBeFocused();
  await checkControls(tools, touch);
  await page.screenshot({ path: info.outputPath("selection.png") });
  await closeSelectionTools(page);

  await button("Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await checkControls(settings, touch);
  await expect(settings).toHaveAttribute("aria-modal", "true");
  await button("Maximize window").hover();
  await page.screenshot({ path: info.outputPath("settings.png") });
  await page.keyboard.press("Escape");
  await expect(button("Settings")).toBeFocused();

  if (touch) await button("Project browser").click();
  await button("New molecule").click();
  const prompt = page.getByRole("dialog", { name: "New molecule", exact: true });
  await checkControls(prompt, touch);
  await expect(prompt.getByRole("button", { name: /Maximize|Collapse|Resize/ })).toHaveCount(0);
  await expect(prompt.getByRole("textbox").first()).toBeFocused();
  await page.screenshot({ path: info.outputPath("input.png") });
  await page.keyboard.press("Escape");
  await expect(prompt).toBeHidden();
});
