import { afterEach, describe, expect, it, vi } from "vitest";
import {
  admin_platforms_section,
  getNavSectionsForLens,
  is_external_nav_path,
  LENS_OPTIONS,
  luminari_platforms_section,
  open_nav_path,
} from "./navigation";

const hosts = (section: { items: { path: string }[] }) => section.items.map((item) => new URL(item.path).hostname);

describe("links from Lighthouse to the other Luminari platforms", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("every lens sees Rosetta, Kaleidoscope and Esquire", () => {
    for (const lens of LENS_OPTIONS) {
      const ids = getNavSectionsForLens(lens).map((section) => section.id);
      expect(ids).toContain("luminari-platforms");
    }
    expect(hosts(luminari_platforms_section)).toEqual([
      "rosetta.columbiacitycustomllc.com",
      "kaleidoscope.columbiacitycustomllc.com",
      "esquire.columbiacitycustomllc.com",
    ]);
  });

  it("Prism and Atlas appear only when admin tools are included", () => {
    for (const lens of LENS_OPTIONS) {
      expect(getNavSectionsForLens(lens).map((section) => section.id)).not.toContain("admin-platforms");
      expect(getNavSectionsForLens(lens, true).map((section) => section.id)).toContain("admin-platforms");
    }
    expect(hosts(admin_platforms_section)).toEqual([
      "prism.columbiacitycustomllc.com",
      "atlas.columbiacitycustomllc.com",
    ]);
    expect(hosts(luminari_platforms_section)).not.toContain("prism.columbiacitycustomllc.com");
    expect(hosts(luminari_platforms_section)).not.toContain("atlas.columbiacitycustomllc.com");
  });

  it("every platform link is https on the Luminari domain", () => {
    for (const item of [...luminari_platforms_section.items, ...admin_platforms_section.items]) {
      const url = new URL(item.path);
      expect(url.protocol).toBe("https:");
      expect(url.hostname.endsWith(".columbiacitycustomllc.com")).toBe(true);
    }
  });

  it("platform links load the other site; in-app paths stay in-app", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    const set_location = vi.fn();
    open_nav_path("https://rosetta.columbiacitycustomllc.com/", set_location);
    expect(assign).toHaveBeenCalledWith("https://rosetta.columbiacitycustomllc.com/");
    expect(set_location).not.toHaveBeenCalled();
    open_nav_path("/docket", set_location);
    expect(set_location).toHaveBeenCalledWith("/docket");
    expect(is_external_nav_path("http://rosetta.columbiacitycustomllc.com/")).toBe(false);
  });
});
