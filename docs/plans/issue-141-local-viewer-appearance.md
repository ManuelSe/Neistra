# Issue 141 — Independent local polymer visibility and appearance

## Status and identity

Released in [v0.45.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.45.0) with [PR #200](https://github.com/ManuelSe/Neistra/pull/200)
from qualified merge `01d7384c`. The owner requested
full delivery of [#141](https://github.com/ManuelSe/Neistra/issues/141),
[#191](https://github.com/ManuelSe/Neistra/issues/191), #52 and #197, delegated
grouping and order, and required 5–20 distinct public complexes. The owner
chose lossless exports with safe refusal by older readers where new settings
are used. This second release unit uses `feat/issue-141-local-viewer-appearance`
with the [#191 contract](issue-191-cartoon-residue-feedback.md). C0 base `master`
at `c7ee87557cd77be11f61768833e89f46f061ebf5`. Integrate verified chemistry
delivery and closeout before qualifying the viewer release candidate. Preserve
the separately running application and its data.

## Outcomes and requirement disposition

| Outcome | Classification | Treatment |
| --- | --- | --- |
| Independent visibility | Essential | Hide and Show in each channel. Hide preserves assignments; Show removes only that channel’s local hide mask. Entry, component and isolation visibility still applies. Channel Reset restores entry inheritance. |
| Local appearance | Essential | Reuse the existing compact Selection palette with a channel-specific Appearance disclosure. Support local opacity, display color/theme and reset to inheritance, with explicit effective, mixed and unavailable states. Preserve legacy styles/colors and current default behavior. |
| Stable target and one Undo | Essential | Exact atomic targets and complete supported polymer residues, with explicit expansion recovery. One revisioned Apply per completed action, exact multi-entry Undo/Redo, no mutation on cancel, stale capture or no-op. |
| Persistence and lossless archives | Essential | Version typed viewer settings, preserve live entries, checkpoint, retained history and scenes. Export old-compatible shape where fully representable. New settings round-trip losslessly, with safe older-reader refusal when needed. Preserve original files and geometry. |
| Native feedback and accessibility | Essential | Verify pointer, keyboard, focus and cancellation in both themes and layouts. Preserve camera, surface behavior, ordinary molecular picks and measurement authority. Bound renderer work. |
| Mapped scientific colors, new surfaces, general scene framework | Deferred | Keep [#64](https://github.com/ManuelSe/Neistra/issues/64) and other surface work separate. Retain [#140](https://github.com/ManuelSe/Neistra/issues/140) camera semantics and [#107](https://github.com/ManuelSe/Neistra/issues/107) picking protections. |

## Checkpoints

### C0 — Persist both contracts

Commit the #141 and #191 contracts as `docs(plan): add approved plan for issue 141`,
check the scoped diff, push and verify the exact C0. No application edits in C0.

### C1 — Durable appearance and archive support

Extend the existing revisioned project selection commands with typed channel
state. Validate exact IDs, complete polymer residues, disjoint assignments and
finite opacity. Preserve effective precedence across existing and new settings.
Keep the historical strict viewer validator available for old archive input.
Qualify a versioned newer viewer representation and an archive form that older
readers cannot silently misread. Preserve old-compatible export for unaffected
state. Test populated live entries, current and checkpoint documents, named
scenes and both directions of retained history. Preserve the existing archive
semantics for imported command history. If a persisted-store migration is
needed, use the next available migration and prove rollback/refusal with
actual previous-version tools before claiming compatibility.

Focused verification includes Ruff, mypy, `tests/integration/test_viewer_state.py`,
`test_appearance_inheritance.py`, `test_migrations.py`, and
`test_archive_roundtrip.py` plus new coverage. Test real readers in both
directions and both archive suffixes. Commit `feat(viewer): persist local display channel settings`.

### C2 — Palette, independent render channels and picking

Use a complete residue in the compact 1STP and the mixed-chain 1FAP complex.
Hide and restore one channel, edit inherited/local appearance and apply it once,
then verify undo, redo and the other channel. Use the existing complete-residue
expansion flow and test mixed/stale/canceled captures. Keep quick styling compact
and appearance draft editing keyboard accessible.

Before choosing the native opacity path, measure trace continuity across adjacent
overrides and actual rendered opacity near picking thresholds. The installed
shader clamps small group transparency changes, and splitting by style can break
the polymer trace. Prove visible rendering, ordinary molecular and passive
surface predictions, and preserve camera/measurement ownership. Use bounded
native allocation and the existing performance policy.

Run existing frontend lint/types/build, focused representation and selection
style Vitest, and isolated `tests/e2e/selection-appearance.spec.ts` and
`surface-passive-picking.spec.ts` with dedicated new native coverage as needed.
Commit `feat(viewer): apply captured local channel appearance`.

### C3 — Cartoon residue feedback

Follow the [#191 checkpoint and independent oracles](issue-191-cartoon-residue-feedback.md).

### C4 — Full qualification and publication

Provisionally release minor `v0.45.0` after `v0.44.0`; confirm actual version,
SemVer impact, base, tag availability, migration and reader boundaries just
before the candidate. Update `pyproject.toml`, `uv.lock`, `apps/web/package.json`,
API main and archive version. Run complete current frozen, migration, build,
native inventory, performance-policy and preceding-reader gates. Test newer
settings separately alongside ordinary exchange. Require seven specialist
assessments on the same complete candidate, self-review and protected normal
merge. Repeat the full gate on its exact verified `master` SHA. Publish the
annotated version, verify public qualification assets, verify both issue replies
and closure, integrate closeout docs and clean owned branches. Roll back with a
normal revert PR and preserve saved state where required.

Use the nine-deposit shared set in `issue-197-qualified-ligand-chemistry.md` after
integration, including 1STP, 1FJS, 2REG and 1FAP for viewer-specific checks.

## Progress and evidence

| Stage | Observation | Next action |
| --- | --- | --- |
| Intake at `c7ee8755` | Current atomic mask, independent polymer styles, strict older reader, and existing camera/picking boundaries inspected. The owner confirmed lossless appearance archive policy. No native implementation or test pass is claimed. | Persist C0 and qualify the durable channel contract before native adoption. |
| C1 durable settings | Scoped Ruff and mypy passed. The broad integration run passed 283 cases and exposed a test assumption about scene modification time. After comparing the restored scene fields separately, all seven channel cases passed. The exact v0.43.0 reader exchanged ordinary archives under both suffixes and refused the new archive format without changing its isolated store. | Connect the palette and native projection. Run the exact v0.44.0 predecessor after publication. |
| C1 review follow-up | Reapplying inherited settings after edits preserves the revision, checkpoint and Redo. An imported schema 4 archive with empty local settings can be exported as schema 3. Twenty-five focused API and migration tests passed. An independent actual v0.43.0 probe verified the cross-schema reader bridge on isolated copies. | Keep actual v0.44.0 as the release qualifier. |
| C2 palette and native channels | Desktop and mobile 1FAP workflows changed Atom detail and Polymer independently through Apply, visibility, Undo/Redo and reload. Both 1STP native checks saw the local color and 96% opacity affect the target, with the distant control preserved. Native picks accepted 51% and 50%, and passed through at 49% and 0%. Continuous geometry, the installed passive surface and camera were retained through the tested style edits. | Verify transient residue feedback and qualify the integrated viewer candidate. |
| Pre-integration recovery | The SQLite rename and migration version stamp roll back together when interrupted. A two-session 1STP regression verified that appearance rechecks the current revision after residue validation and preserves the other publication. The palette keeps Cancel unavailable during Apply and the desktop 1FAP workflow cancels an unsubmitted opacity change by keyboard with the same project revision. The web archive response accepts both lossless schema 4 and portable schema 3. Focused checks passed 26 backend, 27 component and eight native cases. | Verify the actual published v0.44.0 predecessor and complete the integrated release gate. |
| C4 integration | Merged the verified chemistry release and its docs closeout from master `4fee53ad`. The annotated v0.44.0 release resolves to `de9162fe` and all three qualification assets passed anonymous readback. The integrated source contains the exact 1FAP deposit. All five application version sources advance to v0.45.0. | Qualify the integrated viewer using the published predecessor and obtain the final same-candidate reviews. |
| Reader preflight | The integrated backend passed 335 focused cases. Thirty portless checks exercised the actual v0.44.0 reader with both archive suffixes, retained rich project, connectivity and measurement state, editing and property results, and seven viewer archive transitions. The v0.45.0 reader preserves new settings, and v0.44.0 refuses active-schema archives safely. The preflight preceded the separate outline coordinate-availability guard. | Repeat the release gate on the final candidate and exact merged commit. |
| Compact Apply feedback | Pending and completed channel feedback appears next to the initiating Appearance control. The mobile 1FAP case triggered a real stale-revision rejection, kept the message within the visible palette, and confirmed that only the other client's project update entered history. The desktop and mobile 1FAP workflows and 19 palette tests passed. | Reconfirm the corrected candidate and complete the release gate. |
| Frozen fixture qualification | Pinned the exact reviewed project-service source under D-277. The full records for 44 unchanged originals matched their published v0.44.0 receipts after accounting for run timestamps and generated identifiers, including 176 descriptor reports, 2,464 descriptor values, the edit and hydrogen reconciliation checks, and Undo restoration. All 172 affected tests and 3,906 web unit tests passed. | Obtain the same-candidate specialist reconfirmations and complete the release gate. |
| Browser fixture framing | Desktop torsion preview inherited the valid shared camera from 2REG. The four-atom fixture was only a few pixels across before the preview, although native geometry and exact coordinate checks passed. The fixture now uses the existing Fit all visible helper in both profiles. The ordered 2REG and torsion sequence passed all four desktop and mobile cases with the original pixel assertions. | Recheck the complete inventory without changing any test deadlines or exclusions. |
| Retained surface qualification | The native state record changed enumeration order because the surface remained installed while the molecular representations were replaced. The browser trace matched all four representations, ten draw objects and 41,391 captured attribute values when ordered by tag. The test compares the full records by tag. Both profiles passed the preserved geometry, camera and measurement checks and the exact native GLY2 pick. | Recheck the complete inventory. |
| Published v0.45.0 | The exact reviewed candidate `02610eed` and merge `01d7384c` passed all 43 checks. The merged gate verified 749 browser cases, actual v0.44.0 archive exchange and refusal, lossless reopen, writer fencing and compatible downgrade. Anonymous readback verified all three qualification assets and 198 members. | [Issue reply](https://github.com/ManuelSe/Neistra/issues/141#issuecomment-7694742984) verified. |
