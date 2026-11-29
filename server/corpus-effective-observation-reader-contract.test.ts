import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("resource directory manifest observation readers", () => {
  for (const file of [
    "server/services/resource-directory-fresh-snapshot.ts",
    "server/services/resource-directory-current-corpus.ts",
    "server/services/resource-directory-fast-current.ts",
  ]) {
    it("uses the effective evidence timestamp and preserves the response field: " + file, () => {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("public.luminari_corpus_effective_observed_at_v1(artifact_key,observed_at) as observed_at");
      expect(source).not.toContain("storage_created_at,storage_updated_at,observed_at");
    });
  }
});
