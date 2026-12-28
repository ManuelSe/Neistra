import { expect, test } from "@playwright/test";

test("train a classifier and issue a threshold derivative from the retained job", async ({request}, info) => {
  test.skip(!process.env.NEISTRA_RETAINED_TEST || info.project.name !== "chromium", "Requires installed classifier tools.");
  test.setTimeout(240_000);
  async function create() {
    const response = await request.post("/api/v1/projects", {data:{name:"Classifier " + Date.now()}});
    const project = await response.json();
    return {url:"/api/v1/projects/" + project.id + "/host", revision:project.revision};
  }
  const project = await create();
  const { url } = project;
  const catalog = await (await request.get("/api/v1/host/tools")).json();
  const upload = await request.post(url + "/uploads?name=values.csv", {
    headers:{"content-type":"application/octet-stream"},
    data:Buffer.from("id,x,label\n" + Array.from({length:40}, (_, i) => `r${i},${i},${i < 20 ? 0 : 2}\n`).join("")),
  });
  expect(upload.ok()).toBeTruthy();
  const training = await upload.json();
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
  await submit(await review("ml/model-zoo",{train:[training]},{
    task:"classification", model_name:"logistic_regression", target_column:"label", id_column:"id", feature_columns:["x"],
  }));
  const choices = await (await request.get(url + "/reusable")).json();
  const source = choices.find((f:{name:string}) => f.name === "model_artifact");
  expect(source?.retained_only).toBe(true);
  const {run_id,index,name,sha256,format} = source;
  const input = {model:[{run_id,index,name,sha256,format}]};
  const tool = "ml/classifier-threshold", settings = {threshold:0.7,positive_class:0};
  expect((await review(tool,{model:[training]},settings)).status()).toBe(409);
  expect((await review(tool,input,settings,await create())).status()).not.toBe(201);
  const {run,detail} = await submit(await review(tool,input,settings));
  const provenance = detail.rows.findIndex((row:{name:string}) => row.name === "provenance");
  expect(provenance).toBeGreaterThanOrEqual(0);
  const result = await (await request.get(run + "/files/" + provenance)).json();
  expect(result.source_sha256).toBe(sha256);
  expect(result.sha256).not.toBe(sha256);
  expect(result.threshold).toBe(0.7);
});
