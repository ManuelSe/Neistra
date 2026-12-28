# Issue 332 — Qualify model reuse, prediction tables and generated molecules

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [332](https://github.com/ManuelSe/Neistra/issues/332), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

ML training, prediction, PCA and ANNalog. Keep model provenance, safe artifact reuse and generated molecule identity. Scope interactive classifier sessions separately with versioned copies.

## Required verification

- [ ] Use declared model compatibility, feature bindings and generated-record provenance. Treat unrecognized models as opaque files. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Exercise Simple GP, Model Zoo, Model Factory, PCA and ANNalog. Bind feature columns and prior model artifacts by identity. Preserve original training and seed records.
- [ ] Verify reordered tables, missing assets, opaque model downloads and coordinate-free analogue output. Keep interactive exploration in its own issue.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify model reuse, prediction tables and generated molecules`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Installed classifier evidence

Linux x86-64, Python 3.12.16, Core 7d83e39f, ML 538b72e1, XGBoost 2.0.3,
Descriptors afd13ebf. Using 40 synthetic rows with one feature, the installed
probe exercised logistic classification, reordered predictions and two
threshold derivatives. The retained-host Playwright API test trained and
edited through the application, rejected direct upload and cross-project
reuse and verified original and derivative hashes. Fourteen isolation
cases cover changed handles, jobs, attempts, environment and project.
Simple GP, PCA, Model Factory and ANNalog still returned missing_contract.
Await idorsia/caddforge-ml#3 and idorsia/caddforge-ml#4 for remaining cases.

### Additional pinned producer

ML 69d4bbe4 with Core 7d83e39f on the same Python and OS supersedes the
missing training contracts above. The installed Host training probe confirmed
a PCA variance ratio of 0.9 and reordered prediction IDs 003 then 001.
Ridge through both Model Zoo and Model Factory returned 5.8 and 2.6.
Simple GP returned 5.96579 and 1.96167. Original IDs and fitted model hashes
were checked separately. The client now offers column choices from the
declared ports. The probe still excluded ANNalog with missing_contract.

### Generated molecule checkpoint

ML 78e8f8b2cc734e9adf803a917f9a2085fb14ace6, Python 3.12 on Linux x86-64,
ANNalog 1.0.6. The installed probe in tests/support/host_analogue_qualification.py
rejected a missing engine on 270df880, then used verified local packages
and bundled weights in the isolated overlay
52dd5841b542dd79e81cd83d8e77ad2de58971d7325e3a50a364f388846108c3.
Two identical seeds with IDs a and b produced 20 products each in this
CPU fixture. Checked the nested exclusion file, model digests, contiguous
ranks, SMILES, 2D records and empty generation with rejection audit.
Accepted and rejected TSV rows retain read-only seed links. Generated 2D
files remain download-only. No GPU or published builds qualified.
