import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

function violations(file: string, source: string) {
  if (!/dialog|alertdialog|data-floating-panel|window-heading|panel-placement|PanelPlacement/i.test(source)) return [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const problems: string[] = [];
  const dialogTags = new Set(["dialog", "Dialog.Content"]);
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)
      || node.moduleSpecifier.text !== "@radix-ui/react-dialog") continue;
    const imports = node.importClause?.namedBindings;
    if (imports && ts.isNamespaceImport(imports)) dialogTags.add(imports.name.text + ".Content");
    if (imports && ts.isNamedImports(imports)) for (const item of imports.elements) {
      if ((item.propertyName ?? item.name).text === "Content") dialogTags.add(item.name.text);
    }
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      const attrs = new Map(node.attributes.properties.filter(ts.isJsxAttribute)
        .map(attr => [attr.name.getText(tree), attr.initializer?.getText(tree).replace(/["'{}]/g, "")]));
      const cls = attrs.get("className") ?? "";
      const host = dialogTags.has(tag) || ["dialog", "alertdialog"].includes(attrs.get("role") ?? "")
        || attrs.has("data-floating-panel") || /\bdialog-content\b/.test(cls);
      // The compact shell owns focus and delegates its only header to one of three dock components.
      const drawer = file === "App.tsx" && tag === "aside" && cls.includes("mobile-panel");
      const framed = ts.isJsxElement(node.parent) && node.parent.children.some(child =>
        ts.isJsxElement(child) && child.openingElement.tagName.getText(tree) === "WindowFrame");
      const independent = tag === "PanelPlacement" || /\b(?:dialog-heading|window-heading|panel-placement)\b/.test(cls);
      if ((host && !drawer && !framed) || (independent && file !== "components/WindowFrame.tsx"
        && file !== "components/PanelPlacement.tsx")) {
        problems.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${tag}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return problems;
}

it("rejects independent headers, custom dialogs and aliased dialog hosts", () => {
  const sample = `import { Content as Layer } from "@radix-ui/react-dialog";
    const example = <><dialog/><Layer/><section role="dialog"/><aside data-floating-panel/>
    <header className="dialog-heading"/><PanelPlacement/><div role="alertdialog"/></>;`;
  expect(violations("Example.tsx", sample)).toHaveLength(7);
  expect(violations("Example.tsx", `<><aside role="status"/><div role="menu"/>
    <Dialog.Content><WindowFrame>Body</WindowFrame></Dialog.Content></>`)).toEqual([]);
});

it("requires shared frames in application dialog hosts and shared headings in docks", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" })
    .map(file => file.replaceAll("\\", "/")).filter(file => /\.tsx$/.test(file) && !file.includes(".test.") && !file.startsWith("test/"));
  expect(files).toContain("components/Modal.tsx");
  const docks = new Set(["ProjectBrowser", "LowerPanel", "LigandInformationPanel", "SequenceViewer", "PlayerControls"]);
  expect(files.flatMap(file => {
    const source = readFileSync(join("src", file), "utf8");
    if (source.includes("<DockHeading")) docks.delete(file.split("/").at(-1)!.replace(".tsx", ""));
    return violations(file, source);
  })).toEqual([]);
  expect([...docks]).toEqual([]);
});
