# Issue 236 — Standalone start

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #236](https://github.com/ManuelSe/Neistra/issues/236) is required by the owner's
[parent delivery](issue-233-standalone.md). Inherit its base, branch, D-300,
exclusions, gates, single release and recovery policy. Prerequisites — #235.

## C3 — Essential scope and acceptance

Bare and start forms share options. Serve production UI, API, sockets, deep links,
downloads and correct asset types from one origin with explicit public files.
Exclude checkout, store and keys. Run a separate private worker. Wait for recovery,
API and page readiness before one browser open. Print version, URL and Ctrl+C.
Exercise suppression, unavailable desktop, stale ownership, competing launch,
incompatible settings, unrelated port, delayed readiness, missing files, child
failure and owned shutdown. Only reuse a proven healthy matching instance.
Preserve neistra dev and corepack pnpm dev with existing overrides and verbose
diagnostics. Run corepack pnpm test:dev and verify real import, background job,
export and restart in production. Document stopping and returning to development.

Run `.venv/bin/python -m pytest tests/standalone/test_start.py`
in isolated user state plus the parent checks. Expected commit
`feat(server): supervise production startup`. Record actual evidence and limitations here.

## Evidence

Delivered in [v0.51.0](issue-233-standalone.md#release-verification).
[Verified closeout](https://github.com/ManuelSe/Neistra/issues/236#issuecomment-7937972458). The notes below record checkpoint results.

C3 Linux production launch on loopback served a real worker and frontend
without Vite. A matching launch reused it and repair refused contention.
Six focused cases cover readiness, browser failure, suppression, mismatched
identity, worker failure and owned shutdown. Real import, job, export and
rendered picks ran through production. Retain the browser suite in C6.
