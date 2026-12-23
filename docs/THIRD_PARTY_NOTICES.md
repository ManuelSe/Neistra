# Third-party notices

Neistra uses [Mol*](https://molstar.org/) 5.11.0 for molecular rendering and native
interaction behind the application viewer adapter. Copyright (c) 2017 - now,
Mol* contributors. Mol* is licensed under the MIT License.

The complete, unmodified copyright, permission and warranty notice is retained in
[the shipped Mol* license](../apps/web/public/licenses/molstar.txt). Vite copies
that file into the web distribution at `/licenses/molstar.txt`. Removing native
viewport branding does not remove this attribution or the license notice.

The pinned local pick-readback correction is documented in
[patch maintenance](../patches/README.md). This notice documents the dependency
affected by issue #96; other dependency license terms continue to apply.

The trajectory adapter uses the low-level XTC and DCD readers from
[MDAnalysis](https://www.mdanalysis.org/) 2.11.0. The Python environment
installs the unmodified distribution under LGPL-3.0-or-later. Its
[license and bundled component notices](https://github.com/MDAnalysis/mdanalysis/blob/release-2.11.0/package/LICENSE)
are included in the installed distribution's licenses directory.
