import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";

vi.mock("@/lib/trpc", () => ({ trpc: {} }));

import type { CaseFootholdData } from "@shared/find-help";
import { CaseFootholdView } from "./CaseFoothold";

const render = (data: CaseFootholdData) =>
  renderToStaticMarkup(<Router ssrPath="/guide/1"><CaseFootholdView {...data} /></Router>);

describe("start here", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 23, 12)); });
  afterEach(() => { vi.useRealTimers(); });

  it("shows the tenant's date and the way to who to call", () => {
    const markup = render({
      dates: [{ description: "The date you said you have to act by", date: "2026-12-29" }],
      find_help_path: "/find-help?problem=housing_violation&state=WA",
      found_in: "eviction",
    });
    expect(markup).toContain("Tuesday, December 29, 2026");
    expect(markup).toContain("6 days left");
    expect(markup).toContain('href="/find-help?problem=housing_violation&amp;state=WA"');
  });

  it("says so when the date has passed", () => {
    expect(render({ dates: [{ description: "Date", date: "2026-12-20" }], find_help_path: "/find-help", found_in: null })).toContain("This date has passed");
  });

  it("still shows a way to help when nothing was read", () => {
    const markup = render({ dates: [], find_help_path: "/find-help", found_in: null });
    expect(markup).toContain('href="/find-help"');
    expect(markup).toContain("Pick your problem and your state");
  });
});
