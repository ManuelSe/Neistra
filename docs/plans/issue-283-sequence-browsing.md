# Issue 283 — Browse displayed protein chains

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #283](https://github.com/ManuelSe/Neistra/issues/283) is required by the owner's
[full parent delivery](issue-270-sequence-viewer.md). Inherit its branch, base, release,
compatibility and verification contract. C1 follows C0.

Keep complete observed chains, surface and isolation semantics, fixed entry and chain context and nonwrapping source numbering. Synchronize horizontal positions including short rows, virtualize both axes and resize by pointer and keyboard within one third of the workspace. Retain independent collapse, hide, range and modifier gestures, partial selection and focus recovery. Check both themes, 320 CSS pixels, zoom, coarse input, 24 chains and 10,000 residues with existing overscan, focus allowance and zero redundant reads.

Run the shared checks including `corepack pnpm exec playwright test tests/e2e/sequence-viewer.spec.ts --workers=1`.
Expected commit `feat(sequence): browse displayed protein chains`. Planned at C0.

Shared viewport and sticky labels replace individual scrollers. Browser
diagnostics exposed transient width clamping during responsive remount.
Restore the saved offset separately from keyboard navigation. Both profiles
passed the affected case after correction. The other ten sequence cases
passed including resize, 10,000 residues, many chains and both themes.

## Release verification

[Closed #283](https://github.com/ManuelSe/Neistra/issues/283#issuecomment-8110755943) in [v0.56.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.56.0) through [PR #350](https://github.com/ManuelSe/Neistra/pull/350).
Checkpoint `d205cb7f` and subsequent corrections passed the
[integrated checks](issue-270-sequence-viewer.md#release-verification).
Shared browsing, dock resizing and responsive remount passed on desktop and mobile.
