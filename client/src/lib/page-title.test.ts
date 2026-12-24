import { expect, it } from "vitest";
import { REGISTERED_CLIENT_ROUTE_PATTERNS } from "@shared/client-route-registry";
import { page_title } from "./page-title";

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
