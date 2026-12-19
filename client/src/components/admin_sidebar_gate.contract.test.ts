import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dashboard_layout = readFileSync(
  fileURLToPath(new URL("./DashboardLayout.tsx", import.meta.url)),
  "utf8",
);

describe("Admin sidebar gate (login plan step 5, live walk Dec 7)", () => {
  it("renders the Admin Tools section only for an admin account", () => {
    expect(dashboard_layout).toMatch(
      /user\?\.role === "admin" && \(\s*<CollapsibleNavSection\s+section=\{adminSection\}/,
    );
  });

  it("has no Admin Tools section rendered outside the admin check", () => {
    const admin_section_renders = dashboard_layout.match(/section=\{adminSection\}/g) ?? [];
    expect(admin_section_renders).toHaveLength(1);
    expect(dashboard_layout).not.toMatch(/always visible for testing/);
  });
});
