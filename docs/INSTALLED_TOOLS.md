# Installed scientific tools

This guide covers local batch jobs. See the [delivery
ledger](plans/issue-290-caddforge-host.md) for outstanding qualification.

## Run and inspect a job

1. In Jobs, open the job setup panel and select Tools. Search the installed
   catalog. Use Target readiness to check the relevant execution environment.
   A listed plugin can still lack a runtime, versioned editor or engine.
2. Assign each role explicitly. Selecting atoms supplies the whole structures
   containing those atoms where supported. Check the order and the displayed
   entry identities. Changing a selection later leaves those assignments alone.
   Use uploads for supported files, including tables without any project entries.
   Header suggestions are editable. A preview covers only a sample.
3. Check the settings. When prompted, load provider settings after assigning
   the inputs. A required editor opens in an isolated frame. Choosing **Keep draft** stores
   the latest acknowledged state. Save for review returns to setup. Check
   effective settings and warnings before pressing Submit. Changing inputs,
   tool version, project revision or compute settings can require fresh review.
4. Inspect Runs for status, log excerpts and verified files. If admission is
   uncertain, check the original run before submitting anything else.
   A successful calculation can still have a failed transfer or import.
   Check partial results individually. Do not interpret a missing result as zero.
5. Use Results to revisit retained outputs, compare compatible measurements
   or reuse a file in an eligible input. A table's row number refers to the
   original file even in ranked views. Check units, rank direction, provenance
   and coordinate frame. Only matching current entry identities are linked.
   Use selected records for partial import. One import creates one undo step.
   Undo leaves retained results available. A whole-file retry after a partial
   import requires explicit resolution of the earlier selection.

Keep original scientific files and verify geometry, stereochemistry,
protonation and input mappings before drawing conclusions. A chart covers
only its displayed page. Opaque models stay opaque. A restricted input requires
the original producer issuance in the active installation and project.
A downloaded or restored copy alone cannot authorize reuse.

## Operator setup

The application does not supply an approved third-party release catalog.
Obtain an independently reviewed, complete offline lock with its artifacts
and a compatible micromamba executable. Installed code runs under the local
service account. Only authorize trusted publishers and review updates before
activation. Keep all keys outside the served application directory, repository,
logs and browser automation traces.

Set these environment variables for the API process before startup.

- `NEISTRA_MICROMAMBA` is an absolute path to the approved executable.
- `NEISTRA_ENVIRONMENT_POLICY` is an absolute directory without redirects.
  Keep its files and artifact subdirectory under service or root ownership
  with no group or world write access. Use a private data directory whose
  parent permits a private sibling runtime directory.

The policy directory contains these files.

| File | Required contents |
| --- | --- |
| `policy.json` | Schema 1, mode, permissions, SHA-256 of the management token and SHA-256 of the exact catalog bytes |
| `catalog.json` | Schema 1, platform, minimum and maximum Host major versions, packages and optional profiles |
| `artifacts/` | Locked wheel and Conda files with exact filenames, sizes and SHA-256 digests |
| `compute.json` | Optional site policy. Omit for ordinary local operation. If present, explicitly allow local execution and builds as appropriate. |

The [policy models](../apps/api/src/neistra_api/environment_policy.py) and
[site model](../apps/api/src/neistra_api/compute_policy.py) define exact
field names and validation. Include the matching Python major and minor,
pip and all transitive dependencies. Use the profile's tested versions as
qualification evidence only. The builder uses local files, verifies hashes,
suppresses Conda link scripts and probes the completed installation.
The tested host used Linux x86-64 and Python 3.12. See [tested combinations](plans/issue-296-qualification.md) for published
wheel versions and limits. Other platforms remain unqualified.

Use a separately generated 32-byte random management token encoded as 64
lowercase hexadecimal characters. Hash its ASCII representation without
a newline for `token_sha256`. Give the original token only to the operator.
Grant `manage` for installation and `schedule` for compute management.
Use `local` for direct loopback connections, `personal_remote` for a
single-user instance over direct HTTPS or `disabled` to deny access.
Management checks the actual peer, exact origin and management header.
Forwarded management requests are rejected. LAN access alone grants no
management authority.

In Jobs, open Manage plugins, authenticate, choose packages and inspect
the dependencies and changes before confirming. Wait for the active version
to change and refresh readiness. Recheck external engine availability after
installing dependencies. To update the catalog, replace reviewed artifacts
and catalog first, then atomically publish the policy with the matching
digest. Reload before confirming a new selection. A mismatched lock fails
closed. Keep previous artifacts while rollback may be needed.

## Recovery and storage

Installation and repair build separate environments. Restore a prior
compatible version from history and check the catalog before deleting
an unused version. Pinned versions remain necessary for in-flight work.
A local thread setting is a hint and reserves no CPUs.
Pipeline drafts stay on this installation. A template requires
rebinding omitted settings, compute choices and project inputs.

Keep sufficient space for staged packages, old installations, private job
workspaces and retained outputs. The private sibling runtime is tied to the
absolute data directory. Maintain it separately from project archives.
Stop the API before backing up the store and its matching private runtime.
Avoid moving an installed prefix. Rebuild from reviewed locks if needed.
Portable receipts do not recreate executables, live jobs or interactive
sessions. Use a compatible reader for schema 8 archives containing terminal
external results. Preserve original backups when changing application versions.

To inspect unreferenced result storage with the API stopped, run the
following in the API environment using the same store configuration.

```sh
python -m neistra_api.host_retention --project "$PROJECT_ID" --run "$RUN_ID"
```

The default is a dry run. Inspect the plan and back up the store. Only when
deletion is intended, repeat with `--confirm` and the exact plan digest.
A changed plan or active store requires a new dry run. Never remove files
from a working installation or result store by hand.

For reproducible isolated qualification, see the
[offline upgrade check](../tests/support/host_upgrade_ci.md).

Two installed jobs may be active on this installation. A job awaiting
submission confirmation may already be running and occupies a slot.
When result transfer pauses, check available disk space, the size limit
and producer availability. Retry transfer from Runs after repair. Stopping
transfer keeps verified files, ends recovery and releases the environment
pin. Missing files remain missing. The job is never submitted again by
either action.

For a dry run listing unsubmitted reviews on a stopped installation, use
`python -m neistra_api.host_retention --project "$PROJECT_ID" --discard-reviews`.
Check the list before confirming with the returned digest. Open review
screens for those IDs will require a fresh review. Submitted, pending
and archived records remain untouched.

## Structures and trajectories

For PDB inputs choose an unchanged single-model workspace entry or upload
the exact file. Edited entries and ambiguous originals require an upload.
For pose tools, open **Search box from workspace**, select an entry and enter
padding in angstroms per face. Confirm its 3D coordinates share the receptor
frame. The calculator uses every stored atom, including alternate locations.
Transfer the displayed midpoint and full lengths to matching fields in Å.
Changing the camera has no effect. Check the settings before submitting.

Inspect repair reports before importing a PDB in the input frame. Import
creates a separate entry. Residues, bonds and hydrogens may have changed.

For transformed trajectories choose matching topology and trajectory files
from one source. Check the atom order against the original system. A matching
atom count cannot establish order. Review the mapped pair and clock before
attaching. Cancel discards the draft. Undo removes the attachment while the
job retains its files. Download unsupported results from Runs.

For a selected trajectory, keep the source files available. Verification
compares up to 4,096 frames and ten million source atom positions. Larger
selections remain downloadable. A standalone PDB labeled **Workflow output
frame** may have moved. Inspect it before adding a separate entry.

Use an explicit ligand atom map only with the exact matching complex and
ligand files. Upload both files directly if workspace export changes a
checksum. PDB serials start at one and template indices start at zero.
A one-to-one list still needs producer validation of chemistry and coverage.

**Depends on inputs** indicates that an unavailable dependency is needed
only for certain assignments. Check the local status after assigning files.
A prepared topology may remove automatic preparation requirements. Supply
the complete matching parameter, coordinate and mapping set. A successful
readiness check does not establish parameter validity or convergence.

## Conda package names

Keep the original artifact filename, version and SHA-256. Use hyphens
for internal periods in catalog IDs. For example, the dependency
`atk-1.0-2.38.0-hc5c8e38_5.conda` can use `conda-atk-1-0`.
If the same lock needs both `typing_extensions` and `typing-extensions`,
use `conda-typing_extensions` and `conda-typing-extensions` respectively.
Use these same IDs in dependency references. Only Conda dependencies
can retain a native underscore spelling. Each native name may occur once.

Version 0.58.0 cannot read catalogs or managed registries containing
these new spellings. Before using them, preserve the old catalog and
runtime data together. To return to 0.58.0, use the earlier installation
and its matching data after jobs have stopped. Rolling back the active
profile alone leaves version history in the registry.


## Scheduled runs

Use a personal Linux login node with the existing scheduler account.
Grant the operator `schedule` and configure `compute.json` alongside
`policy.json` using the site schema in `neistra_api.compute_policy.Site`.
The command directory must contain trusted sbatch, squeue, sacct, scancel
and sinfo binaries. Give workers access to the private shared root at the
same absolute path. Keep the root, login identity and commands stable
until all work finishes. Leave local processing disabled on login nodes
unless permitted by the site.

In Jobs → Compute, register a verified administrator archive or create
a managed pack when permitted. Choose a matching environment and pack,
visible partition, approved account and limits. Save a single-node,
single-task profile with block distribution. This Host contract cannot
apply a quality of service, constraint or distributed layout. In tool
setup select Slurm, authenticate, check the profile, resources and
digest, then review and submit. Tools needing a separate editor are
unavailable on this target. Worker checks run on allocation.

In Runs inspect the scheduler ID, stage, heartbeat and any child jobs.
Stale telemetry says nothing about completion. On disconnect, reconnect
to the same installation and check the existing run before taking action.
The monitor reconciles the saved submission and keeps the pack pinned
during uncertainty. Authenticate again to cancel. Wait for terminal
confirmation before retiring a pack. Remove references from saved profiles
first. Retirement removes the registered archive. It leaves private Host
copies and worker caches in place. Only clean those after confirming no
pending or recoverable jobs use them. A live site test remains outstanding.

## Pipeline runs

In Jobs → Pipelines, connect compatible file outputs to later inputs.
Save the draft before choosing **Review pipeline**. Check effective settings,
links and warnings, then choose **Submit pipeline**. Follow the parent in
Runs. Select a stage to inspect the incoming connections. Download verified
intermediate outputs by stage and port. Their checksums are available
alongside each download.

Use one local compute profile for this workflow. Each stage needs declared
single-file inputs and at least one required file output. The supported
graph excludes custom editors, custom publishers, built-ins, scatter and
reduce. Leave automatic stage import off. A pipeline file does not establish
which original record produced each row, so the parent offers downloads
without automatic workspace links or comparison.

Removing retained intermediate files disables recovery for that parent.
After a failed or cancelled run, restore its original environment if needed
and choose **Review recovery**. Inspect which stages will be reused or
retried before confirming. A stale plan requires a new review. During
an outage allow the existing monitor to reconnect. A new pipeline starts
a separate run.
