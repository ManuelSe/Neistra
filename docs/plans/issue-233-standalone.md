# Issue 233 — Standalone single-user release

Authorized within agreed scope; not individually reviewed.
The owner requested planning and delivery of [ManuelSe/Neistra #233](https://github.com/ManuelSe/Neistra/issues/233)
and its six required children through verified release, replies and cleanup.
Use docs/plans/issue-233-standalone.md in isolated worktree issue-233-standalone on
feat/issue-233-standalone from master 73c788cbae29683cb0286ec270b747237f5eb94e.
All seven were open without comments. Native membership and blocking edges
match the table. No nested or external prerequisites were found.

## Required outcomes and checkpoints

Each child contract below is essential. Supporting diagnostics and operator
instructions ship together. C0 records plans, D-300 and progress only. Review
scope and run git diff --cached --check before docs(plan) commit and remote SHA check.

| Checkpoint | Contract | Requires | Stage |
| --- | --- | --- | --- |
| C1 [#234](https://github.com/ManuelSe/Neistra/issues/234) | [user-installation](issue-234-user-installation.md) | none | C1 checkout verified |
| C2 [#235](https://github.com/ManuelSe/Neistra/issues/235) | [startup-maintenance](issue-235-startup-maintenance.md) | #234 | C2 focused checks passed |
| C3 [#236](https://github.com/ManuelSe/Neistra/issues/236) | [standalone-start](issue-236-standalone-start.md) | #235 | C3 focused checks passed |
| C4 [#237](https://github.com/ManuelSe/Neistra/issues/237) | [trusted-network](issue-237-trusted-network.md) | #236 | C4 focused checks passed |
| C5 [#238](https://github.com/ManuelSe/Neistra/issues/238) | [release-updates](issue-238-release-updates.md) | #236 | C5 focused checks passed |
| C6 [#239](https://github.com/ManuelSe/Neistra/issues/239) | [standalone-qualification](issue-239-standalone-qualification.md) | #237 and #238 | C6 local journeys passed |

## Shared contracts and boundaries

Follow D-300. Start with one local scientist and existing protein and ligand
projects. Preserve originals, warnings, job provenance, tool settings, plugin
allowlists and D-299 rendering. No molecular, archive, API or database format
change planned. Preserve head 0020 and D-040 development commands. Keep output
short and keyboard usable. Try the Windows VM against the available workstation.
The owner accepts an isolated Linux browser fallback and makes native Windows
coverage nonblocking. Report actual platforms and gaps, including macOS.

Defer optional background notices. No authentication, sharing, public deployment,
central administration, containers, services, automatic certificates or graphical
installer. Do not install evidence bundles or modify historical releases.

## Verification and delivery

Run child checks at each checkpoint, update progress and review each full diff.
At integration run frozen uv and pnpm installs, Ruff, mypy, pytest, corepack pnpm
test:dev, lint, typecheck, test, build and e2e. Include production journeys outside
Vite. C7 prepares chore(release): prepare v0.51.0 after collision checks. Additive
commands warrant a minor after annotated v0.50.0 at eb3826e4. Update pyproject.toml,
uv.lock, apps/web/package.json, apps/api/src/neistra_api/main.py and
archive_service.py plus release notes.

Run the complete DEVELOPMENT and VERIFICATION gate separately on clean final
candidate and exact merged master. Preserve migration roundtrip, native science,
D-148 portable cold campaigns, desktop and mobile inventory, existing exclusions,
resource ceilings, actual v0.50.0 bilateral readers and both archive suffixes.
No strict-host timing claim. Require full-diff self-review and all seven specialist
agent assessments on the same candidate before implementation push. Repeat after
corrections. One PR “feat(launcher): install, start and safely update standalone
Neistra” against master keeps installation and update compatible. Reference all
issues without closing keywords. Resolve findings, checks and required reviews
before merge commit. Verify ancestry and merged gate before annotated tag.
Publish highlights, installation, limitations, recovery, compatibility and evidence.
Check tag, release, application and qualification assets, digests and public install.
Verify replies and close children then parent. Integrate receipts separately and
remove only owned resources after evidence retention.

## Delivery ledger

One shared unit for C1–C6. C0 e70fbd1f verified remotely. Local C1 bc55f591, C2 82bd1ac9, C3–C4 cbf61c01 and C5 979940b1. Candidate, full checks, specialist
verdicts, PR, merge, release, replies and cleanup pending. Next prepare the final version and run the complete gate.

C6 5ef41a00 records the integrated local journeys. C7 updates the five
version sources and release notes for 0.51.0 after checking the v0.50.0
predecessor and absence of a v0.51.0 tag. Final qualification, specialist
reviews, PR, merge and publication remain open.

Qualification of 0e3d9ffc stopped during Python tests after architecture
review found a failed disposable probe could strand a recovery journal.
Initialize the probe without journaling and keep diagnostic write failures
from preventing rollback. Two new failure tests bring standalone coverage
to 63 passes. The first candidate ZIP passed all four trusted browser
cases and the controlled pair passed again with file inventory checks.
Restart qualification and reassess all roles on the corrected candidate.

99ac889a passed all seven specialist agent assessments, controlled recovery
and four packaged HTTPS journeys. The full Python run passed 6,133 and
failed both legacy import orders. Add D-150 forwarding modules for standalone
and store_paths. All eight namespace compatibility cases now pass. Repeat
the full gate and reconfirm all seven roles.
