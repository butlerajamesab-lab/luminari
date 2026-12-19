import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relative_path: string): string {
  return readFileSync(fileURLToPath(new URL(relative_path, import.meta.url)), "utf8");
}

const conduit_panels = read("./ConduitPanels.tsx");
const conduit_router = read("../../../server/routers/conduit-router.ts");
const mission_control = read("../pages/MissionControl.tsx");
const pattern_panel = read("./lighthouse/PatternRegistryPanel.tsx");
const trend_panel = read("./lighthouse/TrendPressurePanel.tsx");

describe("Mission Control tab crash contract (live walk, Dec 7 and Dec 19)", () => {
  it("Ext. Collaboration uses the imported useState, not an unimported React global", () => {
    expect(mission_control).not.toMatch(/React\.useState/);
    expect(mission_control).toMatch(/^import \{[^}]*\buseState\b[^}]*\} from "react";/m);
  });

  it("Metadata Health and Pipeline Integrity read the keys the conduit router returns", () => {
    for (const key of [
      "by_category",
      "orphan_fields",
      "unknown_tables",
      "unknown_table_names",
      "recent_runs",
      "format_distribution",
      "total_alpha_exports",
      "all_passed",
      "failed_rules",
      "snapshot_id",
    ]) {
      expect(conduit_router).toContain(`${key}:`);
      expect(conduit_panels).toContain(`.${key}`);
    }
    for (const stale_key of [
      "byCategory",
      "orphanFields",
      "unknownTables",
      "unknownTableNames",
      "recentRuns",
      "formatDistribution",
      "totalAlphaExports",
      "backboneCounts",
      "readySnapshots",
      "allPassed",
      "failedRules",
      "snapshotId",
      "boundRuns",
      "caseId",
      "successRuns",
    ]) {
      expect(conduit_panels).not.toContain(`.${stale_key}`);
    }
    for (const key of ["backbone_counts", "ready_snapshots"]) {
      expect(conduit_router).toContain(key);
      expect(conduit_panels).toContain(`data.${key}`);
    }
  });

  it("LH Patterns and LH Trends show no confidence score", () => {
    for (const source of [pattern_panel, trend_panel]) {
      expect(source).not.toMatch(/avgConfidence/);
      expect(source).not.toMatch(/confidence_score \* 100/);
      expect(source).not.toMatch(/>confidence</);
    }
  });
});
