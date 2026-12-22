# Issue 238 — Release updates

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #238](https://github.com/ManuelSe/Neistra/issues/238) is required by the owner's
[parent delivery](issue-233-standalone.md). Inherit its base, branch, D-300,
exclusions, gates, single release and recovery policy. Prerequisites — #236.

## C5 — Essential scope and acceptance

Report installed and target versions and highlights. Support check without writes,
explicit published version, confirmation, yes and documented noninteractive exits.
Reject downgrade, drafts, unsupported versions and default prereleases. Protect
all checkout edits and explain manual Git maintenance. Stage verified source, test
health without consuming real jobs, back up and reconcile before atomic activation.
Retain the previous working tree. Test stable discovery, pins, no-op, cancellation,
offline and API errors, running jobs, bad identity, digest and unsafe ZIP, concurrent
operations, locked files, interruptions, migration and first-start failures with
populated recovery. Compare originals, edits, jobs, preferences and viewer version.
Add publisher tooling and instructions. Verify the real download after publication.

Run `.venv/bin/python -m pytest tests/standalone/test_update.py`
in isolated user state plus the parent checks. Expected commit
`feat(updater): verify and stage stable releases`. Record actual evidence and limitations here.

## Evidence

Delivered in [v0.51.0](issue-233-standalone.md#release-verification).
[Verified closeout](https://github.com/ManuelSe/Neistra/issues/238#issuecomment-7937973263). The notes below record checkpoint results.

C5 passed 19 publisher and updater tests, plus six lifecycle cases, Ruff
and strict type checks. Stable selection, pinned tags, no-op, cancellation,
unsafe and corrupt payloads and simulated first-start recovery passed.
The real application ZIP and populated rehearsal remain C6 and release gates.
See [publication requirements](../STANDALONE_RELEASE.md).
