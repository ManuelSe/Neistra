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

Planned at abab4035. No implementation or qualification claimed.
