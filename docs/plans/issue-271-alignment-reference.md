# Issue 271 — Choose the workspace reference

Authorized within agreed scope; not individually reviewed.
[Required child](https://github.com/ManuelSe/Neistra/issues/271) of [#268](issue-268-protein-alignment.md).
The parent invocation, shared branch, compatibility, release and rollback
contract apply to this checkpoint at docs/plans/issue-271-alignment-reference.md.

## C4 — Essential outcome

Prerequisites — None.

Place a split action in the modeling toolbar. Both Quick Align paths require two included static protein-bearing entries. Show the disabled reason and keep the menu available with accessible method help. Resolve the first eligible entry in full sorted group order with ungrouped last. Show the current pin and reveal alternatives on hover, focus or via row actions. Announce automatic or pinned status, reference and mobile count. Preserve a visit-scoped pin across reorder.

## Acceptance and evidence

Exercise keyboard and pointer in both themes, narrow layouts, duplicate names, sorting, filtering, collapsed groups and selection independence. Exclusion, deletion or loss of eligibility must reveal the replacement before movement.

Run `corepack pnpm --dir apps/web exec vitest run alignment project-browser` in the isolated environment.
Record results here before `feat(web): choose the workspace reference`.
No separate release or migration planned. Revert dependent checkpoints together.

Reference and split controls passed 16 focused tests plus 121 related
application, toolbar and loading tests, including the 1,000-row regression.
Scoped lint and web typecheck passed. Browser appearance, both themes and
live workflow callbacks passed during integration.

## Delivery

Released in [v0.54.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.54.0) through [PR #346](https://github.com/ManuelSe/Neistra/pull/346).
See the [integrated evidence](issue-268-protein-alignment.md#release-verification)
and [issue closeout](https://github.com/ManuelSe/Neistra/issues/271#issuecomment-8075836316).
