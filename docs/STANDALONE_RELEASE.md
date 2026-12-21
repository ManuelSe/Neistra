# Publishing the standalone application

The first supported stable version is 0.51.0. Keep the three qualification
assets and add a separate `neistra-vVERSION-application.zip` on every release.
Keep historical releases unchanged. This procedure supplements the full
candidate and exact merged master gates.

## Build and inspect

Use Python 3.12 at the repository root. Set `MERGE_SHA` to the full verified
merge commit and `OUT` to a fresh directory outside the checkout.

```sh
python3.12 -m launcher.payload "$MERGE_SHA" "$OUT"
sha256sum "$OUT"/*-application.zip
```

This writes a local archive only. The builder reads Git blobs at that commit,
includes the installer, launcher, Python and frontend sources, migrations,
scientific resources, manifests, patches, locks and notices, and generates
`release.json` with the version and commit. It excludes checkout state, test
harnesses, qualification files and installed dependencies. Review the archive
inventory for sensitive files and verify a clean install from that archive
before publication. When adding runtime resources, update the source allowlist
and verify that older launchers accept every new path. A format change may
require a preparatory launcher release.

## Publish and verify

After the exact merged commit passes the release gate, verify the annotated
`vVERSION` tag targets that commit. Include the ZIP with the other assets before
publishing the stable GitHub Release. Check that GitHub shows a SHA-256 digest
matching the local file. Stop on a conflicting tag or existing asset. Never
replace a published file in place.

From an isolated user environment, set `VERSION` without the leading v. Run
the following check using a new destination. Compare the resulting ID to the
verified merge, inspect the release notes and exercise the public installer,
startup and update check. Record the URL, size, hash and observed behavior.

```sh
export VERSION MERGE_SHA OUT
python3.12 - <<'PY'
import os
from pathlib import Path
from launcher.payload import discover, extract

release = discover(os.environ["VERSION"])
assert release == discover(None)
assert release.commit == os.environ["MERGE_SHA"]
extract(release, Path(os.environ["OUT"]) / "public-readback")
print(release.url, release.size, release.digest, release.commit)
PY
```

## Trust and limits

Discovery trusts GitHub over verified HTTPS and the maintainers of
`ManuelSe/Neistra`. It checks the published stable release, annotated tag,
commit, official asset URL, size and external GitHub SHA-256. The launcher
checks the application metadata against that tag and validates archive paths,
file types, collisions, counts and sizes before installation. Limits are
128 MiB compressed, 256 MiB expanded and 5,000 files. These checks detect
corruption and mismatched downloads. A compromised publishing account could
publish malicious application code. There is no independent publisher signature.
For first installation, verify the downloaded application ZIP against the
digest on the official release before running either installer.
