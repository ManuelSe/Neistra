export const foldPrefix = "neistra.panel.folded.v1.";
export function readFold(name: string) {
  try { return localStorage.getItem(foldPrefix + name) === "true"; }
  catch { return false; }
}
export function saveFold(name: string, folded: boolean) {
  try {
    if (folded) localStorage.setItem(foldPrefix + name, "true");
    else localStorage.removeItem(foldPrefix + name);
  } catch { /* Storage is optional. */ }
}
