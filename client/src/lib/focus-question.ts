/**
 * Puts the cursor in the question's box. When the page opens, with or without a
 * saved draft, it stays at its top. Once the person moves on, the question is
 * brought into view, because a long answer above it can push it off the screen.
 * Focusing alone isn't enough: when a person sends with Enter, the box already
 * has the cursor and the browser doesn't move.
 */
export function focus_question(box: Pick<HTMLTextAreaElement, "focus" | "scrollIntoView"> | null, person_moved_on: boolean): void {
  box?.focus({ preventScroll: true });
  if (person_moved_on) box?.scrollIntoView({ block: "center" });
}
