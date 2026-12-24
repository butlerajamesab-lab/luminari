import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { focus_question } from "./focus-question";

describe("putting the cursor in a question's box", () => {
  it("leaves the page at its top for the first question, and scrolls to every later one", () => {
    const box = { focus: vi.fn(), scrollIntoView: vi.fn() };
    focus_question(box, 0);
    expect(box.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(box.scrollIntoView).not.toHaveBeenCalled();
    focus_question(box, 1);
    focus_question(box, 4);
    expect(box.focus).toHaveBeenCalledTimes(3);
    expect(box.scrollIntoView.mock.calls).toEqual([[{ block: "center" }], [{ block: "center" }]]);
    expect(() => focus_question(null, 1)).not.toThrow();
  });

  it("is how the guided questions do it, with the number of answers given", () => {
    const page = readFileSync(resolve(process.cwd(), "client/src/pages/GuidedIntake.tsx"), "utf8");
    expect(page).toContain("focus_question(textareaRef.current, answeredCount)");
    expect(page).not.toContain("textareaRef.current?.focus(");
  });
});
