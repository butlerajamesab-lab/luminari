import { useId, useState } from "react";
import { crisis_number } from "@shared/crisis-numbers";

const LINK_CLASS = "inline-flex min-h-11 items-center underline underline-offset-2 hover:text-foreground";

/** The lines one press away, in plain words for what each is for. */
const MORE_LINES = [
  { id: "lifeline_988", about: "Someone to talk to" },
  { id: "dv_hotline", about: "Domestic violence" },
  { id: "childhelp", about: "Child abuse" },
] as const;

/**
 * One small line under the header of the pages where a person first arrives.
 * It is always the same. It never opens by itself, and it takes nothing from
 * the page: not what the person typed, picked or was asked.
 */
export function QuietCrisisLine() {
  const [open, set_open] = useState(false);
  const more_id = useId();
  const lifeline = crisis_number("lifeline_988");
  return (
    <aside aria-label="Crisis numbers" className="shrink-0 border-b border-border/50 px-4 text-sm text-muted-foreground sm:px-6">
      <div className="flex flex-wrap items-center">
        <span className="mr-1">Need someone right now?</span>
        <a href="tel:911" aria-label="Call 911" className={`${LINK_CLASS} min-w-11 justify-center`}>911</a>
        <a href={lifeline.call!.href} aria-label={`${lifeline.call!.label}, ${lifeline.name}`} className={`${LINK_CLASS} min-w-11 justify-center`}>988</a>
        <button type="button" aria-expanded={open} aria-controls={more_id} aria-label={open ? "Show fewer numbers" : "Show more numbers"} onClick={() => set_open(!open)} className={`${LINK_CLASS} min-w-11 justify-center`}>
          {open ? "Fewer" : "More"}
        </button>
      </div>
      <ul id={more_id} hidden={!open} className="pb-2">
        {MORE_LINES.map(({ id, about }) => {
          const { name, call, text } = crisis_number(id);
          return (
            <li key={id} className="flex flex-wrap items-center gap-x-4">
              <span>{about}</span>
              {[call, text].map(link => link && (
                <a key={link.href} href={link.href} aria-label={`${link.label}, ${name}`} className={LINK_CLASS}>{link.label}</a>
              ))}
            </li>
          );
        })}
        <li>
          <a href="/mental-health" target="_blank" rel="noopener" className={LINK_CLASS}>All crisis numbers (opens a new tab)</a>
        </li>
      </ul>
    </aside>
  );
}
