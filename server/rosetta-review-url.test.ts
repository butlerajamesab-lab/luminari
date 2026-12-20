import { afterEach, describe, expect, it, vi } from "vitest";
import { get_rosetta_review_base_url, rosetta_server_read_headers } from "./rosetta-review-url";

afterEach(() => vi.unstubAllEnvs());

describe("rosetta review url", () => {
  it("defaults to the Rosetta address that shares the Lighthouse sign-in", () => {
    vi.stubEnv("ROSETTA_REVIEW_BASE_URL", "");
    expect(get_rosetta_review_base_url()).toBe("https://rosetta.columbiacitycustomllc.com");
  });

  it("sends the shared read key only when it is long enough", () => {
    vi.stubEnv("ROSETTA_LIGHTHOUSE_READ_TOKEN", "");
    expect(rosetta_server_read_headers()).toEqual({ accept: "application/json" });
    vi.stubEnv("ROSETTA_LIGHTHOUSE_READ_TOKEN", "short");
    expect(rosetta_server_read_headers()).toEqual({ accept: "application/json" });
    vi.stubEnv("ROSETTA_LIGHTHOUSE_READ_TOKEN", "k".repeat(40));
    expect(rosetta_server_read_headers()["x-rosetta-read-token"]).toBe("k".repeat(40));
  });
});
