/**
 * Puts the cursor in the question's box. The first question leaves the page at
 * its top. Each later one is brought into view, because a long answer above it
 * can push it off the screen. Focusing alone isn't enough: when a person sends
 * with Enter, the box already has the cursor and the browser doesn't move.
 */
export function focus_question(box: Pick<HTMLTextAreaElement, "focus" | "scrollIntoView"> | null, answered_count: number): void {
  box?.focus({ preventScroll: true });
  if (answered_count > 0) box?.scrollIntoView({ block: "center" });
}
