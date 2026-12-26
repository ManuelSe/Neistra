import { expect, it } from "vitest";
import { verifiedDocument } from "./editorFrame";

const editor = {id:"example", title:"Fixture", sandbox:"allow-scripts", fields:["value"], version:1, sha256:""};
const html = '<script type="module">export const a = 1;</script>';

it("rejects missing, changed and overprivileged documents", async () => {
  for (const spec of [editor, {...editor,version:2}, {...editor,sandbox:"allow-scripts allow-same-origin"}])
    await expect(verifiedDocument(spec, html)).rejects.toThrow();
  await expect(verifiedDocument(editor)).rejects.toThrow();
});
