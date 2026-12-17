import { expect, type Page } from "@playwright/test";

interface PresentationFrame { width: number; height: number; hash: number; colored: number }

export async function frame(page: Page): Promise<PresentationFrame> {
  const sample: { value: PresentationFrame | null } = { value: null };
  await expect.poll(async () => {
    sample.value = await page.locator("video").evaluate((video: HTMLVideoElement) => {
      if (video.hidden || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return null;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth; canvas.height = video.videoHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(video, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let hash = 2166136261;
      let colored = 0;
      for (let i = 0; i < data.length; i += 4) {
        hash = Math.imul(hash ^ data[i], 16777619);
        if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 35) colored++;
      }
      return { width: canvas.width, height: canvas.height, hash: hash >>> 0, colored };
    });
    return sample.value !== null;
  }).toBe(true);
  return sample.value!;
}

export async function matchesSource(child: Page, source: Buffer) {
  return child.locator("video").evaluate(async (video: HTMLVideoElement, png: string) => {
    if (video.hidden || video.readyState < 2) return { content: 0, fraction: 0 };
    const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const expected = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    ctx.drawImage(video, 0, 0);
    const actual = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let matching = 0, content = 0;
    for (let i = 0; i < expected.length; i += 4) {
      if (Math.max(...[0, 1, 2].map(c => Math.abs(expected[i + c] - expected[c]))) < 25) continue;
      content++;
      if (Math.max(...[0, 1, 2].map(c => Math.abs(expected[i + c] - actual[i + c]))) < 30) matching++;
    }
    return { content, fraction: matching / Math.max(1, content) };
  }, source.toString("base64"));
}

export async function sourceRaster(page: Page) {
  const encoded = await page.evaluate(async () => {
    const engine = window.interactionEngines.at(-1)! as unknown as {
      syncQueue: Promise<void>;
      plugin: { canvas3d: { requestDraw(): void; didDraw: { value: number } } };
    };
    await engine.syncQueue;
    const canvas = document.querySelector<HTMLCanvasElement>(".molstar-host canvas")!;
    const renderer = engine.plugin.canvas3d;
    let last = renderer.didDraw.value;
    renderer.requestDraw();
    // A draw request can precede shader completion and temporal sampling.
    // Require an actual draw followed by two quiet animation frames.
    const deadline = performance.now() + 5000;
    let quiet = -1;
    while (quiet < 2) {
      if (performance.now() >= deadline) throw new Error("Presentation source did not settle");
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (renderer.didDraw.value !== last) {
        last = renderer.didDraw.value;
        quiet = 0;
      } else if (quiet >= 0) quiet++;
    }
    return canvas.toDataURL().split(",")[1];
  });
  return Buffer.from(encoded, "base64");
}

export async function openPresentation(page: Page) {
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Detach viewer", exact: true }).click();
  const child = await opened;
  await expect(child.locator("video")).toBeVisible();
  return child;
}

export async function openProject(page: Page, name: string) {
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

export async function expectMirror(page: Page, child: Page) {
  await expect(child.locator("video")).toBeVisible();
  const source = await sourceRaster(page);
  await expect.poll(async () => (await matchesSource(child, source)).fraction).toBeGreaterThan(0.95);
  return source;
}

export async function expectStationaryMirror(page: Page, child: Page, committed: Buffer) {
  const lastDraw = () => page.evaluate(() => {
    const engine = window.interactionEngines.at(-1)! as unknown as {
      plugin: { canvas3d: { didDraw: { value: number } } };
    };
    return engine.plugin.canvas3d.didDraw.value;
  });
  const draw = await lastDraw();
  expect((await matchesSource(child, committed)).fraction).toBeGreaterThan(0.95);
  const events = await child.locator("video").evaluate(async (video: HTMLVideoElement) => {
    const track = (video.srcObject as MediaStream).getVideoTracks()[0];
    const interruptions: string[] = [];
    const report = (event: Event) => interruptions.push(event.type);
    const observer = new MutationObserver(() => interruptions.push("visibility"));
    observer.observe(video, { attributes: true, attributeFilter: ["hidden"] });
    track.addEventListener("mute", report);
    track.addEventListener("ended", report);
    try {
      if (video.hidden || track.muted || track.readyState !== "live") interruptions.push("inactive");
      await new Promise(resolve => setTimeout(resolve, 10000));
      return interruptions;
    } finally {
      observer.disconnect();
      track.removeEventListener("mute", report);
      track.removeEventListener("ended", report);
    }
  });
  expect(events).toEqual([]);
  expect(await lastDraw()).toBe(draw);
  expect((await matchesSource(child, committed)).fraction).toBeGreaterThan(0.95);
}
