// Linux reference-host qualification only. Run against a disposable installed
// project store with the generated data linked under NEISTRA_TRAJECTORY_ROOT.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { cpus, loadavg, release } from "node:os";
import { parseArgs } from "node:util";
import { chromium, expect } from "@playwright/test";

const { values } = parseArgs({ options: {
  url: { type: "string", default: "http://127.0.0.1:18742" },
  supervisor: { type: "string" }, large: { type: "boolean" }, smoke: { type: "boolean" },
  seconds: { type: "string" }, range: { type: "string" }, frames: { type: "string" },
  topology: { type: "string" }, segment: { type: "string" },
} });
const { large, smoke, url } = values;
const seconds = Number(values.seconds ?? (smoke ? 4 : 90));
const frames = Number(values.frames ?? (large ? 832000 : 48));
assert(Number.isInteger(frames) && frames >= 48);
assert(Number.isFinite(seconds) && seconds >= 2);
const topology = values.topology ?? (large ? "large.pdb" : "pair.pdb");
const segment = values.segment ?? (large ? "large.dcd" : "frames.xtc");
const viewport = { width: 1080, height: 720 };
const browser = await chromium.launch({ headless: false,
  args: ["--use-gl=angle", "--use-angle=gl", "--enable-precise-memory-info"] });
const page = await browser.newPage({ viewport, baseURL: url });
const session = await browser.newBrowserCDPSession();
const result = { topology, segment, frames, seconds, viewport, cpu: cpus()[0].model, kernel: release(),
  chromium: browser.version(), load: [loadavg()], started: new Date().toISOString(), errors: [], requests: {}, runs: [] };
page.setDefaultTimeout(30000);
page.on("pageerror", e => result.errors.push(e.message));
page.on("console", message => { if (message.type() === "error") result.errors.push(message.text()); });
page.on("response", response => {
  const key = /\/(copy|link|validate|commit)(?:[/?]|$)/.exec(response.url())?.[1];
  if (key) {
    const timing = response.request().timing();
    (result.requests[key] ??= []).push({ status: response.status(), headersMs: timing.responseStart });
  }
});
const dock = page.getByRole("region", { name: "Trajectory player" });
const button = (name, root = dock) => root.getByRole("button", { name, exact: true });
const dialog = name => page.getByRole("dialog", { name, exact: true });
const readout = button("Jump to frame");
const now = () => performance.now();
async function settled(i) {
  if (i) await expect(readout).toHaveText(i + " / " + frames, { timeout: 60000 });
  await expect(button("Play")).toBeEnabled({ timeout: 60000 });
  await dock.locator(".trajectory-buffer").waitFor({ state: "hidden" });
  await expect(dock.getByRole("alert")).toHaveCount(0);
}

async function open() {
  await page.goto("/");
  result.gpu = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const name = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return name;
  });
  assert.match(result.gpu, /ANGLE.*Radeon 780M/i);
  const name = "Qualification " + Date.now();
  const resp = await page.request.post("/api/v1/projects", { data: { name } });
  assert.equal(resp.status(), 201);
  await button("Projects", page).click();
  await dialog("Projects").getByRole("button", { name: new RegExp(name) }).click();
  await button("Import structures", page).first().click();
  await button("Import trajectory", dialog("Import structures")).click();
  const pair = dialog("Import trajectory");
  for (const [role, path] of [["Topology", topology], ["Trajectory", segment]]) {
    const title = "Browse " + role.toLowerCase();
    await button(title, pair).click();
    const files = dialog(title);
    while (await button("Parent folder", files).isEnabled()) await button("Parent folder", files).click();
    const parts = path.split("/");
    const file = parts.pop();
    for (const part of parts) await button("Open " + part, files).click();
    await button("Choose " + file, files).click();
    await pair.getByLabel(role + " storage").selectOption("link");
  }
  let t = now();
  await button("Validate", pair).click();
  const commit = button("Import trajectory", pair);
  await expect(commit.or(pair.getByRole("alert"))).toBeVisible({ timeout: 1200000 });
  assert.equal(await pair.getByRole("alert").count(), 0, await pair.innerText());
  result.validateMs = now() - t;
  result.preview = await pair.innerText();
  t = now();
  await commit.click();
  await settled(1);
  result.publishToPresentedMs = now() - t;
  const project = await (await page.request.get("/api/v1/projects/" + (await resp.json()).id)).json();
  const source = project.entries[0].trajectory;
  assert.equal(source.frame_count, frames);
  assert.equal(source.atom_count, large ? 10001 : 15);
  result.sources = [source.topology, ...source.segments].map(({ name, sha256, size, mode }) => ({ name, sha256, size, mode }));
  assert(result.sources.every(s => s.mode === "link"));
  t = now();
  await page.reload();
  await settled(1);
  result.reloadToPresentedMs = now() - t;
  result.hidden = await button("Trajectory visibility").innerText();
  assert.match(result.hidden, /hidden/);
}

function distribution(values) {
  const sorted = values.toSorted((a,b) => a-b);
  return { n: values.length, p50: sorted[Math.ceil(values.length * .5)-1],
    p95: sorted[Math.ceil(values.length * .95)-1], max: sorted.at(-1) };
}

// Observe the UI commit in the page clock. Playwright assertion retry
// intervals can otherwise dwarf the latency under measurement.
async function timedClick(trigger, target) {
  await trigger.evaluate((button, expected) => {
    const dock = document.querySelector(".trajectory-dock");
    const done = () => !dock.querySelector(".trajectory-buffer") &&
      (expected ? parseInt(dock.querySelector(".trajectory-readout").textContent, 10) === expected :
        !!dock.querySelector('[aria-label="Play"]:not(:disabled)'));
    window.elapsed = undefined;
    button.addEventListener("click", () => {
      const start = performance.now();
      const observer = new MutationObserver(() => {
        if (done()) {
          window.elapsed = performance.now() - start;
          observer.disconnect();
        }
      });
      observer.observe(dock, { attributes: true, subtree: true, childList: true, characterData: true });
    }, { capture: true, once: true });
  }, target);
  await trigger.click();
  await page.waitForFunction(() => Number.isFinite(window.elapsed));
  return page.evaluate(() => window.elapsed);
}

async function seek(i) {
  await readout.click();
  await page.getByLabel("Frame number").fill(String(i));
  const elapsed = await timedClick(button("Go", dialog("Jump to frame")), i);
  await settled(i);
  return elapsed;
}

function rssOf(id) {
  try {
    return Number(/VmRSS:\s+(\d+)/.exec(readFileSync("/proc/" + id + "/status", "utf8"))[1]) * 1024;
  } catch { return 0; } // A transient process may already have exited.
}

function serverRss(root) {
  const pids = new Set([root]);
  let total = 0;
  for (const pid of pids) {
    total += rssOf(pid);
    try {
      // The decoder is spawned by an API worker thread.
      for (const thread of readdirSync(`/proc/${pid}/task`)) {
        const children = readFileSync(`/proc/${pid}/task/${thread}/children`, "utf8");
        for (const id of children.trim().split(/\s+/)) if (id) pids.add(Number(id));
      }
    } catch { /* A short-lived child may have exited. */ }
  }
  assert(total > 0);
  return total;
}

async function navigation() {
  const camera = async () => (await (await page.request.get("/api/v1/workspace/presentation")).json()).camera;
  const box = await page.locator(".molstar-host canvas").boundingBox();
  const x = box.x + box.width * .52, y = box.y + box.height * .6;
  await button("Play").click();
  const before = await camera();
  const initialFrame = await readout.innerText();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y - 15, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await camera()).position, { timeout: 15000 }).not.toEqual(before.position);
  const rotated = await camera();
  const distance = c => Math.hypot(...c.position.map((v, i) => v - c.target[i]));
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => Math.abs(distance(await camera()) - distance(rotated)), { timeout: 15000 }).toBeGreaterThan(.001);
  await expect(readout).not.toHaveText(initialFrame);
  result.navigation = { before, rotated, zoomed: await camera(), initialFrame, laterFrame: await readout.innerText() };
  await button("Pause").click();
  await settled();
}

async function sample() {
  const processes = (await session.send("SystemInfo.getProcessInfo")).processInfo;
  const rss = processes.reduce((sum, { id }) => sum + rssOf(id), 0);
  const appRss = values.supervisor ? serverRss(Number(values.supervisor)) : undefined;
  return { rss, appRss, ...await page.evaluate(() => ({
    ms: performance.now(), heap: performance.memory.usedJSHeapSize,
    diagnostics: [...document.querySelectorAll(".trajectory-info")].find(e => e.innerText.includes("FPS"))?.innerText,
  })) };
}

async function run(name, direction, average = 1) {
  const end = Number(values.range ?? Math.min(frames, smoke ? 12 : 120));
  assert(Number.isInteger(end) && end >= 4 && end <= frames);
  if (parseInt(await readout.innerText(), 10) !== (direction === 1 ? 2 : end-1)) await seek(direction === 1 ? 2 : end-1);
  await button("Playback settings").click();
  const panel = dialog("Playback settings");
  await panel.locator("[name=end]").fill(String(end));
  await panel.locator("[name=direction]").selectOption(String(direction));
  await panel.locator("[name=mode]").selectOption("every");
  await panel.locator("[name=window]").fill(String(average));
  await panel.locator("[name=diagnostics]").check();
  await button("Apply", panel).click();
  if (average > 1) await expect(dock).toContainText("Average of 3 frames", { timeout: 30000 });
  await settled();
  await readout.evaluate(node => {
    const draws = [];
    const observer = new MutationObserver(() => {
      const index = parseInt(node.textContent, 10);
      if (index !== draws.at(-1)?.index) draws.push({ index, ms: performance.now() });
    });
    observer.observe(node, { childList: true, characterData: true, subtree: true });
    window.finishDraws = () => { observer.disconnect(); return draws; };
  });
  const memory = [];
  const start = now();
  await button("Play").click();
  do {
    await page.waitForTimeout(Math.min(seconds * 250, 2000));
    memory.push(await sample());
  } while (now() - start < seconds * 1000);
  const pauseMs = await timedClick(button("Pause"));
  await settled();
  const draws = await page.evaluate(() => window.finishDraws());
  assert(draws.length >= 2, "Insufficient presented samples");
  let wraps = 0;
  const gaps = draws.slice(1).map(({ index, ms }, i) => {
    const prev = draws[i];
    assert.equal(index, ((prev.index - 1 + end + direction) % end) + 1);
    if ((index-prev.index)*direction < 0) wraps++;
    return ms - prev.ms;
  });
  const summary = { name, direction, average, end, mode: "every", fpsTarget: 24, wraps, pauseMs,
    presented: draws.length, first: draws[0], last: draws.at(-1),
    fps: gaps.length * 1000 / (draws.at(-1).ms - draws[0].ms),
    intervalsMs: distribution(gaps), memory };
  console.error(name, summary.fps, "FPS", wraps, "wraps");
  result.runs.push(summary);
  assert(memory.some(m => m.diagnostics));
}

try {
  await open();
  const indices = [frames, 1, ...[.72,.09,.57,.18,.84,.33,.68,.21,.42,.89].map(x => Math.floor(frames*x))];
  result.seeks = [];
  for (const i of [...indices, ...indices]) result.seeks.push({ frame: i, ms: await seek(i) });
  result.firstPassMs = distribution(result.seeks.slice(0, indices.length).map(v => v.ms));
  result.secondPassMs = distribution(result.seeks.slice(indices.length).map(v => v.ms));
  await run("hidden", 1);
  await button("Trajectory visibility").click();
  const visibility = dialog("Trajectory visibility");
  await button("Show all", visibility).click();
  await button("Apply visibility", visibility).click();
  await expect(button("Trajectory visibility")).not.toContainText("hidden");
  await settled();
  await run("all", 1);
  await run("reverse", -1);
  await navigation();
  await button("Display transforms").click();
  const transforms = dialog("Display transforms");
  if (large) await transforms.getByRole("combobox", { name: "Align on" }).selectOption("ca");
  await transforms.getByRole("combobox", { name: "Center on" }).selectOption("system");
  await button("Apply transforms", transforms).click();
  await expect(button("Display transforms")).toHaveAttribute("aria-pressed", "true");
  await run("centered average" + (large ? " with CA fit" : ""), 1, 3);
  result.load.push(loadavg());
  assert.deepEqual(result.errors, []);
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(JSON.stringify(result), (await page.locator("body").innerText()).slice(-1200));
  throw error;
} finally {
  await browser.close();
}
