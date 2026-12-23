# Issue 246 — Link, copy and relink topology and trajectory sources in projects

Authorized within agreed scope; not individually reviewed.
[ManuelSe/Neistra #246](https://github.com/ManuelSe/Neistra/issues/246) is required by the
[owner-requested parent delivery](issue-242-trajectories.md).
Inherit its branch, base, decisions, workflow, rollback, gates and release.
Prerequisites from the issue body — #245.

## Essential acceptance

- Change the topology or trajectory path independently from entry properties, even while the existing link works. Reopen missing links in a recoverable state and offer Locate file.
- Check identity, compatibility and stale indexes before accepting replacements. Preserve settings and atom styles for a verified move. Require explicit handling of changed content and invalidate stale caches. Cancellation or failure preserves the previous association.
- Distinguish browser-selected files, authorized host paths and remote deployments. Handle permissions after restart. Do not expose arbitrary host file access or promise durable browser paths where unsupported.
- Exercise large copies beyond normal structure limits with progress, cancellation, low disk space, interrupted transfers and cleanup. Removing a link never deletes its source.

## C3 — feat(trajectory): preserve and recover source bindings

Exercise separate host grants, browser reauthorization and remote managed copies. Reject path escape, substitution and imported grants. Inject disk exhaustion and process death during copy, archive transfer and launcher backup. Verify schema, downgrade guards, legacy project and portable restore including a missing link. Document recovery and size estimates.

Planned focused commands from the repository root

```bash
.venv/bin/python -m pytest tests/integration/test_trajectory_sources.py
.venv/bin/python -m pytest tests/standalone tests/integration -k "archive or migration or trajectory"
```

## Evidence

C3 follows 24430790. See D-303 and [storage and recovery](../FORMAT_MATRIX.md#trajectory-storage-and-recovery).
The API tests paired a local grant and a managed browser upload, reopened
a ZIP64 archive with a missing link, moved one file and rejected changed
content. Tests exercised concurrent drafts, failure after commit, stale
revisions, interrupted copy recovery, archive cancellation, invalid checksums,
backup cleanup, insufficient disk and downgrade refusal for retained history.
All 49 focused tests, nine export dialog tests, Ruff, mypy, focused ESLint
and web type checking passed. The historical migration fixture now reads
its actual schema. Browser pairing and Locate file controls follow in C6.
End-to-end large restores and hard interruption during standalone maintenance
remain qualification work.
The archive, migration and trajectory selection passed all 393 tests.

## Release verification

Delivered in [v0.52.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.52.0)
through #286 and #287. The [parent receipt](issue-242-trajectories.md#release-verification)
records final integrated checks and remaining limits.
[Issue #246 closeout](https://github.com/ManuelSe/Neistra/issues/246#issuecomment-8010799341) was verified.
