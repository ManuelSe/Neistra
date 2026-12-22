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

Planned at abab4035. No implementation or qualification claimed.
