# Issue 210 — Lines and complete residue inspection

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #210](https://github.com/ManuelSe/Neistra/issues/210) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## A2 — Essential outcome and acceptance

Prerequisite — #203.

Change fresh import defaults in viewer state for every structure type. Render Lines with all available bonds and visible isolated atoms, including waters, ions, hydrogens and cofactors. Preserve alternative styles, saved views and scenes. Expand by adjustable inclusive 5 Å with Complete residues selected, retain seeds and include the rest of each matching residue beyond the cutoff. Explain included scope.

Extend passive hover and selected outlines using current eligible canonical atoms and internal bonds in residue mode. Show side chains on cartoon, honor visibility and isolation, exclude unrelated bonds and stale geometry, clear without styling changes. Test both complete inputs, standalone protein, small molecule, solvent and singleton ions, exact cutoff, nearby excluded entry, Lines and cartoon, style changes, reload and large viewer responsiveness. General marker redesign remains with #171.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/integration/test_viewer_state.py tests/integration/test_selection_visibility.py
corepack pnpm --dir apps/web test -- selection-expansion residue-outlines viewer-adapter
corepack pnpm exec playwright test tests/e2e/cartoon-residue-outlines.spec.ts tests/e2e/viewer-hover.spec.ts tests/e2e/selection-tools-operations.spec.ts
```

Expected commit — `feat(viewer): show all imported atoms and preview residue bonds`.

## Progress

C0 planned against `1f177d06`. Implementation and verification pending.

The A2 implementation keeps historical replay and migration defaults intact
under D-279 and applies Lines to fresh imports including job results.
A real pointer test exposed hard-to-pick ethanol atom points at bond width.
The highest automatic detail tier uses wider atom points on the same native
layers. The full structure determines the tier so local styling and isolation
cannot change it. Singleton crosses remain enabled. Both native rendering
paths include inter-unit bonds. The selection and hover overlays have one
atom batch and at most one internal-bond batch each.

Focused validation included 69 API, migration, job and display tests, 49
expansion and selection workflow tests and 39 viewer tests. The synthetic
30,000-atom case emitted 20,000 eligible bonds. It measures construction
and cleanup separately from browser latency. Desktop and mobile checks
cover 1FJS insertion codes, 2REG chains, isolated zinc, water, bonded residues,
component visibility, reload and removal of transient geometry. The styling
tests explicitly select their original Cartoon and ball-and-stick displays
after checking Lines. Existing pixel thresholds remain in force.

A serial Chromium run using software rendering checked the complete
development viewer on 1STP, private A and B and 1AON. Each input had
six trusted pointer picks per style, one cold and five warm. All 48
preserved native molecular objects, matched internal bond and atom
geometry and issued no network requests during picking. Reopen retained
settings and exclusion removed geometry. With the sampled residues, A expanded
154 nearby atoms to 312 and B expanded 125 to 213. Both matched an
independent complete-residue calculation at 5 Å.

| Input | Drawn atoms | Drawn bonds | Warm Lines click (ms) | Warm Cartoon click (ms) |
| --- | ---: | ---: | ---: | ---: |
| 1STP | 1,001 | 940 | 325 | 404 |
| A | 9,815 | 9,893 | 682 | 1,068 |
| B | 9,830 | 9,925 | 585 | 1,068 |
| 1AON | 58,870 | 59,114 | 1,245 | 2,927 |

Times are medians from mouse release to the first animation frame after
drawing the exact selection. On 1AON initial display took 11.75 seconds.
Warm hover reached a frame in 84 ms for Lines and 83 ms for Cartoon.
Clicks can stall the interface on this host. These are portable
observations under D-148. No reference timing claim is made.

A separate diagnostic instrumented the served native picker on 1AON.
Four synchronous WebGL pixel reads per click accounted for 936 of 937 ms
to canonical selection in Lines and 2,963 of 2,964 ms in Cartoon (warm
medians). Application click handlers took less than 1 ms. Keep fresh
hit testing for correctness. These observations do not isolate a change
from the prior release or predict accelerated GPU performance.

The interim review also caught a fully transparent atomic override that
Cartoon coverage could reveal. Lines and Cartoon outline tests failed
before correction and passed after sharing the explicit zero-opacity
mask with atom labels. A nonzero opacity still permits the same edges.

Candidate `9b215942` passed the first 15 release steps including 5,852
backend and 3,933 web tests. Browser qualification stopped on an empty
pick of a restored hydrogen. At the highest detail tier, increase atom
points and isolated crosses from 6 to 8 pixels, retaining 2-pixel bonds.
Both profiles passed the same hydrogen test. Of 88 additional browser
cases, 81 passed and five were profile exclusions. Two mobile tests hit
expanded controls over the target pixels. Both now collapse tools before
picking. The same residue, bond and range assertions passed on both
profiles. All 14 geometry and outline tests and focused lint passed.

Candidate `356eb9a7` passed 15 release steps and 365 desktop cases before
the hover test failed to resolve atom 9 within four CSS pixels. Frame
the configured ball-and-stick scene after reload with hydrogen visibility
applied. The original radius and atom identities passed in isolation and
among 54 viewer passes with six profile skips. Additional mobile diagnostics
passed 69 cases with 12 profile skips and two failures. Wait for full
dialog opacity before scanning contrast. Use a more oblique test camera at
the same distance to separate projected interactions in the combined
scene. Keep all six kinds, both themes, exact endpoints and pixel thresholds.
Three applicable focused cases passed across profiles with one desktop skip.
These diagnostic passes do not qualify the release.

Candidate `95d39158` passed the first 15 steps and 263 desktop cases.
The residue hierarchy fixture then failed to resolve atom 6 after
inheriting an oblique camera. Fitting retains orientation. Initialize
the two authored planar residue fixtures face-on through the session
camera before capturing invariants. The combined oblique interaction,
hierarchy and hover run passed all seven applicable cases with the
existing mobile hover skip. The pick radius and identity checks remain
unchanged.

Candidate `c68e8d84` passed 408 desktop and 306 mobile cases before
mobile compact selection missed the three-atom Lines fixture. The saved
orthographic fit placed its atoms between fixed fractional grid samples.
Use the current projection and exact native raster identity for the
central carbon. Require one trusted touchscreen tap to select the whole
structure, then verify empty clearing and durable project equality.
Three isolated repetitions passed, as did all five mobile cases in
sequence through gestures, surface remounts and compact selection.

## Delivered in v0.46.0

[Verified closeout for #210](https://github.com/ManuelSe/Neistra/issues/210#issuecomment-7818221212) ·
[Unit A release evidence](issue-202-workspace-ligands.md#unit-a-release-evidence)
