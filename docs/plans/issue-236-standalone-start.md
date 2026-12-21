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

Planned at C0. Verification pending.
