// Isolate decode, loopback transfer and application-cache hits from drawing.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { cpus } from "node:os";

const [python, reader, file] = process.argv.slice(2);
if (!file || !["mdtraj", "MDAnalysis"].includes(reader)) {
  throw Error("Expected candidate Python executable, reader name and generated trajectory");
}
const child = spawn(python, ["-u", "-m", "tests.support.trajectory_transfer", resolve(file), "--serve", reader],
  { stdio: ["ignore", "pipe", "inherit"] });
const lines = createInterface({ input: child.stdout });
const end = once(child, "exit");
let browser;
try {
  const ready = await Promise.race([once(lines, "line"), end.then(() => { throw Error("Could not start reader"); })]);
  const { port, atoms, frames } = JSON.parse(ready[0]);
  if (frames < 32) throw Error("Generate at least 32 frames for random seeks.");
  browser = await chromium.launch({ headless: false, args: ["--use-gl=angle", "--use-angle=gl"] });
  const page = await browser.newPage();
  const origin = "http://127.0.0.1:52442/";
  await page.route(origin, route => route.fulfill({ contentType: "text/html", body: "<title>Transfer probe</title>" }));
  await page.goto(origin);
  const result = await page.evaluate(async ({ port, atoms, frames }) => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const gpu = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
    if (/swiftshader|llvmpipe|software/i.test(gpu)) throw Error("Hardware acceleration required");
    const cache = new Map();
    const samples = [];
    // Fixed pseudorandom order without replacement, including both endpoints.
    let seed = 242;
    const targets = new Set([frames - 1, 0]);
    while (targets.size < 32) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      targets.add(Math.floor((seed / 2 ** 32) * frames));
    }
    for (const index of targets) {
      const url = `http://127.0.0.1:${port}/${atoms}/${index}`;
      const start = performance.now();
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw Error(`Read failed ${response.status}`);
      const xyz = new Float32Array(await response.arrayBuffer());
      const elapsed = performance.now() - start;
      if (xyz.length !== atoms * 3 || !xyz.every(Number.isFinite)) throw Error("Invalid payload");
      const timing = performance.getEntriesByName(url).at(-1);
      const decode = timing?.serverTiming.find(entry => entry.name === "decode")?.duration;
      if (!Number.isFinite(decode)) throw Error("Missing decoder timing");
      if (cache.size === 4) cache.delete(cache.keys().next().value);
      cache.set(index, xyz);
      const hit = performance.now();
      const copy = cache.get(index).slice();
      const copyMs = performance.now() - hit;
      if (copy.at(-1) !== xyz.at(-1)) throw Error("Cache mismatch");
      samples.push({ index, elapsed, decode, copyMs });
    }
    return { gpu, samples };
  }, { port, atoms, frames });
  function distribution(values) {
    const times = values.sort((a, b) => a - b);
    const percentile = fraction => times[Math.ceil(times.length * fraction) - 1];
    return { p50: percentile(0.5), p95: percentile(0.95) };
  }
  console.log(JSON.stringify({
    reader, cpu: cpus()[0].model, browser: browser.version(), atoms, frames, bytes: atoms * 12,
    indexedFetchMs: distribution(result.samples.map(s => s.elapsed)),
    serverDecodeAndEncodeMs: distribution(result.samples.map(s => s.decode)),
    cachedBufferCopyMs: distribution(result.samples.map(s => s.copyMs)), ...result,
  }));
} finally {
  lines.close();
  child.kill();
  await browser?.close();
  await end;
}
