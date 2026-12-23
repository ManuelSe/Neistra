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

C6 follows 73c83118. See D-306 and [pairing](../FORMAT_MATRIX.md#pairing-and-locating-recordings).
Twenty backend and 23 web tests passed, including draft cancellation,
duplicate inputs and excluded rows. Type checking and focused lint passed.
Desktop and mobile Chromium covered an ordinary entry, dropped mismatch,
correction, keyboard import, frame stepping, independent targets and
cancellation of an incompatible replacement. The correction test explicitly
selects Copy after staging. Reopen with durable resume, time controls,
transforms and long-run testing follow in C7–C12.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #249 closeout](https://github.com/ManuelSe/Neistra/issues/249#issuecomment-8010805660) was verified.
