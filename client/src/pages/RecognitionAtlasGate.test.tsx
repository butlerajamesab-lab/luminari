import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type query_state = { data?: unknown; isLoading: boolean; error: unknown; refetch: () => void };

const state = vi.hoisted(() => ({
  user: null as { role: string } | null,
  nation_key: undefined as string | undefined,
  page: {} as query_state,
  nations: {} as query_state,
  page_reads: vi.fn(),
  nation_reads: vi.fn(),
}));

vi.mock("wouter", () => ({
  useRoute: () => [true, { nation_key: state.nation_key }],
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, loading: false }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    tribal_council_gate: {
      admin: {
        page: { useQuery: (input: unknown) => { state.page_reads(input); return state.page; } },
        nations: { useQuery: () => { state.nation_reads(); return state.nations; } },
      },
    },
  },
}));

import RecognitionAtlasGate from "./RecognitionAtlasGate";
import { group_gate_fields, recognition_atlas_gate_nation_path, safe_citation_url } from "@/lib/recognition-atlas-gate";

const render = () => renderToStaticMarkup(<RecognitionAtlasGate />);
const idle: query_state = { isLoading: false, error: null, refetch: () => undefined };
const section = (section_key: string, display_order: number, removed_by_council = false) => ({
  section_key, title: section_key, display_order, removed_by_council,
  lock_status: "locked_pending_tribe_review", public_display_permitted: false,
});
// A federal public-record line (Office of Federal Acknowledgment petitioner
// list). A nation's own words stay out of this public repository.
const words = "Letter of Intent to Petition 07/23/1979";
const field = (section_key: string, source_posture = "verbatim_tribal_source") => ({
  field_id: `${section_key}-1`, section_key, field_key: "line", value_text: words, language_tag: null,
  source_posture, citation_url: "https://chinooknation.org/", citation_title: "Home", display_order: 1,
  field_state: "pending_review",
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  state.user = { role: "admin" };
  // As wouter reports it for the links this page makes.
  state.nation_key = "self%3Achinook";
  state.page = { ...idle };
  state.nations = { ...idle };
});

describe("council review sets", () => {
  it("asks the server for nothing unless the person is an admin", () => {
    for (const user of [null, { role: "user" }]) {
      state.user = user;
      state.page = { ...idle, data: { layout: {}, sections: [], fields: [] } };
      expect(render()).toContain("stay closed");
    }
    expect(state.page_reads).not.toHaveBeenCalled();
    expect(state.nation_reads).not.toHaveBeenCalled();
  });

  it("sends an admin without a second factor to two-step sign-in and back", () => {
    vi.stubEnv("VITE_LIGHTHOUSE_TWO_STEP_SIGNIN", "true");
    state.page = { ...idle, error: { data: { code: "FORBIDDEN" } } };
    expect(render()).toContain("/two-step-sign-in?redirect=%2Frecognition-atlas%2Fcouncil-review%2Fself%253Achinook");
  });

  it("asks the server for the nation by its real key", () => {
    render();
    expect(state.page_reads).toHaveBeenCalledWith({ nation_key: "self:chinook" });
  });

  it("does not link to the sign-in page while it is turned off", () => {
    vi.stubEnv("VITE_LIGHTHOUSE_TWO_STEP_SIGNIN", "false");
    state.page = { ...idle, error: { data: { code: "FORBIDDEN" } } };
    const html = render();
    expect(html).not.toContain("/two-step-sign-in");
    expect(html).toContain("not turned on");
  });

  it("does not call an ordinary failure a sign-in problem", () => {
    state.page = { ...idle, error: { data: { code: "INTERNAL_SERVER_ERROR" } } };
    expect(render()).toContain("Try again");
  });

  it("shows the words exactly, their source, and that no council approved them", () => {
    state.page = { ...idle, data: {
      layout: { nation_key: "self:chinook", nation_name: "Chinook Indian Nation", display_name: null, website_url: "https://chinooknation.org/" },
      sections: [section("ally_call", 2), section("identity_core", 1), section("lawsuit_record", 3, true)],
      fields: [field("ally_call"), field("identity_core", "structured_extraction_from_public_record")],
    } };
    const html = render();
    expect(html.split(words)).toHaveLength(3);
    expect(html).toContain('href="https://chinooknation.org/"');
    expect(html).toContain("Waiting for the council&#x27;s review.");
    expect(html).toContain("Public record, not the nation&#x27;s words.");
    expect(html).toContain("has not approved it");
    expect(html.indexOf("identity_core")).toBeLessThan(html.indexOf("ally_call"));
    expect(html).not.toContain("lawsuit_record");
  });

  it("lists every nation with a set", () => {
    state.nation_key = undefined;
    state.nations = { ...idle, data: [{ nation_key: "ofa:11", nation_name: "Steilacoom Tribe", field_count: "110", public_sections: "0" }] };
    const html = render();
    expect(html).toContain('href="/recognition-atlas/council-review/ofa%3A11"');
    expect(html).toContain("110 passages, nothing public");
  });
});

describe("gate helpers", () => {
  it("links only web addresses", () => {
    expect(safe_citation_url("javascript:alert(1)")).toBeNull();
    expect(safe_citation_url("https://chinooknation.org/")).toBe("https://chinooknation.org/");
  });
  it("keeps a removed section's fields out", () => {
    expect(group_gate_fields([section("identity_core", 1, true)], [field("identity_core")])).toEqual([]);
  });
  it("escapes the key in the address", () => {
    expect(recognition_atlas_gate_nation_path("self:chinook")).toBe("/recognition-atlas/council-review/self%3Achinook");
  });
});
