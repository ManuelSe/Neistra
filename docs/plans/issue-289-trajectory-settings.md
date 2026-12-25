# Issue 289 — Configure storage and recover trajectory connectivity

## Status and identity

**Authorized within agreed scope; not individually reviewed** under the owner's
request to implement the discussed changes using neistra-issue-delivery, including
publication through verified release, closeout and owned cleanup for
[ManuelSe/Neistra #289](https://github.com/ManuelSe/Neistra/issues/289).
Isolated branch `feat/issue-289-trajectory-settings` from master
`5ad28655b69e327572a0c51dd04ff40336398015`.
Plan at `docs/plans/issue-289-trajectory-settings.md`. Intake on 2026-12-24
found no issue comments or unresolved product decisions. Recheck the release
base against concurrent delivery. Leave #268 and #243 separate.

## Problem, accepted outcome, and authority

In v0.52.0 a protein PDB without CONECT loads with 51 periodic XTC frames,
but molecular reconstruction and interior smoothing fail. A lone Copy
choice hides storage configuration and checkbox sizing obscures visibility.
Support local configuration and explicit source choices, recover defensible
adjacency once, explain residual limits before applying operations and preserve
originals. Follow repository guidance and D-316–317. Engineering details and
conservative rejection thresholds are delegated within these bounds.

## Assumptions and exclusions

Installation preferences belong to the local operator. Eligible files under
authorized roots are available to trusted clients. No remote directory grants,
arbitrary server exploration, chemical preparation, speculative bond orders,
new trajectory analysis or automatic rewriting of existing projects. Repair
saved entries by corrected reimport. A material change in authority, scientific
scope or data compatibility requires reconsideration.

## Requirement disposition

| Requirement | Classification | Treatment and evidence | Follow-up |
| --- | --- | --- | --- |
| Settings and storage | Essential | Gear and in-context access, local grants, multiple folders and persistent defaults. Preserve managed configuration and old links | None |
| File selection | Essential | Browse authorized folders, mix Copy and Link, report costs, retain drafts and focus, explain missing options | None |
| Source portability | Already satisfied, protect | Managed bytes travel in streaming archives, links require explicit relink | None |
| Connectivity | Essential | Explicit edges first, templates and bundled components, mapped references, conservative multi-frame organic geometry, opt-out, provenance and correction | None |
| Transformations and averages | Essential | Operation-specific readiness and recovery, real periodic protein and negative controls | None |
| Compact controls | Essential | Visibility counts, cell toggle, keyboard and narrow view | None |
| Large inputs and upgrades | Supporting | Bound extra sampling, preserve cancellation and exercise released readers | None |
| Implicit remote grants or uncertain chemical orders | Rejected | Would widen access or misstate evidence | None |

## Milestones and independently verifiable checkpoints

### C0 — Plan persistence

Verify isolated checkout, scope, links and whitespace with git status and
git diff --cached --check. Commit planning documents only, push and compare
remote SHA. Continue immediately.

### C1 — Installation storage

`feat(storage): authorize and browse trajectory folders`. Persist versioned
private settings atomically, pin folder identities, validate local operator
access, restrict listings and support server-side copies and links. Test restart,
stale settings, invalid roots, remote and proxy denial, traversal, revocation,
cleanup and managed override. Run
`.venv/bin/python -m pytest tests/integration/test_trajectory*.py tests/standalone`.
Removal leaves files intact and blocks new reads until access is restored.

### C2 — Import workflow

`feat(trajectory): configure storage without leaving import`. Start with a
dropped pair or file picker. Show upload cost and a direct route to Settings
when linking is unavailable. Return to the same draft and focus, browse
eligible files and independently choose copy or link. Default to copying
topology and linking eligible segments. Never silently change uploads.
Verify cancellation and no retransmission with
`corepack pnpm --dir apps/web exec vitest run trajectory` and
`corepack pnpm exec playwright test tests/e2e/trajectory --workers=1`.
No grant information enters project history.

### C3 — Reviewed graph

`feat(trajectory): recover and preserve validated molecular adjacency`.
Validate once before import, disclose added and unresolved connectivity with
details, permit explicit-only mode and mapped SDF, MOL2 or SMILES references.
Keep raw identity and supplied edges. Guard TER, alternate sites, elemental
identity, mapping ambiguity, valence, coordination and periodic distances in Å.
Reject uncertain groups as units. Verify synthetic wrapped and negative cases,
and compare 2,529 sorted one-based edges of 1AM7 against an independent
ff14SB residue-pair reconstruction including 157 peptide links.
Test archive, relink, stream and extraction with C1 and C2 commands plus
`.venv/bin/python -m pytest tests/scientific/test_trajectory*.py tests/scientific/test_ccd*.py`.
Keep legacy graphs unchanged and require explicit recovery on incompatible data.

### C4 — Playback and visibility

`fix(trajectory): explain playback limits and compact component controls`.
Exercise Make whole, frame 26 window 5 and windows 3/5/33 against float64
means within 1e-5 Å on the whole protein. Check periodic crossing and reduced
endpoints, absent solvent, missing cells, insufficient fit selections and
unresolved molecules. Keep compatible operations available and recover raw
frames after runtime failure. Run C2 and relevant scientific tests. Check
16px controls, one row per visible category, counts, Apply and Cancel, focus,
both themes, 320 CSS pixels and zoom. Preserve existing presentation data.

### C5 — Integration and release

`chore(release): prepare trajectory settings release`. Document storage trust,
recovery, inference limits and release changes. Run full gates below. Rollback
uses a matching pre-upgrade database and artifact backup. Verify old-reader
behavior before deciding if a format fence is required.

## Cross-cutting implications and decisions

Keep one versioned graph in the normalized artifact, outside hot descriptors.
Revalidate against source evidence at trust boundaries. Bound extra sample
reads independently of frame count and avoid per-frame graph perception.
Check cancellation and stale requests. Record durable changes in DECISIONS.

## Verification and review contract

Baseline reproduction is distinct from candidate evidence. Use frozen uv and
pnpm installs, Ruff, mypy, pytest, pnpm test:dev, lint, typecheck, test, build
and e2e at the integrated milestone. Apply the complete current DEVELOPMENT
and VERIFICATION requirements on clean final version and again on exact merged
master, including migration roundtrip, actual previous-reader bilateral checks,
archive controls, native science, standalone install and upgrade, D-148 portable
cold campaigns and desktop/mobile inventory with documented exclusions only.
Require full-diff self-review, seven independent specialist agent assessments
of the same candidate including rendered primary task, corrections and updated
verdicts before application push. Keep strict timing claims separate.

## Version and release plan

At intake annotated v0.52.0 targets 0431eb17. Provisional v0.53.0 adds
user-facing capabilities. Recheck actual compatibility, upstream tags and
collisions. Update pyproject.toml, uv.lock, apps/web/package.json,
apps/api/src/neistra_api/main.py and archive_service.py. Explain changes,
upgrade, scientific limitations and validation. Verify application and
qualification ZIPs, checksums and package inventory.

## PR, merge, issue response, and cleanup

Open “feat(trajectory): configure storage and recover molecular connectivity”
against master with scope dispositions and evidence. Request review, resolve
findings and respect all protections, checks and conversations. Merge preserving
commits only on verified head. Block publication on failed gates or collisions.
Verify annotated tag, release and downloaded assets against exact qualified
merge. Reply and close #289 after publication, integrate documentation receipt
and remove only verified owned branches and temporary resources.

## Progress, evidence, and completion log

| Stage | Changes and decisions | Evidence | Limitations and next action |
| --- | --- | --- | --- |
| Intake 5ad28655 | D-316, D-317 | v0.52.0 reproduction, independent graph reference, isolated frozen installs | C0 then storage |
| C0 5fffd01b | Isolated plan and decisions | Whitespace clean, exact remote branch readback | Continue locally through review |
| C1 | Atomic installation registry, folder browser API, local copy and link | Python 3.12.3, C1 command above, 141 passed including 16 new settings cases. Ruff and strict mypy passed on storage. Vite denied private key requests | Only direct loopback standalone edits without proof. Development requires a local key. Next C2 |
| C2 | Gear, storage detour, mixed sources, managed size and folder browser | Typecheck and focused lint clean, 62 web tests and 10 Chromium desktop/mobile cases passed including staged draft retention. Manual 320px check informed narrower default selects | Development uses a local key. Next validate recovery and persistence |
| C3 | Frozen graph, bounded mapped references, validated restore, relink and extraction. Scope the reader by project and entry. Block unresolved crosslinks even in supplied-only mode | 316 trajectory, standalone and component tests passed. 38 recovery tests repeated after warning copy change. C2 browser suite expanded to 12 passing cases. 1AM7 after restart matched the independent 2,529-edge SHA-256 5a768606884a3fd8a06c95b87d42d2b95479b9193ce984d08c2ca4be20a571cc. Extraction retained all bonds | 99,999-atom generated water diagnostic recovered 66,666 edges. First transformed read after restart about 2.93 s, warm 17–29 ms, cancellation during preparation returned 499. Local observations only. Next C4 |
| C4 | Per-operation guidance, compact visibility and cell controls. Retain independent fit, centering and recorded playback | 65 web tests, strict scoped lint, typecheck and production build. 12 desktop/mobile browser cases included a wrapped water test. Local original PDB/XTC in Chromium reached 26/51, 47.5 ns and Average of 5 frames. Visibility 16px, no horizontal transform overflow at 320px. All 51 whole frames unchanged and 153 means within 0.000004 Å of float64 | Cell and sampling assumptions can still fail at runtime. Keep recorded frame recovery. Next integration and release |
| C5 preparation | Additive v0.53.0 after verified v0.52.0. D-318, user and upgrade notes | Offline lock check passed. Actual 0.52.0 reader refused managed recovered archives and refused relinking offline copies. Current reader restored both suffixes and verified imaging and means | Full candidate and merge qualification, specialist reviews and publication pending |
| Review corrections | Reject ambiguous folder anchors and coordination bond types. Restore focus to the player during redraws | 55 focused Python tests, 65 web tests, 2 keyboard browser cases, Ruff, mypy, scoped ESLint and build passed | Requalify and reassess corrected candidate |
| Compatibility correction | Added seven legacy module aliases after two import-order failures | 8 namespace tests passed, Ruff and mypy clean on all aliases | Repeat full gate on the corrected version |
| Compact toolbar | Size all eleven actions within available space at narrow widths | Both-theme breakpoint case passed with existing mobile exclusion. Additional direct measurements at 14 widths from 320 to 840 CSS pixels showed no action overflow | Repeat full gate and review |
| Browser order | Place the untraced storage worker last in discovery order to match serial execution and keep credentials out of traces | 862 registrations validated, both focused cases passed, listed file order matches the two previous run sequences after the move | Repeat full gate and review |

## Release verification

[PR #343](https://github.com/ManuelSe/Neistra/pull/343) merged candidate
`14ad55c5bf6b3996f7bcd327c5d866610e24cf3e` into master as
`b7de0bbe81fe640397b294ab64f3f3b6bd0ed342` with identical trees.
The annotated [v0.53.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.53.0) tag targets that merge.
[Issue #289](https://github.com/ManuelSe/Neistra/issues/289) closed after public verification.

Full-diff self-review and GitHub code review completed. All seven specialist
agents passed the final candidate. Scientific theory and implementation
checked adjacency, coordination exclusions and numerical evidence.
Architecture reviewed storage boundaries and restoration. Performance
checked bounded sampling and measured reads. UI and UX checked the
compact controls, narrow toolbar, keyboard recovery and draft preservation.
Modeling reference reviewed the workflow. The correction log above records
the intervening changes. For focused browser runs include
`tests/e2e/workspace-trajectory-storage.spec.ts` alongside `tests/e2e/trajectory`.

Both clean 43-step runs passed 6,354 Python and 4,065 web tests, two
cold profiles and 787 ordinary cases (423 desktop, 364 mobile, 75 existing
exclusions). Verification included lint, types, build, migration roundtrip,
both archive suffixes and previous readers. The 1AM7 example matched all
2,529 independent edges, including 157 peptide links. Make whole preserved
51 frames and 153 window averages agreed within 0.000004 Å. The sample
cannot validate another file's particle order or provisional contacts.

Disposable Linux installations verified HTTPS, storage restrictions,
rollback and upgrade. Public pinned and latest discovery agreed. Fresh
installation passed four browser journeys and the public v0.52.0 to
v0.53.0 update preserved five downloadable originals offline. All four
download digests and 236 qualification members verified. Strict host
timing and native Windows and macOS checks remain unqualified.

| Download | SHA-256 |
| --- | --- |
| [neistra-v0.53.0-application.zip](https://github.com/ManuelSe/Neistra/releases/download/v0.53.0/neistra-v0.53.0-application.zip) | `914214ed131824fd5db8cb57c4ec812282ae04b4da9d0e9521ad3255d5b06437` |
| [neistra-v0.53.0-qualification-packages.json](https://github.com/ManuelSe/Neistra/releases/download/v0.53.0/neistra-v0.53.0-qualification-packages.json) | `9389276a52dca7b43a35ca903ebf006b24fce68a452fe3e423db5eb02296980e` |
| [neistra-v0.53.0-qualification.zip](https://github.com/ManuelSe/Neistra/releases/download/v0.53.0/neistra-v0.53.0-qualification.zip) | `b6b3647cf5774baff37909b117eb6bb08b2a40834deaf371005e47e263ead8f4` |
| [neistra-v0.53.0-qualification.zip.sha256](https://github.com/ManuelSe/Neistra/releases/download/v0.53.0/neistra-v0.53.0-qualification.zip.sha256) | `384e984a3e9be924e895908cea976898b350407c6c2bf760bdf382b4bdc136df` |
