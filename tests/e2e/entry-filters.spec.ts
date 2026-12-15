import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Request, type Response } from "@playwright/test";
import type { StructureProjection } from "../../apps/web/src/api/types";
import type { ProfileRegistry } from "../../apps/web/src/ligandProfiles/types";
import type { DescriptorReport, PropertyAggregate, PropertyDemand, PropertyRequest, PropertySource } from "../../apps/web/src/ligandProperties/types";
import { attach, browser, canonicalState, carbonRange, carbonValue, closeCompactPanel, counts, deferred,
  filters, fixture, inspect, openFilters, originalProof, project, qualifiedCarbon,
  range, reachable, selectAtom, settled, source, traffic, visibleIds } from "./support/entry-filters";

for (const theme of ["light", "dark"] as const) {
  test(`synchronizes names and exact ranges while retaining canonical targets (${theme})`, async ({ page, request }, info) => {
    test.setTimeout(150_000);
    const f = await fixture(page, request, theme, "Filter conjunction");
    const root = filters(page), observed = traffic(page);
    await browser(page).getByRole("button", { name: /^Filter fixtures: select atoms in 2 included entries/ }).click();
    await expect.poll(async () => [...new Set((await canonicalState(page)).selection.atoms.map(atom => atom.structure_id))].sort())
      .toEqual([f.ethanol.id, f.secondary.id].sort());
    await inspect(page, f.secondary.id); await expect(carbonValue(page)).toHaveText("3", { timeout: 30_000 });
    const canonical = await canonicalState(page), before = await project(request, f.project.id);
    await carbonRange(page, "2", "3"); await settled(page); await counts(page, [2, 0, 0, 0]);
    const proofs = [await qualifiedCarbon(request, before, f.ethanol), await qualifiedCarbon(request, before, f.secondary)];
    expect(proofs.map(row => row.expected)).toEqual([2, 3]);
    const trafficBeforePredicates = observed.length;
    const raw = `missing, ${f.ethanol.name}, ${f.secondary.name}`;
    const search = root.getByRole("searchbox", { name: "Search entry names", exact: true });
    await search.fill(raw); await expect(root.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(raw);
    await root.getByRole("textbox", { name: "Name", exact: true }).fill(`${f.ethanol.name}, ${f.secondary.name}`);
    await expect(search).toHaveValue(`${f.ethanol.name}, ${f.secondary.name}`);
    await counts(page, [2, 0, 0, 0]);
    await range(page).getByRole("combobox", { name: "Carbon atoms Min operator", exact: true }).selectOption("strict");
    await counts(page, [1, 1, 0, 0]); expect(await visibleIds(page)).toEqual([f.secondary.id]);
    await range(page).getByRole("combobox", { name: "Carbon atoms Min operator", exact: true }).selectOption("inclusive");
    await range(page).getByRole("combobox", { name: "Carbon atoms Max operator", exact: true }).selectOption("strict");
    await counts(page, [1, 1, 0, 0]); expect(await visibleIds(page)).toEqual([f.ethanol.id]);
    await range(page).getByRole("combobox", { name: "Carbon atoms Max operator", exact: true }).selectOption("inclusive");
    const maximum = range(page).getByRole("textbox", { name: "Carbon atoms Max", exact: true });
    await maximum.fill("2"); await counts(page, [1, 1, 0, 0]);
    await maximum.fill("2e"); await expect(maximum).toHaveAttribute("aria-invalid", "true");
    await expect(range(page)).toContainText("Last valid range remains applied");
    await counts(page, [1, 1, 0, 0]); expect(await visibleIds(page)).toEqual([f.ethanol.id]);
    await maximum.fill("2"); await expect(maximum).toHaveAttribute("aria-invalid", "false");
    await root.getByRole("combobox", { name: "Type", exact: true }).selectOption("protein"); await counts(page, [0, 2, 0, 0]);
    await root.getByRole("combobox", { name: "Type", exact: true }).selectOption("ligand"); await counts(page, [1, 1, 0, 0]);
    await browser(page).getByRole("button", { name: `Actions for ${f.ethanol.name}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "Add to new group", exact: true }).click();
    const grouping = page.getByRole("dialog", { name: "Create group", exact: true });
    await expect(grouping).toContainText("2 complete structures (1 hidden by the current filter)");
    await grouping.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await canonicalState(page)).toEqual(canonical);
    expect(await project(request, f.project.id)).toEqual(before);
    // Bounds, names and type changes must not create new chemistry/acquisition traffic.
    expect(observed.slice(trafficBeforePredicates).filter(row => row.method === "POST" || row.method === "PUT")).toEqual([]);
    await inspect(page, f.secondary.id);
    await expect(page.getByText("Outside current filters", { exact: true })).toBeVisible();
    const choices = page.getByRole("region", { name: "Ligand of interest", exact: true }).getByRole("combobox", { name: "Entry", exact: true });
    expect(await choices.locator("option").evaluateAll(nodes => nodes.map(node => (node as HTMLOptionElement).value)))
      .toEqual(["", ...before.entries.map(entry => entry.id)]);
    expect(await canonicalState(page)).toEqual(canonical);
    // Use the full backend number as a bound, rather than a rounded sidebar display string.
    const weightResponse = await request.post(`/api/v1/projects/${f.project.id}/ligand-properties/read`, {
      data: { entries: [source(f.secondary)], descriptor_ids: ["molecular_weight"] } });
    expect(weightResponse.ok()).toBe(true); const weightBody = await weightResponse.json() as PropertyAggregate;
    expect(weightBody.entries[0].source).toEqual(source(f.secondary)); expect(weightBody.entries[0].status).toBe("ready");
    const weightReport = weightBody.entries[0].report!; expect(weightReport.model_status).toBe("qualified");
    for (const key of ["implementation_version", "policy_version", "library_version"] as const) expect(weightReport[key]).toBe(proofs[1].report[key]);
    const weight = weightReport.values.find(value => value.descriptor_id === "molecular_weight")!;
    expect(weight.status).toBe("ready"); expect(typeof weight.value).toBe("number"); expect(Number.isFinite(weight.value)).toBe(true);
    expect(weight.value!).toBeCloseTo(44.097, 2);
    await openFilters(page); await maximum.fill("3");
    await root.getByRole("combobox", { name: "Add property", exact: true }).selectOption("molecular_weight");
    const weightRange = range(page, "molecular_weight");
    await weightRange.getByRole("textbox", { name: "Molecular weight Max (g/mol)", exact: true }).fill(String(weight.value));
    await weightRange.getByRole("checkbox", { name: "Enable Molecular weight", exact: true }).check();
    await settled(page); await counts(page, [1, 1, 0, 0]); expect(await visibleIds(page)).toEqual([f.secondary.id]);
    await weightRange.getByRole("combobox", { name: "Molecular weight Max operator", exact: true }).selectOption("strict");
    await counts(page, [0, 2, 0, 0]);
    await weightRange.getByRole("combobox", { name: "Molecular weight Max operator", exact: true }).selectOption("inclusive");
    await counts(page, [1, 1, 0, 0]);
    expect(await canonicalState(page)).toEqual(canonical); expect(await project(request, f.project.id)).toEqual(before);
    await originalProof(request, f.project.id, f.originals);
    await attach(info, "filter-range-current-source-proof", { before, proofs, weightBody, canonical, observed });
  });

  test(`keeps preset browsing, Apply, eligibility, custom ranges and clearing distinct (${theme})`, async ({ page, request }, info) => {
    test.setTimeout(150_000);
    const f = await fixture(page, request, theme, "Filter preset intent", true), before = await project(request, f.project.id);
    await openFilters(page); const root = filters(page), preset = root.getByRole("combobox", { name: "Preset", exact: true });
    const registryResponse = await request.get("/api/v1/ligand-profiles/registry"); expect(registryResponse.ok()).toBe(true);
    const registry = await registryResponse.json() as ProfileRegistry, teague = registry.profiles.find(row => row.id === "teague-lead-range")!;
    expect(teague.availability).toBe("available"); expect(teague.source_domain).toBe("no_formally_charged_atoms");
    await preset.selectOption("ro5"); await settled(page); await counts(page, [3, 0, 0, 0]);
    await expect(root.locator("[data-filter-property]")).toHaveCount(0); await expect(root.getByText(/^Applied:/)).toHaveCount(0);
    await preset.selectOption(teague.id); await root.getByRole("button", { name: "Apply preset", exact: true }).click();
    await expect(root.getByText(`Applied: ${teague.name}`, { exact: true })).toBeVisible();
    for (const bound of teague.default_filter_ranges) {
      const field = range(page, bound.descriptor_id), name = registry.descriptors.find(row => row.id === bound.descriptor_id)!.name;
      await expect(field.getByRole("checkbox", { name: `Enable ${name}`, exact: true })).toBeChecked();
      for (const side of ["minimum", "maximum"] as const) {
        const input = field.locator(`.entry-filter-bound:nth-child(${side === "minimum" ? 1 : 2}) input[type=text]`);
        await expect(input).toHaveValue(bound[side] === null ? "" : String(bound[side].value));
      }
    }
    await settled(page);
    const customMaximum = range(page, "molecular_weight").locator(".entry-filter-bound:nth-child(2) input[type=text]");
    await customMaximum.fill("349"); await expect(root.getByText("Custom ranges", { exact: true })).toBeVisible();
    await expect(root.locator(".entry-filters-domain strong")).toHaveText("Requires no formally charged atoms");
    // Disable only the numeric predicates: the retained charged-atom domain must still apply.
    for (const field of await root.locator("[data-filter-property]").all()) await field.getByRole("checkbox").uncheck();
    await expect(root.getByText("Custom ranges", { exact: true })).toBeVisible();
    await expect(root.locator(".entry-filters-domain strong")).toHaveText("Requires no formally charged atoms");
    await counts(page, [2, 0, 0, 1]);
    const sourceProof = await request.post(`/api/v1/projects/${f.project.id}/ligand-properties/read`, {
      data: { entries: [source(f.charged)], descriptor_ids: teague.required_descriptor_ids } });
    expect(sourceProof.ok()).toBe(true); const charged = await sourceProof.json() as PropertyAggregate;
    expect(charged.entries[0].source).toEqual(source(f.charged)); expect(charged.entries[0].report?.contains_formally_charged_atoms).toBe(true);
    await root.getByRole("button", { name: "Remove preset eligibility condition", exact: true }).click();
    await counts(page, [3, 0, 0, 0]); await expect(root.locator(".entry-filters-domain")).toHaveCount(0);
    await root.getByRole("button", { name: `Reset to ${teague.name}`, exact: true }).click();
    await expect(root.locator(".entry-filters-domain strong")).toHaveText("Requires no formally charged atoms");
    await expect(root.getByText(`Applied: ${teague.name}`, { exact: true })).toBeVisible();
    for (const field of await root.locator("[data-filter-property]").all()) await expect(field.getByRole("checkbox")).toBeChecked();
    await expect(customMaximum).toHaveValue("350");
    await root.getByRole("button", { name: "Clear property filters", exact: true }).click();
    await counts(page, [3, 0, 0, 0]); await expect(root.locator("[data-filter-property]")).toHaveCount(0);
    await root.getByRole("combobox", { name: "Type", exact: true }).selectOption("protein");
    await root.getByRole("combobox", { name: "Sort", exact: true }).selectOption("atoms");
    await root.getByRole("textbox", { name: "Name", exact: true }).fill("Unmatched name");
    await root.getByRole("button", { name: "Clear search and property filters", exact: true }).click();
    await expect(root.getByRole("searchbox", { name: "Search entry names", exact: true })).toHaveValue("");
    await expect(root.getByRole("combobox", { name: "Type", exact: true })).toHaveValue("protein");
    await expect(root.getByRole("combobox", { name: "Sort", exact: true })).toHaveValue("atoms"); await counts(page, [0, 3, 0, 0]);
    expect(await project(request, f.project.id)).toEqual(before); await originalProof(request, f.project.id, f.originals);
    await attach(info, "filter-preset-domain-proof", { before, teague, charged });
  });

  test(`stops only filter work, preserves current values and retries once after exact old-owner retirement (${theme})`, async ({ page, request }, info) => {
    test.setTimeout(180_000);
    // New project/entry bindings are required; shared semantic content may already be warm.
    // The fixed four target graphs distinguish subjects, without claiming new chemistry executions.
    const targetCarbon = 9 + Number(theme === "dark") + 2 * Number(info.project.name === "mobile-chromium");
    const f = await fixture(page, request, theme, "Filter Stop independence", false, `${"C".repeat(targetCarbon)} bulk-target\n`);
    await inspect(page, f.ethanol.id); await expect(carbonValue(page)).toHaveText("2", { timeout: 30_000 });
    const before = await project(request, f.project.id), canonical = await canonicalState(page), observed = traffic(page);
    const beforeDemand = await request.post(`/api/v1/projects/${f.project.id}/ligand-properties/read`, {
      data: { entries: [source(f.secondary)], descriptor_ids: ["carbon_count"] } });
    expect(beforeDemand.ok()).toBe(true); const beforeDemandBody = await beforeDemand.json() as PropertyAggregate;
    expect(beforeDemandBody.entries[0].source).toEqual(source(f.secondary));
    expect(beforeDemandBody.entries[0].report).toBeNull();
    const gate = deferred<void>(), captured = deferred<void>(), finished = deferred<void>();
    const bulk: { current: { path: string; body: PropertyDemand } | null } = { current: null };
    await page.route(url => url.pathname.startsWith(`/api/v1/projects/${f.project.id}/ligand-properties/consumers/`), async route => {
      if (route.request().method() !== "PUT") { await route.continue(); return; }
      const body = route.request().postDataJSON() as PropertyDemand;
      if (bulk.current || body.active_entry_id !== null || !body.entries.some(row => row.entry_id === f.secondary.id)) { await route.continue(); return; }
      bulk.current = { path: new URL(route.request().url()).pathname, body }; captured.resolve();
      try { await gate.promise; await route.continue(); } finally { finished.resolve(); }
    });
    try {
      await carbonRange(page); await captured.promise; await counts(page, [1, 0, 1, 0]);
      const issued = bulk.current!; expect(issued.body.active_entry_id).toBeNull();
      await filters(page).getByRole("button", { name: "Stop updates", exact: true }).click();
      await counts(page, [1, 0, 0, 1]); await expect(filters(page).locator(".entry-filters-update > span")).toHaveText("Update stopped");
      await inspect(page, f.ethanol.id); await expect(carbonValue(page)).toHaveText("2");
      await inspect(page, f.secondary.id); await expect(carbonValue(page)).toHaveText(String(targetCarbon), { timeout: 30_000 });
      const primary = await qualifiedCarbon(request, before, f.secondary); expect(primary.expected).toBe(targetCarbon);
      expect(observed.some(row => row.method === "PUT" && row.body && "active_entry_id" in row.body && row.body.active_entry_id === f.secondary.id)).toBe(true);
      await openFilters(page); await counts(page, [1, 0, 0, 1]);
      const mutationsBeforeRetry = observed.filter(row => row.method === "POST" && row.path.endsWith("/consumers")).length;
      const retired = page.waitForResponse(response => response.request().method() === "DELETE" && new URL(response.url()).pathname === issued.path);
      await filters(page).getByRole("button", { name: "Retry updates", exact: true }).click();
      expect(observed.filter(row => row.method === "POST" && row.path.endsWith("/consumers"))).toHaveLength(mutationsBeforeRetry);
      gate.resolve(); await finished.promise;
      const ack = await retired; expect(ack.ok()).toBe(true);
      const acknowledgement = await ack.json() as { consumer_id: string; sequence: number; released: boolean };
      expect(acknowledgement.released).toBe(true); expect(acknowledgement.consumer_id).toBe(issued.path.split("/").at(-1));
      expect(acknowledgement.sequence).toBeGreaterThan(issued.body.sequence);
      await counts(page, [1, 1, 0, 0]); await settled(page);
      expect((await canonicalState(page)).selection).toEqual(canonical.selection);
      expect((await canonicalState(page)).inspectedEntryId).toBe(f.secondary.id);
      expect(await project(request, f.project.id)).toEqual(before); await originalProof(request, f.project.id, f.originals);
      await attach(info, "filter-single-retry-primary-independence", { before, beforeDemandBody, issued, acknowledgement, primary, observed });
    } finally { gate.resolve(); }
  });

  test(`retires a held former-source READY response through a real edit and exact Undo/Redo (${theme})`, async ({ page, request }, info) => {
    test.setTimeout(180_000);
    const f = await fixture(page, request, theme, "Filter edit source epoch"), originalSource = source(f.ethanol), secondarySource = source(f.secondary);
    // Qualify both ordinary source bindings before filter dependencies exist.
    // Otherwise a forwarded partial reply can legitimately publish B before this hold.
    await inspect(page, f.ethanol.id); await expect(carbonValue(page)).toHaveText("2", { timeout: 30_000 });
    const originalCarbonProof = await qualifiedCarbon(request, f.project, f.ethanol); expect(originalCarbonProof.expected).toBe(2);
    await inspect(page, f.secondary.id); await expect(carbonValue(page)).toHaveText("3", { timeout: 30_000 });
    const secondaryProof = await qualifiedCarbon(request, f.project, f.secondary); expect(secondaryProof.expected).toBe(3);
    await inspect(page, f.ethanol.id); await expect(carbonValue(page)).toHaveText("2", { timeout: 30_000 });
    const oldGate = deferred<void>(), oldCaptured = deferred<void>(), oldFinished = deferred<void>();
    const freshGate = deferred<void>(), freshRequested = deferred<void>(), freshCaptured = deferred<void>(), freshFinished = deferred<void>();
    const delivery: {
      oldRequest: PropertyRequest | null; oldBody: PropertyAggregate | null; oldNetworkRequest: Request | null;
      oldNativeResponse: Response | null; oldDelivered: boolean;
      freshAuthority: PropertySource | null; freshInputHash: string | null; freshMethod: DescriptorReport | null;
      freshRequest: PropertyRequest | null; freshBody: PropertyAggregate | null; freshNetworkRequest: Request | null;
      freshNativeResponse: Response | null; freshDelivered: boolean;
    } = { oldRequest: null, oldBody: null, oldNetworkRequest: null, oldNativeResponse: null, oldDelivered: false,
      freshAuthority: null, freshInputHash: null, freshMethod: null, freshRequest: null, freshBody: null,
      freshNetworkRequest: null, freshNativeResponse: null, freshDelivered: false };
    const observeResponse = (response: Response) => {
      if (response.request() === delivery.oldNetworkRequest) delivery.oldNativeResponse = response;
      if (response.request() === delivery.freshNetworkRequest) delivery.freshNativeResponse = response;
    };
    page.on("response", observeResponse);
    await page.route(url => url.pathname === `/api/v1/projects/${f.project.id}/ligand-properties/read`, async route => {
      const outgoing = route.request(), body = outgoing.postDataJSON() as PropertyRequest;
      if (outgoing.method() !== "POST" || body.descriptor_ids.length !== 1 || body.descriptor_ids[0] !== "carbon_count") {
        await route.continue(); return;
      }
      if (!delivery.oldBody && body.entries.some(row => row.entry_id === f.ethanol.id && row.source_artifact_id === originalSource.source_artifact_id)) {
        const response = await route.fetch(), current = response.ok() ? await response.json() as PropertyAggregate : null;
        const oldA = current?.entries.find(row => row.source.entry_id === f.ethanol.id);
        const oldB = current?.entries.find(row => row.source.entry_id === f.secondary.id);
        if (!current || oldA?.status !== "ready" || !oldA.report || oldB?.status !== "ready" || !oldB.report) {
          await route.fulfill({ response }); return;
        }
        expect(body.entries).toHaveLength(2); expect(body.entries).toEqual(expect.arrayContaining([originalSource, secondarySource]));
        expect(current.project_id).toBe(f.project.id); expect(current.entries).toHaveLength(2);
        expect(oldA.source).toEqual(originalSource); expect(oldB.source).toEqual(secondarySource);
        expect(oldA.report.model_status).toBe("qualified"); expect(oldB.report.model_status).toBe("qualified");
        expect(oldA.report.values.find(value => value.descriptor_id === "carbon_count")).toMatchObject({ status: "ready", value: 2, reason: null });
        expect(oldB.report.values.find(value => value.descriptor_id === "carbon_count")).toMatchObject({ status: "ready", value: 3, reason: null });
        delivery.oldRequest = body; delivery.oldBody = current; delivery.oldNetworkRequest = outgoing; oldCaptured.resolve();
        try {
          await oldGate.promise;
          // Independently current B keeps this mixed READ alive; actual delivery is required.
          await route.fulfill({ response }); delivery.oldDelivered = true;
        } finally { oldFinished.resolve(); }
        return;
      }
      const fresh = delivery.freshAuthority;
      if (fresh && !delivery.freshBody && body.entries.some(row => row.entry_id === fresh.entry_id && row.source_artifact_id === fresh.source_artifact_id)) {
        expect(body.entries).toEqual([fresh]);
        delivery.freshRequest = body; delivery.freshNetworkRequest = outgoing; freshRequested.resolve();
        const response = await route.fetch(); expect(response.ok()).toBe(true);
        const current = await response.json() as PropertyAggregate;
        expect(current.project_id).toBe(f.project.id); expect(current.entries).toHaveLength(1);
        const row = current.entries[0]; expect(row.source).toEqual(fresh); expect(row.status).toBe("ready"); expect(row.report).not.toBeNull();
        const report = row.report!; expect(report.model_status).toBe("qualified"); expect(report.model_reason).toBeNull();
        expect(report.input_hash).toBe(delivery.freshInputHash); expect(report.coverage).toContain("carbon_count");
        for (const key of ["implementation_version", "policy_version", "library_version"] as const) expect(report[key]).toBe(delivery.freshMethod![key]);
        expect(report.values.find(value => value.descriptor_id === "carbon_count")).toMatchObject({ status: "ready", value: 1, reason: null });
        delivery.freshBody = current; freshCaptured.resolve();
        try { await freshGate.promise; await route.fulfill({ response }); delivery.freshDelivered = true; }
        finally { freshFinished.resolve(); }
        return;
      }
      await route.continue();
    });
    try {
      await carbonRange(page); await oldCaptured.promise;
      const retained = delivery.oldBody!;
      for (const proof of [originalCarbonProof, secondaryProof]) {
        const old = retained.entries.find(row => row.source.entry_id === proof.source.entry_id)!;
        expect(old.source).toEqual(proof.source); expect(old.report!.input_hash).toBe(proof.report.input_hash);
        for (const key of ["implementation_version", "policy_version", "library_version"] as const) expect(old.report![key]).toBe(proof.report[key]);
      }
      await inspect(page, f.ethanol.id); await expect(carbonValue(page)).toHaveText("2", { timeout: 30_000 });
      await selectAtom(page, f.ethanol);
      const selection = (await canonicalState(page)).selection;
      await page.getByRole("button", { name: "Edit molecule", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "Edit molecule", exact: true });
      await editor.getByRole("button", { name: "Replace selected atom with N", exact: true }).click();
      await expect.poll(async () => (await project(request, f.project.id)).entries.find(row => row.id === f.ethanol.id)!.current_artifact_id)
        .not.toBe(originalSource.source_artifact_id);
      await expect.poll(async () => (await (await request.get(`/api/v1/projects/${f.project.id}/entries/${f.ethanol.id}/structure`)).json() as StructureProjection)
        .structure.atoms.find(atom => atom.id === 1)!.element).toBe("N");
      await page.getByRole("button", { name: "Close molecular editor", exact: true }).click();
      const changed = await project(request, f.project.id), changedEntry = changed.entries.find(row => row.id === f.ethanol.id)!;
      await inspect(page, f.ethanol.id); await expect(carbonValue(page)).toHaveText("1", { timeout: 30_000 });
      const changedProof = await qualifiedCarbon(request, changed, changedEntry); expect(changedProof.expected).toBe(1);
      expect(changedProof.source).not.toEqual(originalSource); expect(changedProof.report.input_hash).not.toBe(originalCarbonProof.report.input_hash);
      delivery.freshAuthority = source(changedEntry); delivery.freshInputHash = changedProof.report.input_hash; delivery.freshMethod = changedProof.report;
      await openFilters(page);
      // A's former cells are retired; B is still awaiting its independently valid mixed response.
      await counts(page, [0, 0, 2, 0]); expect(await visibleIds(page)).toEqual([]);
      expect(delivery.oldDelivered).toBe(false); expect(delivery.freshRequest).toBeNull();
      expect((await canonicalState(page)).selection).toEqual(selection);
      expect((await canonicalState(page)).inspectedEntryId).toBe(f.ethanol.id);
      oldGate.resolve(); await oldFinished.promise;
      expect(delivery.oldDelivered).toBe(true);
      await expect.poll(() => delivery.oldNativeResponse !== null).toBe(true);
      const oldHTTP = delivery.oldNativeResponse!; expect(oldHTTP.ok()).toBe(true); expect(await oldHTTP.finished()).toBeNull();
      expect(await oldHTTP.json()).toEqual(retained);
      await freshRequested.promise; await freshCaptured.promise;
      // Old B3 is accepted. A must remain pending until its separately qualified new-source READ is delivered.
      await counts(page, [0, 1, 1, 0]); expect(await visibleIds(page)).toEqual([]);
      expect(delivery.freshDelivered).toBe(false);
      expect((await canonicalState(page)).selection).toEqual(selection);
      expect((await canonicalState(page)).inspectedEntryId).toBe(f.ethanol.id);
      freshGate.resolve(); await freshFinished.promise;
      expect(delivery.freshDelivered).toBe(true);
      await expect.poll(() => delivery.freshNativeResponse !== null).toBe(true);
      const freshHTTP = delivery.freshNativeResponse!; expect(freshHTTP.ok()).toBe(true); expect(await freshHTTP.finished()).toBeNull();
      expect(await freshHTTP.json()).toEqual(delivery.freshBody);
      await settled(page); await counts(page, [0, 2, 0, 0]); expect(await visibleIds(page)).toEqual([]);
      const currentProof = await qualifiedCarbon(request, changed, changedEntry); expect(currentProof.expected).toBe(1);
      expect(currentProof.source).toEqual(changedProof.source); expect(currentProof.report.input_hash).toBe(changedProof.report.input_hash);
      expect((await canonicalState(page)).selection).toEqual(selection);
      expect((await canonicalState(page)).inspectedEntryId).toBe(f.ethanol.id);
      await closeCompactPanel(page); await page.getByRole("button", { name: /^Undo:/ }).click();
      await openFilters(page); await counts(page, [1, 1, 0, 0]);
      const undone = await project(request, f.project.id), undoEntry = undone.entries.find(row => row.id === f.ethanol.id)!;
      expect(undoEntry.current_artifact_id).toBe(originalSource.source_artifact_id);
      expect((await qualifiedCarbon(request, undone, undoEntry)).expected).toBe(2);
      await closeCompactPanel(page); await page.getByRole("button", { name: /^Redo:/ }).click();
      await openFilters(page); await counts(page, [0, 2, 0, 0]);
      const redone = await project(request, f.project.id), redoEntry = redone.entries.find(row => row.id === f.ethanol.id)!;
      expect(redoEntry.current_artifact_id).toBe(changedEntry.current_artifact_id);
      expect((await qualifiedCarbon(request, redone, redoEntry)).expected).toBe(1);
      expect((await canonicalState(page)).selection).toEqual(selection); await originalProof(request, f.project.id, f.originals);
      await attach(info, "filter-edit-stale-READY-originals", { originalSource, originalCarbonProof, secondaryProof,
        predecessor: { request: delivery.oldRequest, body: retained, delivered: delivery.oldDelivered, status: oldHTTP.status() },
        current: { authority: delivery.freshAuthority, request: delivery.freshRequest, body: delivery.freshBody, delivered: delivery.freshDelivered, status: freshHTTP.status() },
        changed, changedProof, currentProof, undone, redone });
    } finally { oldGate.resolve(); freshGate.resolve(); page.off("response", observeResponse); }
  });

  test(`keeps range controls reachable with keyboard, coarse touch and a short320CSS pane (${theme})`, async ({ page, request }, info) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 320, height: 480 });
    const f = await fixture(page, request, theme, "Filter narrow controls"), before = await project(request, f.project.id);
    await openFilters(page); const root = filters(page);
    const environment = await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
      touch: navigator.maxTouchPoints, coarse: matchMedia("(any-pointer: coarse)").matches, dpr: devicePixelRatio }));
    expect(environment.width).toBe(320); expect(environment.coarse).toBe(info.project.name === "mobile-chromium");
    expect(environment.touch > 0).toBe(info.project.name === "mobile-chromium");
    await root.getByRole("combobox", { name: "Add property", exact: true }).focus();
    await root.getByRole("combobox", { name: "Add property", exact: true }).selectOption("carbon_count");
    const minimum = range(page).getByRole("textbox", { name: "Carbon atoms Min", exact: true });
    await minimum.focus(); await minimum.pressSequentially("2"); await expect(minimum).toHaveValue("2");
    await minimum.press("Tab"); const slider = range(page).getByRole("slider", { name: "Carbon atoms Min slider", exact: true });
    await expect(slider).toBeFocused(); await expect(slider).toHaveValue("2");
    await slider.press("Tab"); await expect(range(page).getByRole("combobox", { name: "Carbon atoms Max operator", exact: true })).toBeFocused();
    const enable = range(page).getByRole("checkbox", { name: "Enable Carbon atoms", exact: true });
    await enable.focus(); await page.keyboard.press("Space"); await expect(enable).toBeChecked(); await settled(page);
    const geometry = [];
    for (const control of [minimum, range(page).getByRole("textbox", { name: "Carbon atoms Max", exact: true }),
      root.getByRole("combobox", { name: "Preset", exact: true }), root.getByRole("button", { name: "Clear property filters", exact: true })]) {
      await control.focus(); geometry.push(await reachable(control)); await expect(control).toBeFocused();
    }
    if (environment.coarse) {
      const button = root.getByRole("button", { name: "Clear property filters", exact: true });
      const pointers = await button.evaluateHandle(node => {
        const events: { trusted: boolean; pointerType: string }[] = [];
        node.addEventListener("pointerdown", event => events.push({ trusted: event.isTrusted, pointerType: (event as PointerEvent).pointerType }), { once: true });
        return events;
      });
      await button.tap(); expect(await pointers.jsonValue()).toEqual([{ trusted: true, pointerType: "touch" }]); await pointers.dispose();
    } else {
      await root.getByRole("button", { name: "Clear property filters", exact: true }).press("Enter");
    }
    await counts(page, [2, 0, 0, 0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const axe = await new AxeBuilder({ page }).include(".project-browser").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(axe.violations).toEqual([]); expect(await project(request, f.project.id)).toEqual(before);
    await originalProof(request, f.project.id, f.originals); await attach(info, "filter-short-pane-controls", { environment, geometry, axe });
    await page.screenshot({ path: info.outputPath(`entry-filters-short-${theme}.png`) });
  });
}
