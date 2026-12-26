import { expect, it, vi } from "vitest";

vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({}) }));
vi.mock("@/contexts/CaseContext", () => ({ useCase: () => ({}) }));

import { way_back } from "./way-back";

it("names the way back for what it opens", () => {
  expect(way_back(true, [{ id: 33 }])).toEqual({ label: "Control Room", href: "/cases/33/control-room" });
  expect(way_back(true, [{ id: 33 }, { id: 34 }])).toEqual({ label: "My cases", href: "/cases" });
  expect(way_back(true, [])).toEqual({ label: "My cases", href: "/cases" });
  expect(way_back(true, undefined)).toEqual({ label: "My cases", href: "/cases" });
});

it("takes a visitor through signing in, and on to their cases", () => {
  expect(way_back(false, undefined)).toEqual({ label: "My cases", href: "/login?interactive=1&redirect=%2Fcases" });
});
