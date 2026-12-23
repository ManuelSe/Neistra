# Issue 250 — Build the compact trajectory player and responsive timeline

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #250](https://github.com/ManuelSe/Neistra/issues/250) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #249.

## Essential acceptance

- Support play/pause, previous/next step, first/last, exact frame entry, timeline scrubbing, reliable simulation time navigation, speed/FPS, forward/reverse, loop and ping-pong. Keep playback rate independent of physical time.
- Validate inclusive start/end and positive integer step. For one-based frames 3–10 at step 3, play 3, 6, 9 and loop to 3. Test reverse, single-frame ranges, invalid inputs and ping-pong endpoints.
- Real-time mode may skip samples to maintain speed. Every-frame mode shows each requested sample even if playback slows. Never skip explicit manual targets. Show buffering and optional delivered FPS, atom count and buffered duration.
- Test keyboard focus, narrow layouts, both themes, rapid scrubbing and responsive pause while rotating. Persist settings without auto-starting on reopen.

## C7 — feat(viewer): navigate trajectory samples

Use a deterministic clock with delayed out-of-order responses and native browser camera gestures. Check no duplicate ping-pong endpoints, no skipped manual targets or automatic resume. Document shortcuts and rate versus simulation time.

Planned focused commands from the repository root

```bash
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

C7 follows c7c202a2. See D-307 and [player help](../FORMAT_MATRIX.md#playing-a-trajectory).
All 53 backend and namespace tests and 43 web tests passed. The 13
playback clock cases cover delayed presentation, real-time skipping,
reverse, ping-pong and exact steps. Four lifecycle cases exercise failed
writes after retirement, queued draws, save coalescing and paused restore.
Four desktop and mobile Chromium journeys passed, including settings,
time jump, keyboard step and reload with an inactive entry requesting its
saved frame. Inspected narrow dark and wide light controls. Ruff, mypy,
focused ESLint and web type checks passed. Integrated camera load,
200% zoom and long-run qualification remain pending.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #250 closeout](https://github.com/ManuelSe/Neistra/issues/250#issuecomment-8010807710) was verified.
