# Issue 235 — Startup maintenance

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #235](https://github.com/ManuelSe/Neistra/issues/235) is required by the owner's
[parent delivery](issue-233-standalone.md). Inherit its base, branch, D-300,
exclusions, gates, single release and recovery policy. Prerequisites — #234.

## C2 — Essential scope and acceptance

Check runtime versions, manifests, locks, installed packages, actual camera patch,
build inputs and production assets before migration. Reconcile only stale components
using isolated frozen installs. Record success after verification. Doctor reads
without repair. Repair reports log and recovery paths without wiping the store.
Test manual source changes, same-version stale patch and stale build, interrupted
build, missing dependencies, offline restart without network or build, low disk,
races, active jobs, unsupported schema and failed migration with verified recovery.
Include developer startup in ownership checks. Run configuration compatibility
and chemistry migration tests plus corepack pnpm test:dev. Confirm the installed
projection with C3 and C6 native rendering. Document diagnostics and restoration.

Run `.venv/bin/python -m pytest tests/standalone/test_maintenance.py`
in isolated user state plus the parent checks. Expected commit
`feat(launcher): reconcile the installed runtime`. Record actual evidence and limitations here.

## Evidence

Delivered in [v0.51.0](issue-233-standalone.md#release-verification).
[Verified closeout](https://github.com/ManuelSe/Neistra/issues/235#issuecomment-7937972033). The notes below record checkpoint results.

C2 Linux validation passed 69 installation, compatibility, runtime, recovery
and chemistry migration tests and 14 developer supervisor tests. A full
Corepack-only build exposed a nested pnpm shim dependency. Invoke Vite
directly through Corepack for runtime builds and keep type checking in the
release gate. A clean frozen bootstrap took 19.20 seconds, offline repeat
2.61 seconds and diagnostic check 2.59 seconds in an isolated rehearsal.
A damaged same-version camera was detected and rebuilt. POSIX orphan
ownership passed. Windows process ownership remains to qualify.
