import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetch_whole_case, WHOLE_CASE_NOT_FINISHED } from "@/lib/whole-case";
import { WholeCaseAnswer, WholeCaseDownload } from "./WholeCaseDownload";

const words = (element: React.ReactElement) => renderToStaticMarkup(element).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const saved = (result: { files_in_case: number; files_included: number; problems: string[]; notes?: string[] }) => words(<WholeCaseAnswer shown={{ state: "saved", file_name: "my-files-2026-12-24.zip", result: { notes: [], ...result } }} />);
afterEach(() => vi.unstubAllGlobals());

describe("the button for the whole case", () => {
  it("says what is in it, and that anyone using the device can open it", () => {
    const shown = words(<WholeCaseDownload case_id={1} />);
    expect(shown).toContain("Download my whole case");
    expect(shown).toContain("your original files");
    expect(shown).toContain("Anyone who can use this device can open the file");
  });

  it("calls it everything only when it is", () => {
    expect(saved({ files_in_case: 3, files_included: 3, problems: [] })).toContain("Everything in this case is in it, with all 3 files.");
    expect(saved({ files_in_case: 0, files_included: 0, problems: [] })).toContain("There were no files to include.");
    const short = saved({ files_in_case: 3, files_included: 2, problems: ["1 of 3 files couldn't be read"] });
    expect(short).toContain("Something isn't in it: 1 of 3 files couldn't be read");
    expect(short).not.toContain("Everything");
  });

  it("says what to know before giving it to someone", () => {
    const warned = saved({ files_in_case: 1, files_included: 1, problems: [], notes: ["A link you shared appears in your own text."] });
    expect(warned).toContain("Everything in this case is in it, with your 1 file.");
    expect(warned).toContain("Before you give it to anyone: A link you shared appears in your own text.");
    expect(saved({ files_in_case: 1, files_included: 1, problems: [] })).not.toContain("Before you give it");
  });

  it("asks in the request body, so the case is in no address", async () => {
    const ask = vi.fn(async () => new Response('{"error":"Only the person who owns this case can download all of it."}', { status: 403 }));
    vi.stubGlobal("fetch", ask);
    await expect(fetch_whole_case(41)).rejects.toThrow("Only the person who owns this case can download all of it.");
    expect(ask).toHaveBeenCalledWith("/api/export/whole-case", expect.objectContaining({ method: "POST", body: '{"case_id":41}' }));
  });

  it("doesn't save an answer that isn't a whole zip", async () => {
    for (const body of ["<!doctype html>", "PK half a zip"]) {
      vi.stubGlobal("fetch", async () => new Response(body, { status: 200 }));
      await expect(fetch_whole_case(41)).rejects.toThrow(WHOLE_CASE_NOT_FINISHED);
    }
    vi.stubGlobal("fetch", async () => { throw new TypeError("network"); });
    await expect(fetch_whole_case(41)).rejects.toThrow("Lighthouse didn't answer.");
  });

  it("no longer calls the smaller exports the entire case", () => {
    const page = readFileSync("client/src/pages/Exports.tsx", "utf8");
    expect(page).toContain("<WholeCaseDownload key={currentCaseId} case_id={currentCaseId} />");
    expect(page).not.toMatch(/entire case|complete case data/);
  });
});
