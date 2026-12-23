import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

import { generateLetter } from "../../../server/lumensend-engine";
import { read_letter_link } from "./LumenSend";

describe("letter writer links", () => {
  it("keeps the kind of letter and the row the person picked", () => {
    expect(read_letter_link("?type=appeal&topic=Benefits+Appeal&state=OR")).toMatchObject({
      document_type: "appeal", topic: "Benefits Appeal", state: "OR",
    });
    expect(read_letter_link("?documentType=foia").document_type).toBe("foia");
  });

  it("leaves a value the letter writer can't use for the person to choose", () => {
    expect(read_letter_link("?type=demand&context=statement_of_facts&state=")).toMatchObject({
      document_type: "demand", context: null, state: null,
    });
  });

  it("writes a records request as one, not as a general inquiry", async () => {
    const letter = await generateLetter({
      stateCode: "WA", documentType: "foia", contextType: "manual", senderName: "A person", situation: "Inspection reports for 2025",
    });
    expect(letter.subject).toContain("Public Records Request");
    expect(letter.body).toContain("5 U.S.C. 552");
  });

  it("opens the finished letter by the name the server returns", () => {
    const page = readFileSync("client/src/pages/LumenSend.tsx", "utf8");
    expect(readFileSync("server/routers/lumensend.ts", "utf8")).toContain("draft_id: draft.id");
    expect(page).toContain("onDraftCreated(data.draft_id)");
  });
});
