# Issue [224](https://github.com/ManuelSe/Neistra/issues/224) — Calculate standalone ligand properties across metal coordination and covalent attachments

Authorized within agreed scope; not individually reviewed. Required by
[the #220 program](issue-220-working-chemistry.md). Its authorization, base,
branch, migration, rollback, verification, publication and cleanup contract
apply here. Prerequisites are recorded in the parent ledger.

## Accepted outcome and disposition

Construct a temporary standalone model of the designated ligand for property calculations, even when it is part of a larger connected complex.

All requested behavior below is essential. Regression evidence and documentation
support acceptance. Separate capabilities named below remain outside this delivery.

- Prefer explicit ligand membership, including multi-residue assignments. Use residue name and number with chain, insertion code and entry identity as boundary evidence for separate residues. Handle repeated names, numbering collisions and ambiguous boundaries without silently absorbing protein atoms.
- Ignore external metal coordination for standalone descriptors. Keep internal ligand chemistry and any deliberately included metal. Preserve the actual coordination for display, contacts and modeling.
- For true external covalent links, virtually sever the boundary and satisfy open valences with H where justified. Handle multiple attachment points, charge, stereo and non-single bonds explicitly. Identify the calculated species as a capped derivative. It can differ from the free precursor.
- Keep virtual caps outside the stored graph, selection, assignment, history, export and original bytes. Preserve a mapping back to real sites. Include boundary and cap decisions in calculation identity.
- Verify PN0–heme Fe, a cysteine adduct, ambiguous links, an internal metal complex, multi-residue and ordinary free ligands against independently constructed controls. Do not use capped models for bound-state interactions or force fields. Covalent adduct minimization remains #86.

## C4 — Candidate discovery, assignment, reconciliation, boundary classification and standalone model

Verify 6oim Cys A12 SG–MOV A303 C25, coordinated PN0, free controls and multiple cuts. Compare S-linked hydroxyethyl with ethanol after capping and two single cuts around ethylene with ethane. Test uncertain/non-single links, internal metal and numbering collisions.

Run these focused checks in the parent environment alongside new regressions
and applicable static checks.

```bash
.venv/bin/uv run pytest tests/scientific/{test_ligand_coordination,test_ligand_source_boundaries,test_ligand_instances}.py tests/integration/{test_ligand_designation,test_ligand_assignments}.py
```

Expected commit `feat(ligands): isolate designated ligands for calculations`. Revert dependent checkpoints first.

## Evidence

C0 at 711e1943 recorded the initial scope.

C4 after 10382389 implements D-294. The 6OIM adduct retains 41 real ligand
atoms and a cysteine link. Only the standalone derivative is capped at
C25. The source has no internal edges, so this case requires validated
template connectivity. Non-single, ambiguous or unproved cuts remain
unsupported. Intentional H removal in older projects can be indistinguishable
from missing input. Verify the reported assumptions when reopening them.

276 focused scientific and integration tests passed including attached
assignment, archive, downgrade, H intent, standalone and coordination.
The resolver change passed 307 focused web tests. C5 owns publication.

## Release

[Closed with verification](https://github.com/ManuelSe/Neistra/issues/224#issuecomment-7880065222)
in [v0.49.0](https://github.com/ManuelSe/Neistra/releases/tag/v0.49.0) through
[PR #228](https://github.com/ManuelSe/Neistra/pull/228).
Both 43-step runs passed. See the [integrated results](issue-220-working-chemistry.md#release-verification)
for compatibility and limitations.
