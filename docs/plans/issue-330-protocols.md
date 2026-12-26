# Issue 330 — Qualify structured protocol settings and uncertainty-bearing results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [330](https://github.com/ManuelSe/Neistra/issues/330), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

ABFE structured settings, protocol validation and uncertainty-aware results.

## Required verification

- [ ] Request versioned settings and review from the producer. Render values, units and uncertainty from typed results. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Validate protein and ligand preparation, versioned protocol choices and coupled lambda schedules before submission.
- [ ] Compare complete and failed repeats with reference results. Preserve units, uncertainty, leg diagnostics, plots and matrices.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify structured protocol settings and uncertainty-bearing results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

See the [program ledger](issue-290-caddforge-host.md). Release checks and closeout remain open.

## Local checks

The static provider fixture accepted 129 settings with the supported
composite units. Checked coupled schedule rejection and versioned settings.

### Installed review and synthetic result checks

Linux x86-64 Python 3.12.16, OpenFE 1.13.0, protocol 1.0. Each row
lists the source revision and locally built wheel SHA-256.

| Package | Revision | SHA-256 |
|---|---|---|
| Core | 04a99bb06a821a7f0c336ccdba1cc0d56c29ccdf | 2ee196bef597aff3af0695a93b5eb36649ee9c1eef2a98610091a0c0a5563c01 |
| GUI | 0d53b25e980d698dca0cc1075dd529d251cdc9f2 | e29f178cfa4c24769f4e527a233e664657ebc9970bc3d024ed2baec3fe6d7245 |
| FEP | 5d61251b241fe53eaa51beb9191613103c138ce3 | f6367a27480690075e3689948442a1f49dcb1f876e9da874e211faef40ca97d7 |

Run the modules tests.support.host_protocol_qualification and
tests.support.host_network_qualification with the isolated Python path
and environment digest. The absolute review returned 144 fields, two
schedules, 68 complex and 60 solvent replicas and one repeat. Temperature
in nanoseconds and a mismatched lambda vector failed validation. No
transformations or sampling were launched for the absolute protocol.

The installed result writer generated the six synthetic CSV fixtures in
tests/fixtures/host/protocols via cadd_fep.host_results.records and write.
Both descriptors supplied the same free_energy output. For absolute and
relative cases, two repeats per leg include a 0.22 kcal/mol MBAR error.
Complete examples carry a supplied overall −3 kcal/mol estimate and
0.63 kcal/mol spread. Removing the second solvent repeat or reporting
failure leaves the overall estimate and spread empty. All six retain
unassessed convergence. These test transport and display precision only.
Real preparation, simulation, numerical accuracy, plots and matrices
remain unverified. The conda profile still has the pip metadata mismatch
recorded under #304. Published-package qualification remains open.

The portable table check originally lost the descriptors for status and
repeat spread because the descriptive roles contain commas. Accept
bounded comma-separated phrases only in column descriptions and report
omitted metadata on unsupported tables. All 14 columns and values survived
two receipt restores in each of the six cases. Four negative cases retain
a visible omission warning and disable the unsafe preview.
