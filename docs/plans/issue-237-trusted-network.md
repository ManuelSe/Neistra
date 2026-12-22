# Issue 237 — Trusted network

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #237](https://github.com/ManuelSe/Neistra/issues/237) is required by the owner's
[parent delivery](issue-233-standalone.md). Inherit its base, branch, D-300,
exclusions, gates, single release and recovery policy. Prerequisites — #236.

## C4 — Essential scope and acceptance

Accept explicit host including wildcard, port, no-browser and supplied cert/key
in both forms. Warn before remote bind that reachable clients can read and modify
projects. Validate Host and Origin for HTTP and sockets. Keep administration local,
worker private, test routes and automatic schema creation disabled. Print a usable
certificate name. Reject incomplete, unreadable, mismatched or expired pairs without
fallback. Never copy or expose key material. Explain secure-context requirements
before remote HTTP actions and document naming, trust, renewal and origin-specific
preferences. Test overrides, conflicts, invalid settings, headless restart, default
loopback, client trust and hostname rejection. Exercise a separate trusted CA client
without bypass, settings, editing, detached presentation, picking, clipping and export.
Return to loopback by resetting network settings.

Run `.venv/bin/python -m pytest tests/standalone/test_https.py`
in isolated user state plus the parent checks. Expected commit
`feat(server): support trusted network HTTPS`. Record actual evidence and limitations here.

## Evidence

Delivered in [v0.51.0](issue-233-standalone.md#release-verification).
[Verified closeout](https://github.com/ManuelSe/Neistra/issues/237#issuecomment-7937972857). The notes below record checkpoint results.

C4 passed ten server tests including real Uvicorn with a trusted client,
expired and mismatched certificates, untrusted client, asset isolation and
HTTP and WebSocket rejection. Three installer and six lifecycle cases also
passed. Browser HTTPS evidence remains for C6.
