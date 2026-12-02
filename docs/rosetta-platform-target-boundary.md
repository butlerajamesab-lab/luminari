# Rosetta platform target boundary — candidate 2026-12-01

## Contract and responsibility

Civic Genome calls Rosetta's platform, not an engine or ruleset-specific endpoint. Rosetta selects and executes its producer. Producer identity and hashes returned by Rosetta are opaque evidence, not downstream routing configuration. A change in producer does not require a new Civic Genome client. The selected runtime is **not** independently admitted merely because it is selected or its fingerprint matches.

Retrieved production Rosetta public function `public.rosetta_current_target_v1()` returned one row with contract `rosetta-rule-runtime-target-v1`, selection timestamp, all three validity flags, configured reader flag, selected and installed ruleset SHA-256, and selected and installed read-contract SHA-256. This is the existing platform authority, not a new endpoint. The candidate client reads that public RPC, validates cardinality, contract and both pairs of fingerprints, refuses redirects, uses a bounded timeout, and has no alternate engine-specific route.

## Changes in this packet

- Shared platform current-target client used by the existing version-admission driver.
- Replace the quarantined target sync's obsolete, engine-specific proposal RPC and hard-coded source bill witness with a read-only platform observation. An observation is explicitly labeled observation_only, and does not modify the admitted target or any queues.
- Keep the independent admitted-target comparison and all quarantine/guard behavior intact. There is no new automatic admission or publication path. No schema migration or environment switch is included.
- Test opaque producer changes using the same endpoint, unknown contract, missing/ambiguous rows, installed/read hash mismatches, missing validity flags, unavailable endpoint and no database writes.

## Not completed in this packet

The currently admitted target is separate from the platform observation. A stale or absent admission still stands down. The source-bound current-result path still contains a historical engine-named admission module and certification route; it and the assembly adapter require a separately implemented neutral platform contract, not a rename or a fallback. The proposed historical SQL observer remains archival; it is not an executable migration. Do not install or call it.

Before enabling release admission: establish an immutable Rosetta platform release/capability receipt, source-bound canonical output contract with deletion-aware evidence, independent certification including exact official print/source identity and exact output/reader hashes, transactional admission and supersession rules, and compatible assembly and Prism receipt return. Test two distinct compatible producers and a refused incompatible or unverified producer using the same interface, without downstream engine configuration. Historical receipts remain unchanged. Do not infer canonical layer certification from structural observations.

No production database, deployment, worker flag, or admitted target was changed. The live SQL read verifies the public RPC payload shape, not the credentialed HTTP client or end-to-end handoff. The new tests require CI and independent review; production gate remains closed.
