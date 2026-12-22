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

Planned at abab4035. No implementation or qualification claimed.
