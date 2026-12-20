# Issue [220](https://github.com/ManuelSe/Neistra/issues/220) — Working with incomplete chemistry

**Authorized within agreed scope; not individually reviewed**. The owner's
2026-12-19 plan-and-deliver request covers all seven required children,
engineering choices within these outcomes, review, normal merge, publication,
closeout and cleanup. No outstanding product decision at intake. Reconcile
scope changes before adding work.

## Scope and ledger

Authenticated inspection of ManuelSe/Neistra on 2026-12-19 found the parent
and all seven children open, without comments, nested work or external
blockers. Native dependencies agree with the parent. Each linked plan owns
its essential behavior and supporting tests. Implement in row order, designing
inspection from the start. Hydrogen maintenance and standalone analysis can
proceed independently after continuity. Other consumers depend on #221 and
#222 and must integrate with both paths before final UX qualification.

| Issue | Outcome and contract | Inputs | Stage |
| --- | --- | --- | --- |
| [221](https://github.com/ManuelSe/Neistra/issues/221) | [Share inferred bond orders, charges and valence across molecular workflows](issue-221-shared-interpretation.md) | Start | [Released](https://github.com/ManuelSe/Neistra/issues/221#issuecomment-7880064575) |
| [222](https://github.com/ManuelSe/Neistra/issues/222) | [Retain validated ligand chemistry and user corrections through structural edits](issue-222-edit-continuity.md) | #221 | [Released](https://github.com/ManuelSe/Neistra/issues/222#issuecomment-7880064576) |
| [223](https://github.com/ManuelSe/Neistra/issues/223) | [Automatically complete hydrogens and adjust local geometry after molecular edits](issue-223-automatic-hydrogens.md) | #221, #222 | [Released](https://github.com/ManuelSe/Neistra/issues/223#issuecomment-7880064561) |
| [224](https://github.com/ManuelSe/Neistra/issues/224) | [Calculate standalone ligand properties across metal coordination and covalent attachments](issue-224-standalone-ligands.md) | #221, #222 | [Released](https://github.com/ManuelSe/Neistra/issues/224#issuecomment-7880065222) |
| [225](https://github.com/ManuelSe/Neistra/issues/225) | [Refresh ligand properties and 2D drawings from the interpreted current molecule](issue-225-current-properties.md) | #221–224 | [Released](https://github.com/ManuelSe/Neistra/issues/225#issuecomment-7880065234) |
| [226](https://github.com/ManuelSe/Neistra/issues/226) | [Use shared chemistry in interaction analysis, preparation, minimization and export](issue-226-chemistry-consumers.md) | #221, #222 with #223–225 | [Released](https://github.com/ManuelSe/Neistra/issues/226#issuecomment-7880065237) |
| [227](https://github.com/ManuelSe/Neistra/issues/227) | [Make chemical assumptions easy to inspect, correct and undo](issue-227-inspect-assumptions.md) | #221–226 | [Released](https://github.com/ManuelSe/Neistra/issues/227#issuecomment-7880065898) |

One dedicated worktree and branch `feat/issue-220-working-chemistry` from
`origin/master` at `711e1943c16a05682a68508b8e518be38d4e57c8` own C0–C7.
One coordinated PR and release avoid publishing divergent chemistry across
the editor, analysis, corrections and project readers. Each checkpoint must
pass focused checks before commit. C0 is documentation only. Check links,
review staged scope, run `git diff --cached --check`, commit
`docs(plan): add approved plan for issue 220`, push and verify the remote SHA.
At intake no application candidate, PR, merge, review, release, closure or
cleanup is claimed. Next establish baseline and shared interpretation.

## Essential integrated outcome

A scientist imports, builds, edits or reopens a molecule and can use supported
chemistry immediately. Show a compact accessible status with details,
affected sites, correction and reset on demand. Keep viewing and drafting
available with incomplete evidence. Give actionable local reasons when an
operation cannot proceed. Avoid routine dialogs. Preserve all #202 scopes,
including project-wide descriptor filters and explicit All and Selected
exports. Restrict Visible and workspace operations to included entries.

Keep the uploaded bytes immutable. Apply D-292. Preserve source, occupancy,
alternate-site and identity checks, explicit decisions, deliberate deletions
and protected H. Use bounded work, existing workers, immutable artifacts,
revision checks and atomic history. No renderer-owned chemistry. Carry
sparse validated site intent in molecular metadata with stable IDs and
endpoint checks. Recover validated source facts before an edit and recheck
their support afterward. Never copy an entire old reference over an edit.
Reject stale worker responses and invalidate dependent caches when evidence,
geometry used, intent, assignment, policy, boundaries or graph change.

Read existing data without rewriting it. Legacy known values remain supplied,
legacy nulls allow automation where intent is unrecoverable. Distinguish an
explicit unknown, zero and reset from here forward. Qualify a writer fence
after migration 0019 and conditional archive schema 6 for new semantics.
Retain the oldest lossless archive and reject concealed newer data. Test
older readers, restore, duplication and downgrade, refusing unsafe downgrade
including history-only use. Revert in reverse dependency order before release,
restore a compatible backup or roll forward after durable use.

Excluded are pH population prediction, isotope/radical authoring (#83),
new engines, broader force-field work (#86, #101), expanded element scope
(#114), a separate interaction diagram (#153) and marker redesign (#171).

## Integrated acceptance and independent controls

Reproduce through API and editor on the prepared 3TDA fixture. Before editing
PN0 A503 has 49 atoms and 14 reference values. The released API retained the
assignment but added no H after H181→C. Unknown charge then order prevented
completion. The lost reference exposed an existing external N2–Fe edge and
only three counts. Verify the actual atom records independently of visibility.

On both substitution and methyl replacement at C18 require one undoable edit,
52 atoms in the same instance, neutral new carbon, single C–C at 1.54 ± 0.03 Å
along the original axis, three explicit H at 1.09 ± 0.02 Å and tetrahedral
angles within 3° of 109.47°. Check all conformers, unchanged surroundings,
N2–Fe coordination, real contacts and unaffected assignments. Use independent
PN0 dictionary connectivity and prepared geometry. C2 stays S and C1 becomes
S on extending C18. Extending C17 reverses the latter center. Check drawing
connectivity, mapping and stereo against the derivative
`CC[C@]1(C)SCCN([C@H]1C(=O)NO)S(=O)(=O)c2ccc(Oc3ccncc3)cc2`.

Hydrogen-suppressed RDKit 2026.03.4 controls in order of mass (Da), heavy,
hetero, carbon, charge, donors, acceptors, TPSA (Å²), logP, MR, strict
rotors, rings, aromatic rings and fraction sp3 follow. Require exact integers,
absolute tolerance 1e-8 before rounding and half the last displayed unit.

| Species | Control |
| --- | --- |
| C18H21N3O5S2 | 423.516, 28, 10, 18, 0, 2, 7, 108.83, 2.264, 104.899, 5, 3, 2, 6/18 |
| C19H23N3O5S2 | 437.543, 29, 10, 19, 0, 2, 7, 108.83, 2.6541, 109.516, 6, 3, 2, 7/19 |

Exercise preview/cancel, undo/redo, save/reopen, archive round trip, rapid
switches, exclusion, correction and recovery on desktop and mobile. Include
free, coordinated, covalent and multi-residue ligands, incomplete PDB/mmCIF,
ambiguous and contradictory sites and the #202 cofactor and interaction
regressions. Compare original bytes and unrelated structures.

## Release milestone and evidence contract

Use frozen dependencies and the commands in [Development](../DEVELOPMENT.md)
and [Verification](../VERIFICATION.md). Run child checks from the root with
Playwright browsers installed. Include Ruff, mypy, web lint and typecheck
as applicable. Measure representative 1STP, 3TDA and 1AON work. Preserve
D-148 qualification, resource bounds and existing scientific controls.

For the final version run the complete clean gate including migrations,
downgrade and re-upgrade, Python, web and supervisor tests, build, complete
browser and cold performance qualification, both archive suffixes and actual
v0.48.0 bilateral reader tests. Review the entire diff. Require all seven
specialist agent assessments on the same final candidate, address findings
and reconfirm after changes before pushing application work. Repeat required
qualification on the exact merged master commit.

The planned v0.49.0 follows annotated v0.48.0 (7806a60d). New user-visible
capabilities and additive guarded persistence warrant a minor release.
Recheck collisions and compatibility. Update pyproject.toml, the neistra-dev
entry in uv.lock, apps/web/package.json and apps/api/src/neistra_api/main.py
and archive_service.py. Use a release commit after C7 where warranted.

Open `feat(chemistry): keep editing and analysis usable with incomplete chemistry`
against master with references only, dispositions, evidence and limitations.
Request review, verify current rules, checks and conversations and use a normal
merge commit. Verify parents and tree. From verified merged master publish
an annotated tag, release notes covering features, assumptions, migration,
limitations and validation, and required qualification assets. Check privacy,
anonymous downloads, members and hashes. Reply to and close children on
release evidence and then audit the integrated outcome before closing #220.
Integrate a receipt with durable links, remove owned temporary resources and
merged branches safely and preserve unrelated work. Block publication on
failed evidence, missing reviews or incompatible history.

## Integrated qualification

Candidate a4ae711b stopped at Python with 6,044 passes and 15 failures.
Restore identity aliases for all new modules. Clear even a previous NONE
stereo marker on actual order changes, preserving the unresolved remote
isotope control. Check preview of a same-order pin and rejection of reset
without intent, keeping redo intact. Select the complete current residue
after automatic H changes. Verify mutation replaces its non-backbone H
while retaining the other atoms, coordinates, bonds and cuts. The rerun
passed 82 focused tests including PN0, plus Ruff and mypy. Requalify the
complete corrected tree before publication.

The 442b9151 rerun passed 6,058 Python cases and caught one reset
regression. Preserve the original NONE marker in an order decision so
returning to automatic can recover the supplied absence of stereo without
restoring a stale E/Z label. Both controls passed together in 57 focused
checks with archive and history cases. Ruff and mypy passed.

The ba31c610 gate passed Python (6,059), web (3,976), supervisor and
build before the browser run found a pre-maintenance atom expectation.
Check the original atoms and surviving edges plus the exact eight new H
at N, CA and CB after cutting N–CA. Check NH3 on an unknown-charge
substitution and use a pinned unknown bond to exercise protected drafts.
The focused browser selection had 36 passes plus four corrected reruns.
The NCO stale-response controls now verify the current neutral formula
and four independent values. Ten focused cases passed. Prefer readable
landmarks over a clipped edge of the Chemistry disclosure during reflow.
Six responsive cases passed without changing the one-pixel criterion,
along with 54 focused web tests, ESLint and TypeScript.

Candidate 9df5fcd0 passed Python, web, supervisor and build. The browser
gate stopped on a 131-pixel return shift after actual zoom. D-297 passed
all ten zoom and responsive cases, 54 web checks, lint and type checking.
A separate reader rehearsal verified that the historical aromatic editing
scenario now creates durable order choices and refuses downgrade. Qualify
the legacy representation and schema 6 refusal separately.

Both compatibility rehearsals passed with the b0999a89 predecessor
9df5fcd0. For the two legacy aromatic cases use actual tagged editing,
then migration, current replay, save and export. Also exercise current
authorship separately, including history and safe refusal. Validate
current NCO property values as well as stale ethanol identity.

The b0999a89 gate passed 416 ordinary desktop cases before mobile
encountered a transient button in pocket creation. The trace showed the
calculation finishing during button enumeration. Verify both pockets
are ready before measuring all final controls. Keep touch dimensions,
timeouts and accessibility checks unchanged. Two repeats on each
profile passed.

The 1c089b05 candidate completed all 43 checks with 6,059 Python,
3,976 web, 14 supervisor and 773 ordinary browser passes, 75 existing
exclusions, both cold campaigns and bilateral reader evidence. Specialist
review then identified neutral carbonyl ambiguity, prepared fallback
overriding deliberate unknowns, stale protein H removal records and low
placeholder contrast. D-298 and the themed search field address these.
The correction rerun passed 416 focused Python cases and six browser
cases. The final candidate below supersedes this run.

## Release verification

[PR #228](https://github.com/ManuelSe/Neistra/pull/228) merged the reviewed candidate
`73eb0e61` into `17fad9cc4e67888732cda1b8a84c5fa844719176`.
Both trees matched and both commits passed all 43 checks. The annotated
[v0.49.0 release](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) points to that merge.
All seven children and the [parent](https://github.com/ManuelSe/Neistra/issues/220#issuecomment-7880066639)
were verified closed after publication.

In prepared 3TDA, direct H181 substitution and methyl replacement both
retained the PN0 instance and N2–Fe coordination. The new carbon has a
single C–C bond and three explicit H. The drawing and 14 properties
describe the 52-atom neutral derivative C19H23N3O5S2. Desktop and mobile
covered both paths. API tests verified history and archive restoration.

All seven specialist agents passed the final candidate. Scientific theory
and implementation checked neutral carbonyl ambiguity and deliberate
unknowns. Architecture checked deletion history. UI and UX checked themed
contrast and correction controls. The modeling reference review covered
the edit and redo workflow. Performance passed portable qualification.
Strict reference-host timings remain unqualified. The larger 1AON ADP
drawing remained unavailable and merits separate profiling.

The merged run passed 6,072 Python tests with 481 warnings, 3,976 web
tests, 14 supervisor tests and 416 desktop plus 357 mobile ordinary cases.
The 75 existing exclusions were unchanged. Both cold campaigns passed.
Legacy aromatic histories migrated and replayed. Both suffixes passed
compatible exchanges and v0.48.0 refused schema 6. Back up the data
directory before migration 0020.

Anonymous downloads of the manifest, ZIP and checksum matched local
outputs. All 227 members verified. The ZIP SHA-256 is
`cfb58a18a0d206c0b10b1e70ccdf49d3473cc110014f0c580cbbf05f0e6efc61`.
