import { expect, it, vi } from "vitest";

vi.mock("@/lib/trpc", () => ({ trpc: {} }));

import { site_label } from "./FindHelp";

it.each([
  ["https://www.ecfr.gov/current/title-42/section-431.221", "42 CFR 431.221"],
  ["https://www.ecfr.gov/current/title-29/section-2560.503-1", "29 CFR 2560.503-1"],
  ["https://app.leg.wa.gov/rcw/default.aspx?cite=59.12.030", "RCW 59.12.030"],
  ["https://www.lsc.gov/about-lsc", "lsc.gov"],
])("names %s", (url, label) => expect(site_label(url)).toBe(label));
