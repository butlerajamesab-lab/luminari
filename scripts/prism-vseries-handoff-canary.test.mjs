import { test, expect } from "vitest";
import { cohortInputs, report } from "./prism-vseries-handoff-canary.mjs";

const target = {
  "ruleset_version": "opaque-release-a",
  "ruleset_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "read_contract_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "platform_identity": {
    "contract": "rosetta-rule-runtime-target-v1",
    "identity_valid": true,
    "engine_identity_valid": true,
    "read_identity_valid": true,
    "read_contract_configured": true,
    "ruleset_version": "opaque-release-a",
    "ruleset_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "installed_ruleset_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "read_contract_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "installed_read_contract_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  },
  "recent_results": [
    {
      "source_content_id": "00000000-0000-4000-8000-000000000001",
      "source_key": "text:1:2",
      "source_document_id": 3,
      "source_identity_hash": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
      "source_content_hash": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      "stored_content_hash": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      "ruleset_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "outcome": "decomposed",
      "actual_units": 1,
      "unit_count": 1,
      "section_count": 1,
      "deletion_marked_units": 1,
      "layer_counts": {
        "H": 1
      }
    }
  ]
};
const counts = {"generation_bindings":1,"assemblies":1,"prism_jobs":1,"prism_runs":1,"prism_bindings":1};
const cohort = [{"version_count":1,"generation_binding_count":1,"assembly_count":1,"prism_run_count":1,"prism_binding_count":1}];

test("exact source metadata is required before cohort lookup", () => {
  expect(cohortInputs(target)).toHaveLength(1);
  expect(cohortInputs({...target,recent_results:[{...target.recent_results[0],stored_content_hash:"0".repeat(64)}]})).toHaveLength(0);
});
test("global counts and even matching cohort metadata never certify execution", () => {
  expect(report(target,counts,cohort).status).toBe("HANDOFF_UNVERIFIED");
  expect(report(target,counts,cohort).blockers).toContain("EXACT_EXECUTION_OUTPUT_DIGEST_PROOF_REQUIRED");
  expect(report(target,counts,[]).blockers).toContain("COHORT_SOURCE_IDENTITY_INCOMPLETE");
  expect(report(target,counts,[{...cohort[0],version_count:2}]).blockers).toContain("COHORT_VERSION_CARDINALITY_MISMATCH");
  expect(report(target,counts,[{...cohort[0],generation_binding_count:0}]).blockers).toContain("COHORT_GENERATION_BINDING_MISSING_OR_AMBIGUOUS");
});
test("mismatched reader fingerprint and unexercised deletion remain blockers", () => {
  expect(report({...target,platform_identity:{...target.platform_identity,installed_read_contract_sha256:"f".repeat(64)}},counts,cohort).blockers).toContain("ROSETTA_PLATFORM_IDENTITY_UNATTESTED");
  expect(report({...target,recent_results:[{...target.recent_results[0],deletion_marked_units:0}]},counts,cohort).blockers).toContain("ROSETTA_DELETION_READER_UNEXERCISED");
});
test("opaque producer identities follow the platform selection", () => {
  const swapped={...target,ruleset_version:"another-compatible-release",platform_identity:{...target.platform_identity,ruleset_version:"another-compatible-release"}};
  expect(cohortInputs(swapped)[0].ruleset_version).toBe("another-compatible-release");
  expect(report(swapped,counts,cohort).blockers).not.toContain("ROSETTA_PLATFORM_IDENTITY_UNATTESTED");
  expect(report(swapped,counts,cohort).status).toBe("HANDOFF_UNVERIFIED");
});
