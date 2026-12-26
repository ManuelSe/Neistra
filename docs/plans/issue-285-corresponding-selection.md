# Issue 285 — Select corresponding residues

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #285](https://github.com/ManuelSe/Neistra/issues/285) is required by the owner's
[full parent delivery](issue-270-sequence-viewer.md). Inherit its branch, base, release,
compatibility and verification contract. C3 follows C2.

Keep ordinary selection gestures and original anchors. Reveal a selected residue on demand. Add whole uniquely mapped counterparts from either direction in one central selection operation. Explain omissions. Skip gaps and ambiguous endpoints. Verify repeated numbering, insertion codes, pointer and keyboard, 3D feedback, mode changes, exclusion, edits, deletion, undo, redo, project reopen and absent evidence. Revalidate identity at use.

Run the shared checks including `corepack pnpm exec playwright test tests/e2e/selection-gestures.spec.ts --workers=1`.
Expected commit `feat(sequence): select corresponding residues`. Planned at C0.
