import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { DomesticViolenceHelp } from "@/components/lighthouse/DomesticViolenceHelp";
import { FIND_HELP_PROBLEMS, type StoryFindHelp } from "@shared/find-help";
import { US_PLACES } from "@shared/state-in-text";

const NOT_LISTED = "not_listed";
const SELECT_CLASS =
  "mt-1 block min-h-11 w-full rounded-md border border-border bg-background px-3 text-base text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface StoryHelpCardProps {
  match?: StoryFindHelp;
  /** The opening the person came through, so Find Help can bring them back to the same conversation. */
  situation?: string;
  default_state?: string | null;
  /** Only the intake keeps a person's words when they leave, and shows the hotline it always has. */
  in_intake?: boolean;
}

/** Leads a person from what they typed to who can help, or asks for the part it couldn't tell. */
export function StoryHelpCard({ match, situation, default_state, in_intake = true }: StoryHelpCardProps) {
  // Null until the person chooses. Their choice stays when a later message changes the match.
  const [picked_problem, pick_problem] = useState<string | null>(null);
  const [picked_state, pick_state] = useState<string | null>(null);

  const problem_key = picked_problem ?? match?.problem ?? "";
  const known_default = US_PLACES.find(place => place.code === default_state?.toUpperCase())?.code;
  const state_code = picked_state ?? match?.state_code ?? known_default ?? "";
  const problem = FIND_HELP_PROBLEMS.find(item => item.key === problem_key);
  const place_name = US_PLACES.find(place => place.code === state_code)?.name;
  const recognized = picked_problem === null && problem;

  const params = new URLSearchParams({ problem: problem_key, state: state_code });
  if (situation) params.set("situation", situation);

  return (
    <section aria-labelledby="story-help" className="space-y-4 rounded-lg border border-primary/30 bg-primary/5 p-4 text-base leading-relaxed sm:p-6">
      <h2 id="story-help" className="text-lg font-semibold">Who can help with this</h2>
      {in_intake && match?.partner_danger && <div className="rounded-lg bg-[#0c0f14]"><DomesticViolenceHelp /></div>}
      <p role="status">
        {recognized
          ? <>This sounds like: <strong>{problem.label}</strong>. If that's wrong, change it below.{!place_name && " Which state or territory is it in?"}</>
          : problem_key
            ? !place_name && "Which state or territory is it in?"
            : `I can't tell yet which of these it is. Which is closest?${place_name ? "" : " And which state or territory is it in?"}`}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="font-medium">What is happening?
          <select className={SELECT_CLASS} value={problem_key} onChange={event => pick_problem(event.target.value)}>
            <option value="" disabled>Choose one</option>
            {FIND_HELP_PROBLEMS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            <option value={NOT_LISTED}>Something else</option>
          </select>
        </label>
        <label className="font-medium">Which state or territory?
          <select className={SELECT_CLASS} value={state_code} onChange={event => pick_state(event.target.value)}>
            <option value="" disabled>Choose one</option>
            {US_PLACES.map(place => <option key={place.code} value={place.code}>{place.name}</option>)}
          </select>
        </label>
      </div>
      {problem_key && place_name && (
        <Link
          href={`/find-help?${params}`}
          className="flex min-h-11 w-fit items-center gap-2 rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          See who to call in {place_name} <ArrowRight size={18} aria-hidden="true" />
        </Link>
      )}
      <p className="text-sm text-muted-foreground">This doesn't create a case or contact anyone.{in_intake && " What you typed is still here if you come back in this tab."}</p>
    </section>
  );
}
