# Running Neistra

## Large recordings

On a single-user machine, open the **Settings** gear or **Configure storage**
in trajectory import. Add a dedicated simulation folder by its absolute
path and save. Use **Browse** in the importer to choose files. Keep folder
contents private to the intended users. Anyone with access to this server
can browse authorized folders and read eligible files.

Only the directly connected loopback launcher allows local configuration
without an additional key. Network launches expose read-only preferences.
Use network mode for a reverse proxy. Never publish the trusted local
listener behind a proxy that can disguise remote requests as local ones.
To restrict linking to one administrator-managed folder, set
`NEISTRA_TRAJECTORY_ROOT` to its absolute path before launch. This takes
precedence over saved folders. Without any folders, uploads still work.

Keep linked originals separately when backing up or moving a project. Allow space
for copies during updates. The artifact store must support hard links
for portable trajectory exports. See [storage and recovery](FORMAT_MATRIX.md#trajectory-storage-and-recovery)
and [migration 0021](DEVELOPMENT.md#upgrading-to-trajectory-storage-0021).

## Install once

Use a single-user computer with Python 3.12 including venv and pip, Git,
Node.js 22 and Corepack on PATH. Use the Windows Python launcher on Windows.
The first start needs internet access and several gigabytes of free space for
the scientific environment, web dependencies and build. Allow extra space for
a complete project backup and another installed version before updates.

Download the **application ZIP** from the
[official stable release](https://github.com/ManuelSe/Neistra/releases/latest)
starting at v0.51.0. Compare its SHA-256 with the application asset digest on
GitHub using `sha256sum`, `shasum -a 256` or PowerShell `Get-FileHash`.
Stop if it differs. Extract into a fresh directory. The qualification ZIP
contains evidence only.

If projects already live in another checkout, set `NEISTRA_DATA_DIR` to its
absolute .neistra or .molweave directory **before installation**. Include
`NEISTRA_DATABASE_URL` for an external SQLite file. The installer examines
its source and the user store. It cannot discover arbitrary other checkouts.
Resolve competing stores explicitly. Do not move just the database.

From the extracted directory, run `sh install.sh` on Linux or macOS, or
`.\\install.ps1` in PowerShell. If scripts are restricted, check your
organization's policy. Only unblock verified files when permitted. Use a
new terminal. Run `neistra --version` and `neistra config`. If the command
is missing, add `~/.local/bin` to your user PATH. For a conflict, check
`command -v neistra` or `Get-Command neistra` and keep one registration.
No administrator privileges or system Python changes are required.

## Start and stop

Run `neistra` from any folder. The first launch builds the application and
applies supported migrations. Healthy repeats work offline. Typical output

```text
Neistra 0.52.0
Ready at http://127.0.0.1:9000 — Ctrl+C to stop.
```

Use the printed address if no browser opens. A matching second launch reports
the running instance. Stop from its original terminal after jobs finish.
`neistra start --no-browser --port 9001` changes just this run.
`neistra start --help` lists options. Run `neistra config set port 9001` to
keep a change or `neistra config reset port` to remove it.

| Key | Environment | Default |
| --- | --- | --- |
| host | NEISTRA_HOST | 127.0.0.1 |
| port | NEISTRA_PORT | 9000 |
| open-browser | NEISTRA_OPEN_BROWSER | true |
| cert-file | NEISTRA_CERT_FILE | unset |
| key-file | NEISTRA_KEY_FILE | unset |

Use true or false and absolute paths. Flags override environment variables,
then saved values and defaults. NEISTRA_ names win over MOLWEAVE_ aliases.
Keep databases and artifacts on local workstation storage. Install custom plugin
packages outside the managed .venv because reconciliation removes unlisted packages.
Existing plugin allowlists and scientific tool environment variables remain
in effect. Relative data paths resolve against the original registration
directory. Keep data and credentials outside web assets and installed versions.
Browser preferences can differ between addresses, browsers and computers.

## Trusted network

**No authentication. Anyone who can reach the server can read and change
projects.** Keep loopback unless you control access to the network and host.
Allow only your client to reach the application port. Never expose it publicly.
HTTPS protects traffic and provides no user access control. Editing, preferences
and presentation need a secure context. Remote HTTP displays a warning.

```sh
neistra config set host 192.168.1.100
neistra config set port 9000
neistra config set open-browser false
neistra config set cert-file /path/fullchain.pem
neistra config set key-file /path/key.pem
neistra
```

Use the workstation's actual interface address. An explicit 0.0.0.0 or ::
listens on all corresponding interfaces. Supply a valid PEM chain and matching
unencrypted key readable only by the server user. Use a concrete certificate
name resolving to the workstation, for example https://workstation.example:9000.
Trust the issuing CA on the client. Never bypass warnings. Renew before expiry
and restart after replacement. Reset host, cert-file and key-file individually
to return to local HTTP. The worker needs no firewall opening.

## Maintenance and removal

* `neistra doctor` checks without repairing. Stop other instances first.
  `neistra repair` restores locked dependencies, builds and supported migrations.
  Check free space, network for missing files, runtime versions and permissions.
  Keep logs private. For a busy store, stop its owner. Never remove locks to
  force a launch. For a newer database, install a compatible newer application.
* `neistra update --check` reports the latest stable version. `neistra update`
  asks first. Use `--version 0.51.0` to select a supported published version.
  Use `--yes` for noninteractive confirmation. Exit 0 means success, no change
  or cancellation, 1 means failure and 2 means invalid usage or missing consent.
  No background upgrades, prereleases or downgrades.
* The user directory defaults to `~/.local/share/neistra`. Set absolute
  `NEISTRA_HOME` at installation to override it. Inspect active.json for the
  current root and data, config.json for preferences and service.log for
  startup failures. Keep versions, data and backups separate. Stop all writers
  before copying. If settings are malformed, retain a copy and correct the JSON.
* After interruption, run `neistra repair` from the original installation.
  If recovery fails, preserve the reported snapshot and the complete current
  directories, including SQLite sidecars. Work on copies. Verify manifest.json
  hashes, restore the files tree and database together to a fresh directory,
  and set absolute NEISTRA_DATA_DIR and NEISTRA_DATABASE_URL to that copy.
  The URL is sqlite:/// followed by the absolute file path. Restore the
  matching saved active.json and config.json only after confirming the old
  application directory still exists. Do not mix database sidecars or discard
  pending recovery records. Seek help before resuming writes if uncertain.
* To remove the command, stop it, remove only its shim in ~/.local/bin
  (also neistra-entry.py on Windows) and undo the PATH edit only if unused.
  Keep data, external databases, backups and preferences. Remove replaceable
  versions only after checking for projects and recovery dependencies. A failed
  upgrade may leave the printed staging directory. Remove it only after repair
  succeeds and you verify that no active or backup pointer references it.
* Installing from a Git checkout registers that checkout. Keep it writable.
  Update manually with Git and preserve local changes. The next launch
  reconciles that source. For development use `neistra dev` or the usual
  `corepack pnpm dev` in a prepared checkout. These use Vite and separate ports.

See [publication instructions](STANDALONE_RELEASE.md). Shared hosting,
authentication, background services and automatic certificate renewal are
outside this release.
