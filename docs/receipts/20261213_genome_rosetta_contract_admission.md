# Genome contract admission: proposal receipt (2026-12-13)

This was asked for in the Dec 13 work order (Alexander via Luminar): replace the equality pin in Genome admission with contract verification against the layer and handoff contracts, so the Genome reads any engine generation that fulfills the contract. It builds on the held 2026-11-23 certification receipt design, `server/civic-genome-rosetta-v12-admission.ts`, `server/civic-genome-rosetta-independent-certification.ts`, and the run-scoped Docket admission (`20261213100125`).

## Locks found (live, 2026-12-13)
1. The generation target pin (ordered-035), checked by equality in the assembly and upgrade guards.
2. The code quarantine (`civic-genome-rosetta-publication-quarantine.ts`), which always throws.
3. The retired handoff: legacy assembly reads Rosetta endpoints that now answer 410.
4. The SQL quarantine (2026-10-15): unconditional refusal triggers on trait, assembly run, source binding and structural representation, plus receipt blocks on bill and bill version. Its own header calls for "a separate reentry migration" backed by attested source, run, manifest and output proof.

## Design
- Proof: a row in `civic_genome_rosetta_certification_receipt` (used as stored, even if the existing reader wrote it) plus a row in `civic_genome_rosetta_contract_binding_v1`, which carries the exact certified output text (re-hashed on insert to the receipt output sha). Each trait must restate one certified unit exactly (unit, layer, text, sha256, document). The pinned print must still be the current Docket text leaf. The receipt is, which is append-only. It is a Lighthouse recomputation of the selected Rosetta output from the exact source bytes. It has to name an accepted layer contract and handoff contract in `civic_genome_rosetta_accepted_contract_v1`, also append-only. That table is seeded with the active `rosetta-layer-contract-v1` (H, W, A, O, D) only.
- `civic_genome_rosetta_contract_admitted_v1` is true only when the receipt matches the source hash, ruleset, ruleset sha and output sha. The receipt must record no hold and no failure, and the bill must be in an open run-scoped admission.
- Three trigger bodies change. They now let through only a proved assembly-run insert, a proved scoreless trait insert, and the proved bill-version link. Every other quarantined write stays refused.
- No scores: `confidence_score` becomes nullable, and contract traits leave it NULL (Alexander: fact or not; if it isn't a fact it isn't put in). Units on layers outside the accepted contract (today R) get no trait, and are listed with a reason in `coverage_json.held_units`.
- No re-pin. The 035 pin stays, but it is no longer the only way in.

## Evidence
- A dry run on Lighthouse in a rolled-back transaction. An unproved scoreless trait insert was refused (55000). An unproved assembly insert was refused (22000).
- `server/civic-genome/contract-assembly.test.ts` has 5 tests on real data: AK HB 238, decomposed by ordered-045, with the text sha256 asserted.

## Apply and undo
Applying is a live Genome write, and it is reported before it is made. Apply `supabase/proposals/20261213_genome_rosetta_contract_admission.proposal.sql`, then record it as a migration, following the pattern of #959. Undo with `supabase/proposals/20261213_genome_rosetta_contract_admission.rollback.sql`, which restores the exact trigger bodies and keeps receipts and results. Then run `npx tsx scripts/genome-contract-assembly.ts rosetta-100-2026-12-12` on the Lighthouse server.
