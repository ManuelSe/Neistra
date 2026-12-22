# Issue 234 — User installation

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #234](https://github.com/ManuelSe/Neistra/issues/234) is required by the owner's
[parent delivery](issue-233-standalone.md). Inherit its base, branch, D-300,
exclusions, gates, single release and recovery policy. Prerequisites — none.

## C1 — Essential scope and acceptance

Provide install.sh and install.ps1 from official sources, user PATH across shells,
a stable Python 3.12 standard-library launcher, help, version and config display,
set and reset with sources. Validate host, port, browser, TLS paths and runtimes.
CLI overrides canonical then legacy environment, saved preferences and defaults.
Keep secrets out of output. Separate managed releases from checkout registration.
Test clean and repeat install, missing prerequisites, malformed settings, PATH and
shell restrictions, spaces and Unicode, read-only input, conflicting checkouts and
a populated legacy project reopened from another directory. Preserve plugin and
tool configuration. Document the paths and safe removal. Never silently replace a
different installation. Recover by re-registering the same source.

Run `.venv/bin/python -m pytest tests/standalone/test_install.py`
in isolated user state plus the parent checks. Expected commit
`feat(launcher): install a user-local command`. Record actual evidence and limitations here.

## Evidence

Delivered in [v0.51.0](issue-233-standalone.md#release-verification).
[Verified closeout](https://github.com/ManuelSe/Neistra/issues/234#issuecomment-7937969288). The notes below record checkpoint results.

C1 checkout registration, launch-independent configuration and shared store
discovery passed 41 installation and compatibility tests on Linux, including
a Unicode home, read-only source, fresh shell and competing registration.
Managed payload and native platform integration remain for C5–C6.
