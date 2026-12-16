import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("dotenv/config", () => ({}));

import {
  GPO_BILLS_XML_PACKAGES,
  gpo_bills_xml_url,
  record_gpo_bills_xml,
  type gpo_observation_dependencies,
} from "./gpo-bills-xml-observation";
import { select_packages } from "./gpo-bills-xml-observation-cli";

// Real file: official GPO XML of S. 1353 RS, fetched 2026-12-16 (2,885 bytes).
const S1353_XML = new Uint8Array(
  readFileSync(new URL("./__fixtures__/BILLS-119s1353rs.xml", import.meta.url)),
);
const S1353 = GPO_BILLS_XML_PACKAGES.find(entry => entry.package_id === "119s1353rs")!;

function deps(bytes: Uint8Array) {
  const recorded: Parameters<gpo_observation_dependencies["record"]>[0][] = [];
  const dependencies: gpo_observation_dependencies = {
    fetch_bytes: async () => bytes,
    record: async input => {
      recorded.push(input);
      return { source_observation_id: "obs-1", replayed: false };
    },
    now: () => new Date("2026-12-16T19:00:00Z"),
  };
  return { dependencies, recorded };
}

describe("pinned GPO packages", () => {
  it("pins 106 packages, each to one Rosetta print with a sha256", () => {
    expect(GPO_BILLS_XML_PACKAGES).toHaveLength(106);
    expect(new Set(GPO_BILLS_XML_PACKAGES.map(entry => entry.package_id)).size).toBe(106);
    expect(new Set(GPO_BILLS_XML_PACKAGES.map(entry => entry.source_document_id)).size).toBe(106);
    for (const entry of GPO_BILLS_XML_PACKAGES) expect(entry.byte_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(S1353.source_document_id).toBe(98747);
  });

  it("builds the official govinfo URL", () => {
    expect(gpo_bills_xml_url("119s1353rs"))
      .toBe("https://www.govinfo.gov/content/pkg/BILLS-119s1353rs/xml/BILLS-119s1353rs.xml");
    expect(() => gpo_bills_xml_url("../x")).toThrow("gpo_package_id_invalid");
  });

  it("selects named packages and refuses unknown ones", () => {
    expect(select_packages([])).toHaveLength(106);
    expect(select_packages(["--packages", "119s1353rs"]).map(entry => entry.package_id)).toEqual(["119s1353rs"]);
    expect(() => select_packages(["--packages", "119s9999rs"])).toThrow("unknown or missing --packages");
  });
});

describe("record_gpo_bills_xml", () => {
  it("dry run checks the bytes against the pinned hash and writes nothing", async () => {
    const { dependencies, recorded } = deps(S1353_XML);
    const result = await record_gpo_bills_xml(S1353, { write: false }, dependencies);
    expect(result.outcome).toBe("would_record");
    expect(result.byte_sha256).toBe(S1353.byte_sha256);
    expect(recorded).toHaveLength(0);
  });

  it("records the exact text of the pinned file", async () => {
    const { dependencies, recorded } = deps(S1353_XML);
    const result = await record_gpo_bills_xml(S1353, { write: true }, dependencies);
    expect(result.outcome).toBe("recorded");
    expect(recorded[0]).toMatchObject({
      source_document_id: 98747,
      package_id: "119s1353rs",
      byte_sha256: S1353.byte_sha256,
      fetched_at: "2026-12-16T19:00:00.000Z",
    });
    expect(new TextEncoder().encode(recorded[0].observed_text)).toEqual(S1353_XML);
  });

  it("refuses bytes that differ from the pinned file", async () => {
    const changed = new Uint8Array([...S1353_XML, 0x20]);
    const { dependencies, recorded } = deps(changed);
    const result = await record_gpo_bills_xml(S1353, { write: true }, dependencies);
    expect(result.outcome).toBe("failed");
    expect(result.detail).toMatch(/^gpo_bytes_differ_from_pinned:/);
    expect(recorded).toHaveLength(0);
  });
});
