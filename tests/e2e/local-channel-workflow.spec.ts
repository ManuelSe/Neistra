import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { ImportResult, Project, Selection, SelectionChannelAppearanceChange, StructureProjection, ViewerSettings } from "../../apps/web/src/api/types";
import { selectPair } from "./support/modeling";

type LocalViewerSettings = Extract<ViewerSettings, { schema_version: 3 }>;

function residueFixture(projection: StructureProjection, chainName: string, number: number, name: string) {
  const { atoms, chains, residues } = projection.structure;
  const chain = chains.find(candidate => candidate.name === chainName);
  const residue = residues.find(candidate => candidate.chain_id === chain?.id && candidate.author_number === number);
  if (!residue || residue.name !== name) throw new Error(`Missing deposited ${name} ${number} on chain ${chainName}`);
  const members = atoms.filter(atom => atom.residue_id === residue.id);
  const trace = members.find(atom => atom.name === "CA");
  if (!trace || members.length < 2) throw new Error(`Missing complete residue at ${chainName} ${number}`);
  return { residueId: residue.id, traceId: trace.id, atomIds: members.map(atom => atom.id).sort((a, b) => a - b) };
}

const currentSelection = (page: Page): Promise<Selection> => page.evaluate(async () => {
  const path = "/src/store/selection.ts";
  const { useSelectionStore } = await import(/* @vite-ignore */ path);
  return useSelectionStore.getState().selection;
});

test("keeps local polymer and atom detail changes independent across 1FAP chains, history and reload", async ({ page, request }, info) => {
  test.setTimeout(120_000);
  const original = readFileSync("tests/fixtures/complex/1fap.cif");
  const created = await request.post("/api/v1/projects", {
    data: { name: `Local appearance 1FAP ${info.project.name} ${Date.now()}` },
  });
  expect(created.status()).toBe(201);
  const project = await created.json() as Project;
  const projectPath = `/api/v1/projects/${project.id}`;
  const imported = await request.post(`${projectPath}/imports`, { multipart: {
    expected_revision: String(project.revision),
    files: { name: "1fap.cif", mimeType: "chemical/x-mmcif", buffer: original },
  } });
  expect(imported.status()).toBe(201);
  const loaded = (await imported.json() as ImportResult).project;
  const [entry] = loaded.entries;
  const entryPath = `${projectPath}/entries/${entry.id}`;
  const styled = await request.put(`${entryPath}/viewer-settings`, { data: {
    expected_revision: loaded.revision,
    settings: { ...entry.viewer_settings, representations: [
      { id: "ribbon", style: "cartoon", color_by: "chain", custom_color: "#3b82f6", opacity: 0.9 },
      { id: "sticks", style: "stick", color_by: "element", custom_color: "#3b82f6", opacity: 0.8 },
    ] },
  } });
  expect(styled.status()).toBe(200);
  let current = await styled.json() as Project;
  const inherited = current.entries[0].viewer_settings;
  const projectionReply = await request.get(`${entryPath}/structure`);
  expect(projectionReply.ok()).toBe(true);
  const projection = await projectionReply.json() as StructureProjection;
  const target = residueFixture(projection, "A", 11, "ASP");
  const control = residueFixture(projection, "B", 2023, "TRP");
  expect(target.residueId).not.toBe(control.residueId);
  const mobile = info.project.name === "mobile-chromium";

  await page.goto("/");
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("dialog", { name: "Projects", exact: true })
    .getByRole("button", { name: new RegExp(`^${project.name}`) }).click();
  const viewerStatus = page.locator(".viewer-status");
  await expect(viewerStatus).toContainText("1 visible / 1 loaded");
  const palette = page.getByRole("dialog", { name: "Style selection", exact: true });
  const button = (name: string) => palette.getByRole("button", { name, exact: true });
  const openPalette = () => page.getByRole("button", { name: "Style selection", exact: true }).click();
  const closePalette = () => button("Close dialog").click();
  const atomState = palette.getByLabel("Atom detail state", { exact: true });
  const polymerState = palette.getByLabel("Polymer state", { exact: true });
  const appearancePath = `${projectPath}/selection-channel-appearance`;
  const posted: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === appearancePath) posted.push(request.url());
  });

  async function readProject(): Promise<Project> {
    const reply = await request.get(projectPath);
    expect(reply.ok()).toBe(true);
    return reply.json() as Promise<Project>;
  }

  async function submit(trigger: Locator, path: string, payload?: { selection: Selection } & SelectionChannelAppearanceChange): Promise<Project> {
    const previous = current;
    const [reply] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === path),
      trigger.click(),
    ]);
    expect(reply.request().postDataJSON()).toEqual({ expected_revision: previous.revision, ...payload });
    expect(reply.ok()).toBe(true);
    current = await reply.json() as Project;
    expect(current.revision).toBe(previous.revision + 1);
    expect(current.entries[0].current_artifact_id).toBe(entry.current_artifact_id);
    return current;
  }

  async function apply(trigger: Locator, change: SelectionChannelAppearanceChange, atomIds: number[], expected: ViewerSettings) {
    const selection = await currentSelection(page);
    expect(selection.atoms).toEqual(atomIds.map(atom_id => ({ structure_id: entry.id, atom_id })));
    const retained = current.history.retained_commands;
    const count = posted.length;
    const next = await submit(trigger, appearancePath, { selection, ...change });
    expect(posted).toHaveLength(count + 1);
    expect(next.history.retained_commands).toBe(retained + 1);
    expect(next.entries[0].viewer_settings).toEqual(expected);
    await expect.poll(() => currentSelection(page)).toEqual(selection);
  }

  async function openAppearance(channel: "Atom detail" | "Polymer") {
    await button(`${channel} appearance`).click();
    return palette.getByRole("form", { name: `${channel} appearance settings`, exact: true });
  }

  async function stage(channel: "Atom detail" | "Polymer", theme: string, opacity: string) {
    const form = await openAppearance(channel);
    const apply = form.getByRole("button", { name: "Apply", exact: true });
    await expect(apply).toBeDisabled();
    const count = posted.length;
    await form.getByLabel("Color theme", { exact: true }).selectOption(theme);
    await form.getByLabel("Opacity", { exact: true }).selectOption("set");
    await form.getByLabel("Opacity (%)", { exact: true }).fill(opacity);
    await expect(apply).toBeEnabled();
    expect(posted).toHaveLength(count);
    expect((await readProject()).revision).toBe(current.revision);
    return apply;
  }

  await selectPair(page, entry.id, [target.traceId], mobile);
  await openPalette();
  await expect(button("Hide polymer")).toBeDisabled();
  await expect(button("Expand to complete residues")).toBeEnabled();
  if (!mobile) {
    const form = await openAppearance("Atom detail");
    await form.getByLabel("Opacity", { exact: true }).selectOption("set");
    await form.getByLabel("Opacity (%)", { exact: true }).fill("25");
    await expect(form.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
    await form.getByRole("button", { name: "Cancel", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(button("Atom detail appearance")).toBeFocused();
    await expect(form).toHaveCount(0);
    expect((await readProject()).revision).toBe(current.revision);
    expect(posted).toHaveLength(0);
  }
  const atomic: LocalViewerSettings = { ...inherited, schema_version: 3,
    selection_hidden_polymer_residues: [],
    selection_channel_colors: [{ channel: "atomic", target_ids: [target.traceId], color_by: "residue", custom_color: null }],
    selection_channel_opacities: [{ channel: "atomic", target_ids: [target.traceId], opacity: 0.65 }],
  };
  await apply(await stage("Atom detail", "residue", "65"),
    { channel: "atomic", appearance: { color: { color_by: "residue" }, opacity: 0.65 } }, [target.traceId], atomic);
  await button("Expand to complete residues").click();
  await expect(viewerStatus).toContainText(`/ ${target.atomIds.length} selected`);
  await expect(button("Hide polymer")).toBeEnabled();
  const hiddenDetail = { ...atomic, selection_hidden_atoms: target.atomIds };
  await apply(button("Hide atom detail"), { channel: "atomic", visibility: "hide" }, target.atomIds, hiddenDetail);
  await expect(atomState).toHaveText("Hidden · Entry default: Thin sticks");
  await expect(polymerState).toHaveText("Entry default: Cartoon");

  const hiddenDetailStyled: LocalViewerSettings = { ...hiddenDetail,
    selection_channel_colors: [...atomic.selection_channel_colors,
      { channel: "polymer", target_ids: [target.residueId], color_by: "secondary-structure", custom_color: null }],
    selection_channel_opacities: [...atomic.selection_channel_opacities,
      { channel: "polymer", target_ids: [target.residueId], opacity: 0.35 }],
  };
  await apply(await stage("Polymer", "secondary-structure", "35"),
    { channel: "polymer", appearance: { color: { color_by: "secondary-structure" }, opacity: 0.35 } }, target.atomIds, hiddenDetailStyled);
  await closePalette();
  const retained = current.history.retained_commands;
  const undone = await submit(page.getByRole("button", { name: "Undo: Apply local polymer appearance", exact: true }), `${projectPath}/history/undo`);
  expect(undone.entries[0].viewer_settings).toEqual(hiddenDetail);
  expect(undone.history.retained_commands).toBe(retained);
  const redone = await submit(page.getByRole("button", { name: "Redo: Apply local polymer appearance", exact: true }), `${projectPath}/history/redo`);
  expect(redone.entries[0].viewer_settings).toEqual(hiddenDetailStyled);
  expect(redone.history.retained_commands).toBe(retained);

  await openPalette();
  const bothHidden = { ...hiddenDetailStyled, selection_hidden_polymer_residues: [target.residueId] };
  await apply(button("Hide polymer"), { channel: "polymer", visibility: "hide" }, target.atomIds, bothHidden);
  await expect(polymerState).toHaveText("Hidden · Entry default: Cartoon");
  const hiddenPolymer = { ...bothHidden, selection_hidden_atoms: [] };
  await apply(button("Show atom detail"), { channel: "atomic", visibility: "show" }, target.atomIds, hiddenPolymer);
  await expect(atomState).toHaveText("Entry default: Thin sticks");
  await expect(polymerState).toHaveText("Hidden · Entry default: Cartoon");
  const styledChannels = { ...hiddenPolymer, selection_hidden_polymer_residues: [] };
  await apply(button("Show polymer"), { channel: "polymer", visibility: "show" }, target.atomIds, styledChannels);
  await closePalette();

  await page.reload();
  await expect(viewerStatus).toContainText("1 visible / 1 loaded");
  expect((await readProject()).entries[0].viewer_settings).toEqual(styledChannels);
  await selectPair(page, entry.id, [control.traceId], mobile);
  await openPalette();
  await button("Expand to complete residues").click();
  await expect(viewerStatus).toContainText(`/ ${control.atomIds.length} selected`);
  const controlPolymer = await openAppearance("Polymer");
  await expect(controlPolymer.getByText("90% · Inherited", { exact: true })).toBeVisible();
  await expect(controlPolymer.getByText("Chain · Inherited", { exact: true })).toBeVisible();
  const controlDetail = await openAppearance("Atom detail");
  await expect(controlDetail.getByText("80% · Inherited", { exact: true })).toBeVisible();
  await expect(controlDetail.getByText("Element · Inherited", { exact: true })).toBeVisible();
  await closePalette();

  await selectPair(page, entry.id, [target.traceId], mobile);
  await openPalette();
  await button("Expand to complete residues").click();
  const savedAppearance = await openAppearance("Polymer");
  await expect(savedAppearance.getByText("35% · Local", { exact: true })).toBeVisible();
  await expect(savedAppearance.getByText("Secondary structure · Local", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("local-channel-appearance.png") });
  await apply(button("Reset polymer representation"), { channel: "polymer", reset: true }, target.atomIds, atomic);
  const restored = await openAppearance("Polymer");
  await expect(restored.getByText("90% · Inherited", { exact: true })).toBeVisible();
  await apply(button("Reset atom detail"), { channel: "atomic", reset: true }, target.atomIds, inherited);
  await expect(atomState).toHaveText("Entry default: Thin sticks");
  const final = await readProject();
  expect(final.revision).toBe(current.revision);
  expect(final.entries[0].viewer_settings).toEqual(inherited);
  expect(posted).toHaveLength(8);
  expect(await (await request.get(`${entryPath}/original`)).body()).toEqual(original);

  if (mobile) {
    await expect(button("Polymer appearance")).toHaveAttribute("aria-expanded", "false");
    const applyStale = await stage("Polymer", "chain", "55");
    await page.route(`**${appearancePath}`, async route => {
      const advance = await request.patch(projectPath, { data: {
        expected_revision: final.revision, name: final.name, description: "Updated by another client",
      } });
      expect(advance.ok()).toBe(true);
      expect((await advance.json() as Project).revision).toBe(final.revision + 1);
      await route.continue();
    }, { times: 1 });
    const [conflict] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "POST"
        && new URL(response.url()).pathname === appearancePath),
      applyStale.click(),
    ]);
    expect(conflict.status()).toBe(409);
    const alert = palette.getByRole("group", { name: "Polymer", exact: true }).getByRole("alert");
    await expect(alert).toContainText(`Project changed; current revision is ${final.revision + 1}`);
    await expect(alert).toBeInViewport({ ratio: 1 });
    const feedbackBounds = await alert.boundingBox();
    const headingBounds = await palette.locator(".dialog-heading").boundingBox();
    expect(feedbackBounds).not.toBeNull();
    expect(headingBounds).not.toBeNull();
    expect(feedbackBounds!.y).toBeGreaterThanOrEqual(headingBounds!.y + headingBounds!.height - 1);
    const after = await readProject();
    expect(after.revision).toBe(final.revision + 1);
    expect(after.history.retained_commands).toBe(final.history.retained_commands + 1);
    expect(after.entries[0].viewer_settings).toEqual(inherited);
    expect(posted).toHaveLength(9);
    await page.screenshot({ path: info.outputPath("local-channel-conflict.png") });
  }
});
