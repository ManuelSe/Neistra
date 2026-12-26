# Issue 329 — Qualify spatial regions, templates and atom-mapped pocket results

**Authorized within agreed scope; not individually reviewed** under the owner’s
plan-and-deliver request for ManuelSe/Neistra [290](https://github.com/ManuelSe/Neistra/issues/290) and all descendants.
Source [329](https://github.com/ManuelSe/Neistra/issues/329), open at intake on 2026-12-26. Base master `5b4689a6492d5cd8eadb7de7bb8362dea9c04903`.
Direct parent [Qualify reusable workspace capabilities against installed CADDForge workflows](issue-296-qualification.md). The [program contract](issue-290-caddforge-host.md)
governs delivery through release and closeout, exceptions, recovery and review.
No native blockers at intake.

## Essential outcome

GRAND and Inducia with template, pocket and atom mapping checks.

## Required verification

- [ ] Bind reusable spatial selections and templates through declared frames and atom identities. Verify through the shared Host API without tool-specific production branches. See #296 and #345.
- [ ] Distinguish query, template, receptor and ligand mapping roles. Block ambiguous maps before execution.
- [ ] Inspect representative and best complexes with associated pocket metadata. Test missing templates and selective incorporation.

## Checkpoints and evidence

- C0 records this plan in the program branch. Implement in `feat/issue-296-qualification`
  after reconciling its base with released prerequisites.
- Capability renderers, typed artifact bindings and scientific regression fixtures. Cover the listed outcomes in focused regression tests
  with the implementation. Commit as `feat(qualification): qualify spatial regions, templates and atom-mapped pocket results`
  or use `test` for qualification alone.
- Run `.venv/bin/uv run pytest -k tool_results` with the new cases and the applicable
  program workflow checks. Record exact cases, identities, failures and recovery.
  An empty filter supplies no evidence. Apply the full release gate to the unit.

Intake only. Implementation, validation, review, publication and closeout pending.
