# Issue 208 — Supported protein–cofactor contacts

Authorized within agreed scope; not individually reviewed

[ManuelSe/Neistra #208](https://github.com/ManuelSe/Neistra/issues/208) is required under
[the #202 program](issue-202-workspace-ligands.md). Its owner invocation,
exceptions, comparison base, branch, release, compatibility, rollback,
review and publication gates apply to this checkpoint.

## C3 — Essential outcome and acceptance

Prerequisite — #203, #205, #206, #210.

Use the shared interpretation for supported donors, acceptors and applicable groups. Preserve covalent exclusions and local uncertainty. Test the parent Ser89 contact in both complete inputs before filtering and with hydrogen bonds enabled on fresh imports. Apply existing qualified pair clash exemption independently of marker toggles. No residue-specific exceptions or historical clash targets.

Inspect exact identities, geometry, type and rendered receipts. Distinguish unavailable chemistry, filtered contacts and no detections. Preserve choices, active binding site versus explicit capture, visibility, scope and inclusion. Exercise switching, edits, true clashes, poor angles, uncertain sites and other independently supported contacts. Finish with parent integration.

## Focused evidence

Run in the isolated parent environment alongside new regression tests.
Update affected workflow documentation and record limitations before release.

```bash
.venv/bin/uv run pytest tests/scientific/test_interaction_qualification.py tests/integration/test_interactions.py
corepack pnpm --dir apps/web test -- interaction-target interaction-inspection
corepack pnpm exec playwright test tests/e2e/interaction-inspection.spec.ts tests/e2e/interactions-lifecycle.spec.ts tests/e2e/qualified-ligand-chemistry.spec.ts
```

Expected commit — `fix(interactions): use qualified cofactor chemistry for contacts`.

## Progress

C3 applies D-291 to the C1 model. Both inputs reproduced all four planned
contacts, including the Ser89 hydrogen bond at 1.513 Å and 177.08°.
Desktop and mobile checks confirmed exact installed identities with H bonds
on and their removal with H bonds off. Both clash exemptions held. Controls
include poor geometry and uncertain sites. The combined workflow initially
required manual recovery from a revision conflict. With one bounded retry,
all four combined cases passed without intervention.

Delivered in [v0.48.0](issue-202-workspace-ligands.md#unit-c-release-evidence)
via [PR #218](https://github.com/ManuelSe/Neistra/pull/218) at `7806a60d`.
[Verified closure](https://github.com/ManuelSe/Neistra/issues/208#issuecomment-7862198051).
