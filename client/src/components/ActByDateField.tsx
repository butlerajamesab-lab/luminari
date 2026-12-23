import { useState } from "react";
import { find_act_by_date, local_today } from "@shared/act-by-date";

export const ACT_BY_DESCRIPTION = "The date you said you have to act by";

/** Starts from a date the person already wrote; what they type here always wins. */
export function use_act_by_date(story: string, initial: string | null = null) {
  const [edited, set_edited] = useState<string | null>(initial);
  const found = find_act_by_date(story, local_today());
  const date = edited ?? found ?? "";
  return {
    date,
    edited,
    set_date: set_edited,
    from_story: edited === null && found !== null,
    declaration: date ? { deadlines: [{ description: ACT_BY_DESCRIPTION, date }] } : {},
  };
}

export function ActByDateField({
  act_by,
}: {
  act_by: Pick<ReturnType<typeof use_act_by_date>, "date" | "set_date" | "from_story">;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor="act-by-date" className="block text-sm font-medium">
        Is there a date you have to act by?
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="act-by-date"
          type="date"
          value={act_by.date}
          onChange={event => act_by.set_date(event.target.value)}
          aria-describedby="act-by-date-note"
          className="min-h-11 rounded-md border border-border bg-background px-3 text-sm text-foreground dark:[color-scheme:dark]"
        />
        {act_by.date && (
          <button
            type="button"
            onClick={() => act_by.set_date("")}
            className="min-h-11 px-2 text-sm underline"
          >
            Clear date
          </button>
        )}
      </div>
      <p id="act-by-date-note" className="text-xs text-muted-foreground">
        {act_by.from_story
          ? "We took this from what you wrote. Change it if it's wrong."
          : "Leave it empty if you don't know."}{" "}
        We save the date you give. We haven't checked it against the law.
      </p>
    </div>
  );
}
