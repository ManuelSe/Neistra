# Issue 239 — Standalone qualification

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #239](https://github.com/ManuelSe/Neistra/issues/239) is required by the owner's
[parent delivery](issue-233-standalone.md). Inherit its base, branch, D-300,
exclusions, gates, single release and recovery policy. Prerequisites — #237 and #238.

## C6 — Essential scope and acceptance

Exercise all five journeys in the linked issue with real production assets.
Install from public-format inputs as an ordinary user, launch from a fresh shell,
import protein and ligand, run a job, save and export. Restart offline and compare
originals. Repair stale source, verify oxygen to nitrogen pixel and pick change,
exercise doctor, contention and interruption. Run trusted HTTPS on a second client
with edits and presentation. Rehearse successful and failed upgrades on a controlled
version pair. Exercise both developer commands and record platform, shell, browser
and trust coverage, distinguishing emulation. Provide README quick start, examples,
troubleshooting, backup and removal instructions, operator limits and release guide.
Retain evidence and keep issues open if required behavior fails.

Run `.venv/bin/python -m pytest tests/standalone/test_journeys.py`
in isolated user state plus the parent checks. Expected commit
`test(launcher): qualify standalone journeys`. Record actual evidence and limitations here.

## Evidence

Delivered in [v0.51.0](issue-233-standalone.md#release-verification).
[Verified closeout](https://github.com/ManuelSe/Neistra/issues/239#issuecomment-7937973588). The notes below record checkpoint results.

C6 on TUXEDO OS 24.04, Python 3.12, Node 22 and Playwright Chromium
passed all four production browser cases over loopback HTTP and again
over HTTPS on a separate loopback address. A dedicated NSS profile and
Node CA bundle trusted a temporary test CA. No trust bypass. The Windows
VM probe yielded no evidence. This is Linux browser coverage only. No
native Windows, macOS or physical LAN claim.

Run the installed command against a disposable store, then set
NEISTRA_JOURNEY_URL to its origin and run
`corepack pnpm exec playwright test -c tests/standalone/browser/playwright.config.ts`.
The tests create projects and exercise real jobs, import, style changes,
editing history, presentation, checkpointing, export and oxygen/nitrogen
pixel and saved-pick changes. Both developer commands served Vite and API.
A controlled pair of locally packaged 0.51.0 and 0.52.0 test versions
preserved the SQLite dump, configuration and 17 artifact hashes across a
forced first-start failure, rollback and successful upgrade. These are
private test inputs. Recheck packaging after the file inventory change.

61 standalone and 14 developer supervisor checks passed after adding
cross-installation recovery guards and delaying the worker until API
readiness. Ruff and strict type checks passed. Public payload verification
requires publication.
