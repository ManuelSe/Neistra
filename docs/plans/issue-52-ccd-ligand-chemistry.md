# Issue 52 — Qualify dictionary chemistry for observed ligand instances

## Authority and delivery unit

Authorized within agreed scope; not individually reviewed. The owner requested
[#52](https://github.com/ManuelSe/Neistra/issues/52) and
[#197](https://github.com/ManuelSe/Neistra/issues/197) and delegated grouping.
The same chemistry evidence is required for both. The
[#197 delivery plan](issue-197-qualified-ligand-chemistry.md) governs their
shared branch, base, fixture manifest, C0–C3 checkpoints and full release.

## Method and acceptance

1. **Reference data.** Package a reproducibly filtered, broadly usable subset
   of a pinned offline wwPDB catalog. Use chemistry/format admission criteria
   rather than fixture accessions or a component-name allowlist. Retain the
   upstream compressed file identity, dictionary revisions, compiler policy
   and released index hash. Provide bounded per-component lookup, and handle
   catalog omissions and unsupported components explicitly. Do not depend on
   a remote lookup for analysis or rendering. The official source snapshot
   retrieved during intake has a last-modified date of 2026-12-05, length
   121,456,627 bytes, and SHA-256
   `157c746c966139b6458e2679e81a56e1e128f6dbdc247a4280bc328fcbc50238`.
   The release qualification archive retains these exact source bytes for
   rebuilding with `tools/build_ccd_catalog.py` after the upstream link rotates.
   [Source archive](https://files.rcsb.org/pub/pdb/data/monomers/components.cif.gz)
2. **Map one observed instance.** Use preserved source and canonical member
   identity, model/alternate state, and named element/graph evidence. Require
   complete unambiguous mapping for the claimed representation. Explicit
   current/source chemistry wins, while conflicting edits, ambiguous H
   attachment, unqualified isotope/alternate state, unresolved crossings and
   unsupported stereochemistry withhold the affected assignment. Accept
   supported atom-name aliases only with independent exact mapping evidence.
3. **Keep distinct qualifications.** Observed atom inventory, compatible
   reference chemistry and in-pocket site roles have separate evidentiary
   requirements. Complete reference descriptors can describe a named model
   without claiming bound charge. For direct H bonds require supplied attached
   H, compatible donor/acceptor roles and existing local exclusion/geometry
   rules. Verified coordination restricts unsupported roles locally. Unknown
   charge, covalent modification and incomplete H can still prevent ionic or
   polar assignment. No synthesized H positions or molecular writes.
4. **Prove the result.** Verify unchanged exact original digests, identities,
   coordinates, typed link ownership, read-only archive semantics and offline
   operation. Cover the prepared PN0 positives, identical molecular rules on
   unrelated compounds, partial and negative dictionary cases, conflicts after
   molecular edits, retained charged explicit formats and cache invalidation.
   Record independent geometry and provenance for each fixture in its role.

The application uses a disposable derived interpretation. Durable chemistry,
automatic protonation and generalized metal/force-field preparation remain
outside this unit. Existing designation and drawing behavior remains reachable
when descriptor or contact evidence is incomplete.

## Release

Shipped with #197 in [PR #198](https://github.com/ManuelSe/Neistra/pull/198) and
[v0.44.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.44.0). The
[joint qualification record](issue-197-qualified-ligand-chemistry.md) covers
both exact commits, the public regression set, and the archived catalog source.
