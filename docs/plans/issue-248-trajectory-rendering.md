# Issue 248 — Render changing coordinates efficiently while retaining workspace identity

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #248](https://github.com/ManuelSe/Neistra/issues/248) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #244, #247.

## Essential acceptance

- Benchmark the existing viewer update path against targeted coordinate updates. Reuse geometry where valid and avoid full structure serialization per frame.
- Keep camera controls, picking, highlights and static references stable. Test selections against known atom IDs after seeks, remount and source switches.
- Bound queued rendering work. Update frame labels only for presented coordinates. Recover from interrupted updates without mixing entries or leaking resources. Compare results to the baseline.

## C5 — perf(viewer): present trajectory frames with stable identity

Use the same C1 workload and compare frame times, pixels, positions and selected IDs. Interrupt remounts and count live resources, history and saves. Document presentation acknowledgement and fallback.

Planned focused commands from the repository root

```bash
corepack pnpm exec playwright test -c tests/qualification/trajectory/playwright.config.ts --workers=1
corepack pnpm --dir apps/web exec vitest run trajectory
corepack pnpm exec playwright test tests/e2e/trajectory --workers=1
```

## Evidence

C5 follows 3d205d28. See D-305 and [timings](../PERFORMANCE.md#presentation-path-248).
Seven accelerated cases, ten unit tests, ESLint, web type checking and
desktop and mobile Chromium identity tests passed. The latter cover native
picking, static reference, selection, replacement, invalid frames, style
change, interruption, disposal and remount. No requested style is dropped.
Performance misses remain open for final qualification. The component
lifecycle probes run separately from user-facing import and playback.

C21 extends this choice per D-315. Full playback remains the default.
A session can temporarily replace active geometry with atom points.
See the [point comparison](../PERFORMANCE.md#optional-point-playback).

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #248 closeout](https://github.com/ManuelSe/Neistra/issues/248#issuecomment-8010803562) was verified.
