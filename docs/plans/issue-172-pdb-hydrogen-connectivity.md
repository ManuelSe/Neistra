# Issue 172 — Preserve hydrogen connectivity on protein PDB import

## Status and identity

- Status: Authorized within agreed scope; not individually reviewed.
- Repository and issue: [ManuelSe/Neistra #172](https://github.com/ManuelSe/Neistra/issues/172).
- Authorization: the owner's explicit plan-and-deliver invocation and supplied
  prepared 3TDA. The standard delivery endpoint includes verified merge,
  release, issue closeout and branch cleanup.
- Base: `master` at `53b395e5`. Delivery branch:
  `fix/issue-172-pdb-hydrogen-connectivity`.
- Plan: `docs/plans/issue-172-pdb-hydrogen-connectivity.md`.

## Accepted outcome and requirement disposition

| Requirement | Classification | Treatment |
| --- | --- | --- |
| Investigate export-dependent connectivity | Essential | The existing amino-acid template pass builds observed heavy-atom edges. In prepared 3TDA it leaves 3,683 of 3,684 protein hydrogens without an edge. |
| Recover missing parents and handle common atom names | Essential | On new PDB imports with Infer missing connectivity enabled, match existing H/D to chemically supported parent sites within the same standard amino acid. Use names and coordinate evidence, accepting unambiguous geometry for unrecognized names. |
| Preserve existing correct and nonstandard connectivity | Essential | Retain the supplied graph and existing heavy-atom inference, including stable IDs and unknown orders. Preserve atoms, charges, names, occupancies, alternate sites, conformer coordinates and original uploads. |
| Handle ambiguity explicitly | Essential | Qualify alternate-location compatibility and a single parent across all models. Warn on unresolved or suspect supplied connections. Retain source records when a contact cannot be safely distinguished from a supplied bond. |
| Give editing and calculations the same graph as the viewer | Essential | Publish inferred edges canonically before project artifact publication. Exercise the saved representation and native rendering and a downstream edit. |
| Verify varied exporters | Essential | Use the original 3TDA and a redistributable fixture copy with one provenance remark omitted, a second exporter, and controlled cases for naming, incomplete connectivity and conflicts. |

D-153 governs the boundary. Archive reads, existing projects, authored
disconnections and the inference-off import route keep their literal graph.
This patch does not add atoms, assign protonation or bond orders, or infer
nonstandard-residue, ligand, water, nucleic-acid or metal-coordination
topology. The existing PDBx/mmCIF path remains outside the fix. Unsupported
assignments require a warning instead of a speculative edge.

## Checkpoints

- **C0 — Plan.** Persist this contract and the concise progress entry on a
  clean worktree. Validate with `git diff --check`, commit as
  `docs(plan): add approved plan for issue 172`, push and read back the plan
  commit. This delivery invocation authorizes implementation after C0.
- **C1 — Import and qualify exact endpoints.** Add the PDB-specific canonical
  inference pass, provenance, diagnostics, fixture coverage, integration and
  browser regression. Run `uv run pytest tests/unit/adapters tests/integration`
  with scope narrowed to the affected integration modules during iteration,
  lint and type checks, and the two Chromium projects for
  `tests/e2e/canonical-connectivity.spec.ts`. Independently verify all 3TDA
  H parents, preserve existing edges and atom/conformer facts, and check
  byte-for-byte original download and downstream bond use. Compare import
  cost and avoid a whole-structure spatial search. Commit as
  `fix(import): connect observed protein hydrogens in PDB files`.
- **C2 — Release preparation and qualification.** Prepare the five version
  sources and release notes, then qualify the clean final commit and the exact
  merged commit before publication. Revert via a normal PR if needed. No
  migration, schema, dependency, archive layout or API change is expected.

## Verification and review contract

Run the current full gate from the 0.41.0 delivery recipe and development
guidance, including frozen installs, migration downgrade/re-upgrade,
scientific/backend and frontend suites, type and lint checks, development
supervisor, build, legacy and production checks, full desktop and mobile
native browser coverage and actual tagged 0.41.0 archive producers/readers
in both directions. Reuse the current source-bound release tooling and
preserve the previous browser exclusions, measurement policy and package
integrity checks. Use isolated workspaces, stores and ports. The patch changes
import work only. Qualify representative import cost separately and retain
the existing portable performance policy without a strict-host claim.
Inspect the complete diff and obtain all seven same-candidate specialist
assessments before pushing implementation. GitHub checks and reviews
remain separate from these assessments.

## Version, PR and closeout

Observed latest stable release: 0.41.0 at `a85d9b07`. Provisional
patch: 0.41.1, correcting a default import bug within the existing
model and option. Update `pyproject.toml`, `uv.lock`,
`apps/web/package.json`, `apps/api/src/neistra_api/main.py` and
`apps/api/src/neistra_api/archive_service.py`. Recheck version and base
before publishing. PR title: `fix(import): connect observed protein hydrogens in PDB files`.
Use a merge commit, declare scope and exclusions, and close #172 through the
PR. Publish an annotated tag on the exact qualified merged commit and
a GitHub release with scope, verification and qualification assets.
Verify the tag, release, assets, issue reply and closure before deleting the
owned delivery branch. No additional issue is required for the bounded fix.

## Progress and evidence

| Stage | Observed evidence | Next action |
| --- | --- | --- |
| Intake at `53b395e5` | Original 3TDA SHA-256 `c4cc893819e1c6f2e5a1b8928430fca63429af555f6484432c0a1a0a7b8bc8a1`. 7,522 atoms, 3,751 H, 155 supplied edges and 3,945 total edges after existing inference. The same 3,683 protein H are detached in both modes. Independent fixed-column audit identifies one plausible same-residue parent for each; 68 existing H edges include ligand, water and the terminal explicit protein edge. | Build the canonical inference pass and qualify preservation, downstream use and ambiguous cases. |
| C1 | Exact 3TDA API import recovered all 3,751 parents and preserved all 615,094 original bytes. The independent all-H pair digest is `a1a8ddc2c3aaea2533bacd2d5d2bed89e0b9067394b8ad9e87fe28e5f5f1e304`. 54 adapter tests, 130 earlier focused adapter/integration tests, Ruff, mypy and all six desktop/mobile connectivity cases passed. The new browser case verifies the uploaded original, saved and rendered edges, deletion, Undo, and reload. | Advance to final-version candidate checks and specialist assessments. |

The bounded pass checks at most 32 heavy sites per compatible alternate
location. In paired local parses of prepared 3TDA (14 warmed iterations),
median adapter time rose from 167 to 206 ms. The isolated pass used about
4.94 MiB additional traced peak memory, and the stored canonical JSON grew
by 437,455 bytes including inferred edges and provenance. Inference-off
3TDA and two hydrogen-free protein controls produced identical canonical
bytes. These are adapter-only measurements on the shared host.

The first final-version run exposed an archive test hard-coded to 0.41.0.
The test now checks historical versions against the current application
version and includes the 0.41.0 archive case. Specialist review also
reproduced missing alias support, unreported unsupported peptide sites,
and invalid capacity at some internal nitrogens and crosslinked sites.
D-268 records the corrections. The corrected adapter and archive suite
passed 116 tests, along with Ruff, mypy and the two targeted browser repeats.
The qualification starts again from a clean corrected commit.

A second scientific review found that TER in only one coordinate model
could enable terminal nitrogen capacity for all models. Mixed TER now
leaves contested extra hydrogens unassigned. The four TER combinations
pass among 64 adapter tests, including exact 3TDA and RDKit parent checks.
The earlier corrected runtime also passed the isolated 3TDA archive exchange
against the actual v0.41.0 reader for both suffixes and directions.

The next complete backend invocation reached the legacy namespace and
ordinary-worker tests. Added the module's compatibility alias and matched
the qualification environment to its pinned system CPython 3.12.3 and
resource-tracker source. Ruff, mypy and all 267 focused adapter, alias and
worker-window checks pass in that environment. The complete gate restarts
on the corrected candidate.

## Verified v0.41.1 delivery

The reviewed branch tip `92a015e1` and exact merged runtime `cc119432`
each passed all 43 qualification steps. The merge tree matches the
reviewed candidate. All seven specialists passed the final candidate.
The merged run passed 5,676 backend tests, 3,873 frontend tests and
735 browser cases with 75 expected skips. Both browser startup checks,
actual v0.41.0 archive readers in both directions, both suffixes, and
73 reader and fixture bindings passed. The independent exact-merge 3TDA
archive exchange preserved all 3,751 repaired parents and original
bytes. The same exchange retained the previously stored graph for a
v0.41.0 archive.

Earlier merged runs exposed a transient frontend timeout and a native
camera sample before the restored projection was drawn. The frontend
suite passed independently and the camera case passed 20 focused
repeats. The passing complete run used the same commit, deadlines and
assertions.

Annotated v0.41.1 dereferences to
`cc119432ba9233f31cbc8e18c91ff7fc93ec0ce5`. The 275,830,102-byte ZIP
has SHA-256 `4a440601c6c5de7727a737d173dd021e2abb91afbb0a9054bff3a661346a235f`.
Anonymous readback verified all 167 members, the ZIP checksum sidecar
and the package manifest. The issue is closed with a verified final
reply. [Merged PR](https://github.com/ManuelSe/Neistra/pull/189) ·
[Release](https://github.com/ManuelSe/Neistra/releases/tag/v0.41.1) ·
[Qualification manifest](https://github.com/ManuelSe/Neistra/releases/download/v0.41.1/neistra-v0.41.1-qualification-packages.json) ·
[Issue reply](https://github.com/ManuelSe/Neistra/issues/172#issuecomment-7632819288)
