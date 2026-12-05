import { expect, test, type Page } from "@playwright/test";
import { installActiveSampler, installAppObservation } from "../qualification/entry-filters/activeFairness";

declare global { interface Window { activeSamplerRegressionMutations?: number } }

test.afterEach(async ({ page }, info) => {
  const observation = await page.evaluate(() => window.entryFilterActiveFairness ?? null);
  await info.attach("active-sampler-observation", { body: JSON.stringify(observation), contentType: "application/json" });
});

async function prepare(page: Page) {
  await installAppObservation(page);
  await page.goto("about:blank");
  await page.setContent(`<style>
    #scroller { position:fixed; top:80px; left:8px; width:260px; height:120px; overflow:auto }
    .spacer { height:calc(100vh + 80px) }
  </style><button id="edit" onclick="this.disabled=true">Edit</button>
  <div id="scroller"><div class="spacer"></div><dl class="ligand-properties-groups">
  <div><dt>Carbon atoms</dt><dd id="current">41</dd></div></dl><div style="height:200px"></div></div>`);
  await page.locator("#edit").evaluate(installActiveSampler, { oldValue: "41", nextValue: "40" });
  expect(await page.locator("dt").evaluate(element => element.getBoundingClientRect().top >= innerHeight)).toBe(true);
}

const sample = (page: Page) => page.evaluate(() => window.entryFilterActiveFairness!.sample!);
const frames = (page: Page) => page.evaluate(() => new Promise<void>(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}));
async function readyBelowViewport(page: Page) {
  await page.locator("#edit").click();
  await page.locator("#current").evaluate(element => { element.textContent = "40"; });
  await expect.poll(async () => (await sample(page)).rawReady).not.toBeNull();
  expect((await sample(page)).visibleReady).toBeNull();
}

test("observes prospective visible publication after scroll without a qualifying DOM mutation", async ({ page }) => {
  await prepare(page); await readyBelowViewport(page);
  await page.evaluate(() => {
    window.activeSamplerRegressionMutations = 0;
    new MutationObserver(records => { window.activeSamplerRegressionMutations! += records.length; })
      .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ["disabled", "aria-busy", "aria-hidden", "class", "style"] });
  });
  await page.locator("#current").scrollIntoViewIfNeeded(); await frames(page);
  expect(await page.evaluate(() => window.activeSamplerRegressionMutations)).toBe(0);
  await expect.poll(async () => (await sample(page)).visibleReady, { timeout: 2000 }).not.toBeNull();
  const observed = await sample(page);
  expect(observed.trusted).toBe(true); expect(observed.started).not.toBeNull();
  expect(observed.visibleReady!).toBeGreaterThanOrEqual(observed.started!);
  expect(observed.stopReason).toBe("complete"); expect(observed.framePending).toBe(false);
  expect(await page.evaluate(() => window.activeSamplerRegressionMutations)).toBe(0);
  await frames(page); expect((await sample(page)).animationFrames).toBe(observed.animationFrames);
});

for (const condition of ["hidden", "disconnected", "wrong value"] as const) {
  test(`does not publish a ${condition} current row`, async ({ page }) => {
    await prepare(page); await page.locator("#edit").click();
    await page.locator("#current").evaluate((element, condition) => {
      element.textContent = condition === "wrong value" ? "39" : "40";
      if (condition === "hidden") element.closest("dl")!.setAttribute("aria-hidden", "true");
      if (condition === "disconnected") element.closest("dl")!.remove();
    }, condition);
    if (condition !== "disconnected") await page.locator("#current").scrollIntoViewIfNeeded();
    await frames(page); expect((await sample(page)).visibleReady).toBeNull();
    await page.evaluate(() => window.entryFilterActiveFairnessSampler!.cancel("cancelled"));
  });
}

test("does not start from an untrusted click", async ({ page }) => {
  await prepare(page);
  await page.locator("#edit").evaluate(element => { (element as HTMLButtonElement).click(); });
  await page.locator("#current").evaluate(element => { element.textContent = "40"; });
  await page.locator("#current").scrollIntoViewIfNeeded(); await frames(page);
  const observed = await sample(page);
  expect(observed.started).toBeNull(); expect(observed.trusted).toBe(false);
  expect(observed.feedback).toBeNull(); expect(observed.rawReady).toBeNull(); expect(observed.visibleReady).toBeNull();
  expect(observed.animationFrames).toBe(0); expect(observed.framePending).toBe(false);
  await page.evaluate(() => window.entryFilterActiveFairnessSampler!.cancel("cancelled"));
});

test("requeries remounted current rows before prospective geometry sampling", async ({ page }) => {
  await prepare(page); await page.locator("#edit").click();
  expect(await page.locator("dl").evaluate(element => {
    const replacement = element.cloneNode(true) as Element;
    replacement.querySelector("dd")!.textContent = "40"; element.replaceWith(replacement);
    return element.isConnected;
  })).toBe(false);
  await expect.poll(async () => (await sample(page)).rawReady).not.toBeNull();
  expect((await sample(page)).visibleReady).toBeNull();
  await page.locator("#current").scrollIntoViewIfNeeded();
  await expect.poll(async () => (await sample(page)).visibleReady, { timeout: 2000 }).not.toBeNull();
  expect((await sample(page)).stopReason).toBe("complete");
});

for (const reason of ["cancelled", "pagehide"] as const) {
  test(`stops the sole pending frame on ${reason} and retains raw observation`, async ({ page }) => {
    await prepare(page); await readyBelowViewport(page);
    await page.evaluate(reason => {
      if (reason === "pagehide") window.dispatchEvent(new PageTransitionEvent("pagehide"));
      else window.entryFilterActiveFairnessSampler!.cancel("cancelled");
    }, reason);
    const stopped = await sample(page);
    expect(stopped.stopReason).toBe(reason); expect(stopped.stopped).toBe(true); expect(stopped.framePending).toBe(false);
    expect(stopped.rawReady).not.toBeNull(); expect(stopped.visibleReady).toBeNull();
    await page.locator("#current").scrollIntoViewIfNeeded(); await frames(page);
    expect(await sample(page)).toEqual(stopped);
  });
}
