import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { Project } from "../../../apps/web/src/api/types";
import { showEntries } from "../support/navigation";

function recording(directory: string) {
  execFileSync(".venv/bin/python", ["-c", [
    "import sys",
    "from pathlib import Path",
    "from tests.support.trajectory_benchmark import generate",
    "from tests.support.trajectory_topology import write_topologies",
    "root = Path(sys.argv[1])",
    "root.mkdir(parents=True)",
    "write_topologies(root)",
    "generate(root / 'first', 15, 7)",
    "generate(root / 'other', 15, 9)",
    "generate(root / 'mismatch', 16, 5)",
  ].join("\n"), directory]);
  const file = (name: string, path: string) => ({
    name, mimeType: "application/octet-stream", buffer: readFileSync(join(directory, path)),
  });
  return {
    topology: file("pair.pdb", "pair.pdb"),
    wrong: file("wrong.xtc", "mismatch/frames.xtc"),
    first: file("run-one.xtc", "first/frames.xtc"),
    other: file("run-two.xtc", "other/frames.xtc"),
  };
}

async function entries(page: Page) {
  const browser = page.getByRole("region", { name: "Project browser", exact: true });
  if (!await browser.isVisible()) {
    await page.getByRole("button", { name: /^(Expand project browser|Project browser)$/ }).click();
  }
  await expect(browser).toBeVisible();
  await showEntries(page);
  return browser;
}

test("corrects a dropped recording and keeps two independent players beside a static entry", async ({
  page, request,
}, info) => {
  const files = recording(info.outputPath("simulation"));
  const name = "Trajectory pair " + Date.now();
  const created = await request.post("/api/v1/projects", { data: { name } });
  expect(created.status()).toBe(201);
  const url = "/api/v1/projects/" + (await created.json()).id;
  const readProject = async (): Promise<Project> => (await request.get(url)).json();
  await page.goto("/");
  await page.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(name) }).click();
  const open = page.getByRole("button", { name: "Import structures" }).first();
  const ordinary = page.getByRole("dialog", { name: "Import structures" });
  await open.click();
  await ordinary.locator('input[type="file"]').setInputFiles("tests/fixtures/formats/ethanol.mol");
  await ordinary.getByRole("button", { name: "Import", exact: true }).click();
  await expect(ordinary).toBeHidden();
  await expect(page.locator(".viewer-status")).toContainText("1 visible / 1 loaded");

  const dataTransfer = await page.evaluateHandle(payload => {
    const data = new DataTransfer();
    for (const file of payload) data.items.add(new File([new Uint8Array(file.data)], file.name));
    return data;
  }, [files.wrong, files.topology].map(file => ({ name: file.name, data: [...file.buffer] })));
  await page.locator(".workspace-root").dispatchEvent("drop", { dataTransfer });
  await dataTransfer.dispose();
  const pairing = page.getByRole("dialog", { name: "Import trajectory", exact: true });
  const validate = pairing.getByRole("button", { name: "Validate", exact: true });
  const publish = pairing.getByRole("button", { name: "Import trajectory", exact: true });
  await validate.click();
  await expect(pairing).toContainText("XTC atom count");
  expect((await readProject()).entries).toHaveLength(1);
  await pairing.getByLabel("Trajectory storage", { exact: true }).selectOption("copy");
  await pairing.getByLabel("Trajectory file", { exact: true }).setInputFiles(files.first);
  await validate.click();
  await publish.click();
  await expect(pairing).toBeHidden();

  await open.click();
  await ordinary.getByRole("button", { name: "Import trajectory" }).press("Enter");
  await expect(pairing.getByLabel("Topology storage")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.press("Enter");
  await ordinary.getByRole("button", { name: "Import trajectory" }).press("Enter");
  await pairing.getByLabel("Topology file", { exact: true }).setInputFiles(files.topology);
  await pairing.getByLabel("Trajectory file", { exact: true }).setInputFiles(files.other);
  await validate.click();
  await publish.click();
  await expect(pairing).toBeHidden();
  await expect(page.locator(".viewer-status")).toContainText("3 visible / 3 loaded");
  const dock = page.getByRole("region", { name: "Trajectory player" });
  await expect(dock).toContainText("1 / 9");
  await expect(dock).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(dock).toContainText("2 / 9");
  await page.keyboard.press("Space");
  await expect(dock.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(dock.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  const project = await readProject();
  const one = project.entries.find(entry => entry.name === "run-one")!;
  const two = project.entries.find(entry => entry.name === "run-two")!;
  expect(one.trajectory?.frame_count).toBe(7);
  expect(two.trajectory?.frame_count).toBe(9);
  expect(one.trajectory?.segments[0].id).not.toBe(two.trajectory?.segments[0].id);

  // A draw submitted before Pause may still land. Pin an exact inactive
  // sample and verify its persistence before changing players.
  await dock.press("End");
  await expect(dock).toContainText("9 / 9");
  await expect.poll(async () =>
    (await (await request.get(url + "/trajectories/" + two.id + "/presentation")).json()).settings.frame
  ).toBe(8);
  const browser = await entries(page);
  const player = (id: string) => browser.getByRole("button", { name: "Open player for " + id, exact: true });
  await expect(player("run-two")).toHaveAttribute("aria-pressed", "true");
  await player("run-one").click();
  await expect(dock).toContainText("1 / 7");
  const button = (name: string) => dock.getByRole("button", { name, exact: true });
  await button("Playback settings").click();
  const detail = page.getByRole("combobox", { name: /During playback/ });
  await expect(detail).toHaveValue("full");
  await detail.selectOption("points");
  await page.getByLabel("Frames per second").fill("0.5");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  const indicator = dock.locator(".trajectory-points");
  await button("Play").press("Enter");
  await expect(indicator).toHaveText("Fast · points");
  await expect(button("Pause")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(indicator).toHaveText("Full");
  await expect(button("Play")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(indicator).toHaveText("Fast · points");
  await button("First frame").click();
  await expect(indicator).toHaveText("Full");
  await expect(dock).toContainText("1 / 7");
  await button("Playback settings").click();
  await expect(detail).toHaveValue("points");
  await detail.selectOption("full");
  await page.getByLabel("Start frame", { exact: true }).fill("2");
  await page.getByLabel("Step", { exact: true }).fill("2");
  await page.getByLabel("Frames per second").fill("5");
  await page.getByLabel("Playback mode").selectOption("every");
  await page.getByRole("combobox", { name: "Repeat", exact: true }).selectOption("once");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await button("Play").click();
  await expect(dock).toContainText("6 / 7");
  await expect(button("Play")).toBeVisible();
  await dock.press("ArrowLeft");
  await expect(dock).toContainText("4 / 7");
  await button("Jump to time").click();
  await page.getByLabel("Time (ps)").fill("0.39");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(dock).toContainText("3 / 7");
  const settings = url + "/trajectories/" + one.id + "/presentation";
  await expect.poll(async () => (await (await request.get(settings)).json()).settings.frame).toBe(2);
  await button("Playback settings").click();
  await page.getByRole("spinbutton", { name: /Average frames/ }).fill("5");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  // Frame 3 is one sample from Start (2), so a 5-sample window becomes 3.
  await expect(dock).toContainText("Average of 3 frames");
  await button("Show recorded frame").click();
  await expect(button("Restore display")).toBeVisible();
  await button("Restore display").click();
  await expect(dock).toContainText("Average of 3 frames");
  await button("Display transforms").click();
  const transforms = page.getByRole("dialog", { name: "Display transforms" });
  await transforms.getByRole("combobox", { name: "Center on" }).selectOption("system");
  await transforms.getByRole("combobox", { name: "Periodic boundaries" }).selectOption("whole");
  await transforms.getByLabel("Show cell").check();
  await transforms.getByRole("button", { name: "Apply transforms" }).click();
  await expect(button("Display transforms")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await (await request.get(settings)).json()).settings.display.center).toBe("system");
  expect((await readProject()).revision).toBe(project.revision);
  const inactive = page.waitForResponse(response => response.url().includes(`/trajectories/${two.id}/frames/8?`) && response.ok());
  await page.reload();
  await inactive;
  await expect(dock).toContainText("3 / 7");
  await expect(button("Play")).toBeVisible();
  await expect(button("Display transforms")).toHaveAttribute("aria-pressed", "true");
  await expect(dock).toContainText("Average of 3 frames");
  await expect(button("Trajectory visibility")).toContainText("6 hidden");
  await button("Trajectory visibility").click();
  const visibility = page.getByRole("dialog", { name: "Trajectory visibility" });
  await visibility.getByRole("button", { name: "Show all" }).click();
  await visibility.getByRole("button", { name: "Apply visibility" }).click();
  await expect.poll(async () => (await readProject()).entries.find(entry => entry.id === one.id)?.viewer_settings.components.solvent).toBe(true);
  await expect(button("Trajectory visibility")).not.toContainText("hidden");
  await expect(dock).toContainText("3 / 7");
  await button("Last frame").click();
  await expect(dock).toContainText("6 / 7");
  await entries(page);
  await expect(player("run-one")).toHaveAttribute("aria-pressed", "true");
  await expect(player("run-two")).toHaveAttribute("aria-pressed", "false");

  await browser.getByRole("button", { name: "Actions for run-one", exact: true }).click();
  await page.getByRole("menuitem", { name: /Trajectory files/ }).click();
  const relink = page.getByRole("dialog", { name: "Trajectory files", exact: true });
  await relink.getByLabel("Trajectory storage", { exact: true }).selectOption("copy");
  await relink.getByLabel("Trajectory file", { exact: true }).setInputFiles(files.other);
  await relink.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(relink).toContainText("Source content changed");
  await relink.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(relink).toBeHidden();
  expect((await readProject()).entries.find(entry => entry.id === one.id)?.trajectory).toEqual(one.trajectory);
  for (const [target, file] of [[two, files.other], [one, files.first]] as const) {
    await entries(page);
    await browser.getByRole("button", { name: "Actions for " + target.name, exact: true }).click();
    await page.getByRole("menuitem", { name: /Trajectory files/ }).click();
    await relink.getByLabel("Trajectory storage", { exact: true }).selectOption("copy");
    await relink.getByLabel("Trajectory file", { exact: true }).setInputFiles(file);
    await relink.getByRole("button", { name: "Validate", exact: true }).click();
    await relink.getByRole("button", { name: "Save links", exact: true }).click();
    await expect(relink).toBeHidden();
    await expect(dock).toHaveAttribute("data-entry", one.id);
    await expect(button("Play")).toBeEnabled();
  }
  await button("Previous frame").click();
  await expect(dock).toContainText("4 / 7");
});

test("joins a restart, steps through the seam and extracts the recorded frame under averaging", async ({
  page, request,
}, info) => {
  const files = recording(info.outputPath("segments"));
  const name = "Joined run " + Date.now();
  const created = await request.post("/api/v1/projects", { data: { name } });
  const url = "/api/v1/projects/" + (await created.json()).id;
  await page.goto("/");
  await page.getByRole("button", { name: "Projects" }).click();
  await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp(name) }).click();
  await page.getByRole("button", { name: "Import structures" }).first().click();
  await page.getByRole("dialog", { name: "Import structures" }).getByRole("button", { name: "Import trajectory" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Import trajectory", exact: true });
  await dialog.getByLabel("Topology file", { exact: true }).setInputFiles(files.topology);
  await dialog.getByRole("button", { name: "Add segment" }).click();
  await dialog.getByLabel("Segment 1 file", { exact: true }).setInputFiles(files.first);
  await dialog.getByLabel("Segment 2 file", { exact: true }).setInputFiles(files.other);
  await dialog.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(dialog).toContainText("Break before segment 2");
  const commit = dialog.getByRole("button", { name: "Import trajectory", exact: true });
  await expect(commit).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /Same simulation and particle order/ }).check();
  await commit.click();
  await expect(dialog).toBeHidden();
  const dock = page.getByRole("region", { name: "Trajectory player" });
  const button = (name: string) => dock.getByRole("button", { name, exact: true });
  await expect(dock).toContainText("1 / 16");
  await button("Jump to frame").click();
  await page.getByLabel("Frame number").fill("7");
  await page.getByRole("button", { name: "Go", exact: true }).click();
  await expect(dock).toContainText("7 / 16");
  await button("Next frame").click();
  await expect(dock).toContainText("Segment 2 · run-two.xtc · Frame 1");
  await button("Previous frame").click();
  await expect(dock).toContainText("Segment 1 · run-one.xtc · Frame 7");
  await button("Playback settings").click();
  await page.getByRole("spinbutton", { name: /Average frames/ }).fill("3");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dock).toContainText("Window reduced");
  await button("Previous frame").click();
  await expect(dock).toContainText("Average of 3 frames");
  await button("Extract frame").click();
  const extract = page.getByRole("dialog", { name: "Extract frame" });
  await expect(extract).toContainText("Recorded frame 6");
  await expect(extract).toContainText("Average of 3 frames");
  await extract.getByRole("button", { name: "Extract recorded frame" }).click();
  await expect(extract).toBeHidden();
  const project = await (await request.get(url)).json() as Project;
  expect(project.entries).toHaveLength(2);
  expect(project.entries.find(item => !item.trajectory)?.locked).toBe(false);
  await expect(dock).toContainText("6 / 16");
});
