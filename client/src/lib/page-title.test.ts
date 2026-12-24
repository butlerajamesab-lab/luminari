import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { REGISTERED_CLIENT_ROUTE_PATTERNS } from "@shared/client-route-registry";
import { page_title } from "./page-title";
import { RECOGNITION_ATLAS_GATE_PATH } from "./recognition-atlas-gate";
import { TWO_STEP_SIGN_IN_PATH } from "./two-step-sign-in";

it("names every registered page", () => {
  for (const pattern of REGISTERED_CLIENT_ROUTE_PATTERNS) {
    expect(page_title(pattern), pattern).toMatch(/^(Luminari|[A-Z][A-Za-z ]+ \| Luminari)$/);
  }
  expect(page_title("/find-help")).toBe("Find Help | Luminari");
  expect(page_title("/no-such-page")).toBe("Page not found | Luminari");
});

it("keeps what is in the address out of the title", () => {
  expect(page_title("/cases/33/control-room?note=my-words")).toBe("Control Room | Luminari");
  expect(page_title("/help/domestic-violence")).toBe("Help | Luminari");
  expect(page_title("/case/33")).toBe("Case | Luminari");
});

it("names every page whose address App.tsx builds from a constant", () => {
  const constants: Record<string, string> = { RECOGNITION_ATLAS_GATE_PATH, TWO_STEP_SIGN_IN_PATH };
  const app = readFileSync(resolve(process.cwd(), "client/src/App.tsx"), "utf8");
  const built = [...app.matchAll(/<Route\s[^>]*?path=\{([^}]*(?:\}[^}]*)?)\}\s+component=/g)].map(match => match[1]);
  expect(built).toHaveLength(app.match(/path=\{/g)!.length);
  for (const expression of built) {
    const path = expression.replace(/^`|`$/g, "").replace(/\$\{(\w+)\}|^(\w+)$/g, (_all, inside, alone) => constants[inside ?? alone] ?? "/unknown-constant");
    expect(page_title(path, { VITE_LIGHTHOUSE_TWO_STEP_SIGNIN: "true" }), expression).not.toContain("not found");
  }
});

it("names the two-step page only while its switch is on", () => {
  expect(page_title("/two-step-sign-in?redirect=%2Fcases", { VITE_LIGHTHOUSE_TWO_STEP_SIGNIN: "true" })).toBe("Two-Step Sign-In | Luminari");
  expect(page_title("/two-step-sign-in", {})).toBe("Page not found | Luminari");
});
