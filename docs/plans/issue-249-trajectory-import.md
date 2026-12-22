# Issue 249 — Import and manage independent trajectories in the Project Browser

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #249](https://github.com/ManuelSe/Neistra/issues/249) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #246, #247, #248.

## Essential acceptance

- Allow correcting a pair before import. Show actionable errors, progress and cancellation without leaving partial entries.
- Create one distinguishable entry per trajectory. Switch between two independent trajectories alongside static structures without losing frame, range, styles, transforms or camera context on reopen.
- One active player suffices. Pause the previous entry when switching and keep its last stable view. Test removal, failed reopen and recovery.

## C6 — feat(browser): pair and manage trajectory entries

Test the shared two-entry scenario including a failed pairing, keyboard-only path, cancel during indexing and Locate file after restart. Document supported grants and missing-file behavior.

Planned focused commands from the repository root

```bash
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

Planned at abab4035. No implementation or qualification claimed.
