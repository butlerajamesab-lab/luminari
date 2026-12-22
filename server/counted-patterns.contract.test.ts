import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const url = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const read = (path: string) => readFileSync(url(path), "utf8");

const router = read("./routers/lighthouse/patterns.ts");
const panel = read("../client/src/components/lighthouse/PatternRegistryPanel.tsx");

describe("patterns counted from official records", () => {
  it("are read by admins only", () => {
    expect(router).toContain("counted: adminProcedure");
    expect(router).not.toMatch(/publicProcedure|protectedProcedure/);
  });

  it("carry a count beside a total and no score", () => {
    for (const source of [router, panel]) expect(source).not.toMatch(/confidence|pressure_index/i);
    expect(panel).toContain("place.counted.toLocaleString()} of {place.total.toLocaleString()");
  });

  it("show a place the source does not raise as not raised, never as zero", () => {
    expect(panel).toContain("place.counted === null");
    expect(panel).toContain("Not raised by the source");
  });

  it("retired the pattern runner that never started in production", () => {
    expect(read("./core/index.ts")).not.toMatch(/pipeline-runner/);
    for (const file of ["./pipeline-runner.ts", "./pattern-engine-simple.ts", "./sunam-gate-simple.ts"]) {
      expect(existsSync(url(file))).toBe(false);
    }
  });
});
