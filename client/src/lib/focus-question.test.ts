import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { focus_question } from "./focus-question";

describe("putting the cursor in a question's box", () => {
  it("leaves the page at its top when it opens, and brings the question into view once the person moves on", () => {
    const box = { focus: vi.fn(), scrollIntoView: vi.fn() };
    focus_question(box, false);
    expect(box.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(box.scrollIntoView).not.toHaveBeenCalled();
    focus_question(box, true);
    expect(box.focus).toHaveBeenCalledTimes(2);
    expect(box.scrollIntoView.mock.calls).toEqual([[{ block: "center" }]]);
    expect(() => focus_question(null, true)).not.toThrow();
  });

  it("counts only the person's own steps on the guided page, not answers restored from a draft", () => {
    const page = readFileSync(resolve(process.cwd(), "client/src/pages/GuidedIntake.tsx"), "utf8");
    expect(page).toContain("const person_moved_on = useRef(false);");
    // While the "sign in" notice is up, the notice scrolls itself into view instead.
    expect(page).toContain("focus_question(textareaRef.current, person_moved_on.current && !is_refused.current)");
    expect(page).not.toContain("textareaRef.current?.focus(");
    for (const step of ["handleSubmitAnswer", "handleBackToQuestions"]) {
      const body = page.slice(page.indexOf(`const ${step} =`)).split("\n  };")[0];
      expect(body, step).toContain("person_moved_on.current = true;");
    }
    expect(page.match(/person_moved_on\.current = true/g)).toHaveLength(2);
  });
});
