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

Planned at C0. Verification pending.
