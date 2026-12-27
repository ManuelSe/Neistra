# Issue 285 — Select corresponding residues

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #285](https://github.com/ManuelSe/Neistra/issues/285) is required by the owner's
[full parent delivery](issue-270-sequence-viewer.md). Inherit its branch, base, release,
compatibility and verification contract. C3 follows C2.

Keep ordinary selection gestures and original anchors. Reveal a selected residue on demand. Add whole uniquely mapped counterparts from either direction in one central selection operation. Explain omissions. Skip gaps and ambiguous endpoints. Verify repeated numbering, insertion codes, pointer and keyboard, 3D feedback, mode changes, exclusion, edits, deletion, undo, redo, project reopen and absent evidence. Revalidate identity at use.

Run the shared checks including `corepack pnpm exec playwright test tests/e2e/selection-gestures.spec.ts --workers=1`.
Expected commit `feat(sequence): select corresponding residues`. Planned at C0.

C3 uses a single canonical add operation and explicit reveal. The 38
sequence, gesture and protein alignment browser cases passed on both
profiles. Three API tests passed including output deletion and undo.
Interim inspection found repeated projection work, hidden narrow statuses
and touch access to the key. Retain stable row references, index selected
targets, defer operand construction and expose the key by click or tap.
Web lint, types and 49 focused tests passed. Rerun affected native checks
before final qualification.

## Release verification

[Closed #285](https://github.com/ManuelSe/Neistra/issues/285#issuecomment-8110758259) in [v0.56.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.56.0) through [PR #350](https://github.com/ManuelSe/Neistra/pull/350).
Checkpoint `54eaf26a` and subsequent corrections passed the
[integrated checks](issue-270-sequence-viewer.md#release-verification).
Reveal, counterpart selection and stale-result protection passed. Reopen falls back to Sequence without verified local history.
