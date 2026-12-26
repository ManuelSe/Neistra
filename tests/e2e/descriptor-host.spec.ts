import { expect, test } from "@playwright/test";

test("link cluster and variant rows across a rejected molecule and repeated labels", async ({request}, info) => {
  test.skip(!process.env.NEISTRA_DESCRIPTOR_TEST || info.project.name !== "chromium", "Requires installed descriptor tools.");
  test.setTimeout(240_000);
  async function create() {
    const response = await request.post("/api/v1/projects", {data:{name:"Cluster " + Date.now()}});
    const project = await response.json();
    return {url:"/api/v1/projects/" + project.id + "/host", revision:project.revision};
  }
  const project = await create();
  const { url } = project;
  const catalog = await (await request.get("/api/v1/host/tools")).json();
  const upload = await request.post(url + "/uploads?name=values.csv", {
    headers:{"content-type":"application/octet-stream"},
    data:Buffer.from("smiles,code\nCCO,001\nBAD,002\nCCN,001\n"),
  });
  expect(upload.ok()).toBeTruthy();
  const seeds = await upload.json();
  const review = (tool_id:string, inputs:object, settings:object, target = project) =>
    request.post(target.url + "/reviews", {data:{
      tool_id, expected_revision:target.revision, inputs, settings, catalog_digest:catalog.catalog_digest,
      descriptor_fingerprint:catalog.tools.find((t:{id:string}) => t.id === tool_id).descriptor_fingerprint,
    }});
  async function submit(response: Awaited<ReturnType<typeof review>>) {
    expect(response.status(), await response.text()).toBe(201);
    const {id, fingerprint} = await response.json();
    const admission = await request.post(url + "/reviews/" + id + "/submit", {data:{fingerprint}});
    expect(admission.status(), await admission.text()).toBe(202);
    const run = url + "/runs/" + id;
    await expect.poll(async () => {
      const status = await (await request.get(run)).json();
      return status.complete || status.error ? [status.status,status.error] : null;
    },{timeout:75_000, intervals:[2000]}).toEqual(["COMPLETED", null]);
    const detail = await (await request.get(run)).json();
    expect(JSON.stringify(detail)).not.toMatch(/"(handle|issuance)":/);
    return {run, detail};
  }
  const {run,detail} = await submit(await review("descriptors/cluster-molecules",
    {molecules:[seeds]}, {id_column:"code"}));
  const index = detail.rows.findIndex((row:{name:string}) => row.name === "assignments_csv");
  expect(index).toBeGreaterThanOrEqual(0);
  const table = await (await request.get(run + "/files/" + index + "/table")).json();
  expect(table).toMatchObject({total:2, warnings:[], rows:[
    {source:{id:"1"},joinable:false,warnings:[]},
    {source:{id:"3"},joinable:false,warnings:[]},
  ]});
  const states = await request.post(url + "/uploads?name=states.csv", {
    headers:{"content-type":"application/octet-stream"},
    data:Buffer.from("smiles,name\nNCCCN,same\nBAD,same\nCCO,same\n"),
  });
  expect(states.ok()).toBeTruthy();
  const products = await submit(await review("descriptors/dimorphite",
    {smiles_file:[await states.json()]}, {ignore_failed_inputs:true}));
  const csv = products.detail.rows.findIndex((row:{name:string}) => row.name === "protonation_csv");
  expect(csv).toBeGreaterThanOrEqual(0);
  const variants = await (await request.get(products.run + "/files/" + csv + "/table")).json();
  expect(variants.warnings).toEqual([]);
  const parents = [];
  for (const row of variants.rows) {
    expect(row.record).toBeNull();
    expect(row.joinable).toBe(false);
    expect(row.source?.id).toBe(row.values.input_id);
    parents.push(row.source.id);
    if (row.values.status === "failed") {
      expect(row.source.id).toBe("mol_2");
      expect(row.warnings).toContain("Row did not report success.");
    } else {
      expect(row.values.variant_id).toBeTruthy();
      expect(row.warnings).toEqual([]);
    }
  }
  expect(parents.sort()).toEqual(["mol_1","mol_1","mol_1","mol_2","mol_3"]);
});
