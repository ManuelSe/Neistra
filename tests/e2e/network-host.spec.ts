import { expect, test } from '@playwright/test';
for (const protocol of ["SepTop", "Hybrid"])
    test(protocol, async ({ page, request }, info) => {
        const poses = process.env.NEISTRA_NETWORK_TEST_SDF;
        test.skip(!poses || info.project.name !== "chromium", "Requires installed network planners and two aligned ligands.");
        if (!poses)
            return;
        test.setTimeout(300000);
        page.setDefaultTimeout(45000);
        const name = protocol + Date.now();
        expect((await request.post('/api/v1/projects', { data: { name } })).ok()).toBeTruthy();
        await page.goto("/");
        await page.getByRole("button", { name: "Projects", exact: true }).click();
        await page.getByRole("dialog", { name: "Projects" }).getByRole("button", { name: new RegExp("^" + name) }).click();
        await page.getByRole("button", { name: "Jobs", exact: true }).click();
        const setup = page.getByRole("dialog", { name: "Run job" });
        const click = (name: string) => setup.getByRole("button", { name, exact: true }).click();
        await click("Tools");
        await setup.getByRole("searchbox", { name: "Search tools" }).fill(protocol);
        await click("OpenFE " + protocol + " RBFE");
        await setup.getByLabel("Operation Mode").selectOption({ label: 'plan' });
        for (const label of ["prepared receptor", "positioned ligands"]) {
            const source = setup.getByLabel(label + " source");
            if (await source.count())
                await source.selectOption('upload');
            await setup.getByLabel(label + " upload").setInputFiles(label.startsWith("prepared") ? { name: "input.pdb", mimeType: "chemical/x-pdb", buffer: Buffer.from("ATOM      1  CA  ALA A   1      17.000  17.000  17.000  1.00  0.00           C  \nEND\n") } : poses);
            await click("Assign (1)");
        }
        await click("Open editor");
        const frame = setup.frameLocator("iframe");
        const edge = frame.getByRole("checkbox");
        await expect(edge).toBeChecked({ timeout: 60000 });
        await expect(frame.locator("img")).toHaveCount(2);
        await expect.poll(() => frame.locator("img").evaluateAll(imgs => imgs.every(img => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
        await edge.uncheck();
        await click("Keep draft");
        await click("Resume editor");
        await expect(edge).not.toBeChecked({ timeout: 35000 });
        await edge.check();
        await click("Save for review");
        await expect(setup.getByText("Saved for review")).toBeVisible({ timeout: 45000 });
        const load = setup.getByRole("button", { name: "Load settings", exact: true });
        if (await load.count()) await load.click();
        await click("Review");
        await expect(setup.getByRole("button", { name: "Submit", exact: true })).toBeVisible({ timeout: 60000 });
        await click("Resume editor");
        await expect(edge).toBeChecked({ timeout: 45000 });
        await click("Discard draft…");
        await click("Discard draft");
        await expect(setup.getByRole("button", { name: "Open editor" })).toBeEnabled({ timeout: 35000 });
    });
