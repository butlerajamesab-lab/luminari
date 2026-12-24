import { getLoginUrl } from "@/const";
/**
 * FindHelp: pick the problem and the state, get who to call, by when, and why.
 *
 * The national contacts ship with the page, so a person reaches a real office
 * even when they are signed out or the server is unreachable. A state's step
 * list appears only after every line was checked (server/config/checked-step-lists).
 */
import { useState } from "react";
import { Link, useSearch } from "wouter";
import { ExternalLink, Phone } from "lucide-react";
import { StationNav } from "@/components/station-nav";
import { trpc } from "@/lib/trpc";
import {
  FIND_HELP_PROBLEMS,
  LEGAL_AID_CONTACT,
  LOCAL_HELP_CONTACT,
  is_find_help_problem,
  type CheckedStepList,
  type FindHelpContact,
  type FindHelpProblem,
  type FindHelpSource,
  type StepListOffice,
} from "@shared/find-help";
import { DISTRICT_OF_COLUMBIA, US_STATES, US_TERRITORIES } from "@shared/jurisdiction-substrate";

export const PLACES = [...US_STATES, DISTRICT_OF_COLUMBIA, ...US_TERRITORIES];
const NOT_LISTED = "not_listed";

export const ACTION_CLASS =
  "flex min-h-11 w-fit items-center gap-2 rounded-md border border-border px-4 py-2 font-medium underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
export const SELECT_CLASS =
  "mt-1 block min-h-11 w-full rounded-md border border-border bg-background px-3 text-base text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function format_date(iso_date: string): string {
  return new Date(`${iso_date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", year: "numeric", month: "long", day: "numeric",
  });
}

function SourceLine({ source }: { source: FindHelpSource }) {
  return (
    <p className="text-sm text-muted-foreground">
      Source: <a href={source.url} target="_blank" rel="noopener noreferrer" className="underline">{source.label}</a>, read {format_date(source.read_on)}.
    </p>
  );
}

function ContactCard({ contact }: { contact: FindHelpContact }) {
  return (
    <li className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="text-lg font-semibold">{contact.name}</h3>
      <p>{contact.what_they_do}</p>
      {contact.phone && (
        <a href={contact.phone.href} className={ACTION_CLASS}>
          <Phone size={18} aria-hidden="true" /> Call {contact.phone.label}
        </a>
      )}
      {contact.link && (
        <a href={contact.link.url} target="_blank" rel="noopener noreferrer" className={ACTION_CLASS}>
          <ExternalLink size={18} aria-hidden="true" /> {contact.link.label}
        </a>
      )}
      <SourceLine source={contact.source} />
    </li>
  );
}

/** Turns the web addresses and phone numbers in a step into links. */
export function LinkedText({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s,]+|\b\d{3}-\d{3}-\d{4}\b|(?<=\bcall )(?:911|988|211)\b|^(?:988|211)$)/i).map((part, index) => {
    if (index % 2 === 0) return part;
    const is_web = part.startsWith("http");
    return (
      <a key={index} className="break-words underline" href={is_web ? part : `tel:${part}`}
        {...(is_web ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {part}
      </a>
    );
  });
}

/** Names a federal rule or Washington law by its number; every other page by its site. */
export function site_label(url: string): string {
  const { hostname, pathname, searchParams } = new URL(url);
  const federal_rule = hostname === "www.ecfr.gov" && /\/title-(\d+)\/(?:.*\/)?section-([\w.-]+)$/.exec(pathname);
  if (federal_rule) return `${federal_rule[1]} CFR ${federal_rule[2]}`;
  const law = hostname === "app.leg.wa.gov" && searchParams.get("cite");
  return law ? `RCW ${law}` : hostname.replace(/^www\./, "");
}

function SiteLinks({ urls }: { urls: string[] }) {
  return urls.map((url, index) => (
    <span key={url}>{index > 0 && ", "}<a href={url} target="_blank" rel="noopener noreferrer" className="underline">{site_label(url)}</a></span>
  ));
}

function OfficeLine({ office }: { office: StepListOffice }) {
  return (
    <>
      {office.name}{office.phone && <>, <LinkedText text={office.phone} /></>}
      {office.url && <>. <a href={office.url} target="_blank" rel="noopener noreferrer" className="underline">Open their page</a></>}
    </>
  );
}

/** What is confirmed for this place, what isn't, and where to turn for the rest. */
function StateFacts({ list, place_name }: { list: CheckedStepList; place_name: string }) {
  const { offices, time_limit } = list.confirmed;
  return (
    <section id="state-facts" aria-labelledby="state-facts-title" className="scroll-mt-4 space-y-3 rounded-lg border border-border p-4">
      <h3 id="state-facts-title" className="text-lg font-semibold">What we've confirmed for {place_name}</h3>
      {offices.length > 0 || time_limit ? (
        <ul className="list-disc space-y-1 pl-5">
          {time_limit && <li>The state time limit shown above</li>}
          {offices.map(office => <li key={`${office.name} ${office.phone}`}><OfficeLine office={office} /></li>)}
        </ul>
      ) : <p>Nothing that is only for {place_name} yet. These steps use federal rules and national phone lines.</p>}
      {list.not_confirmed.length > 0 && (
        <>
          <h4 className="font-semibold">Not confirmed yet</h4>
          <ul className="list-disc space-y-1 pl-5">{list.not_confirmed.map(fact => <li key={fact}>{fact}</li>)}</ul>
          <p>Ask about these when you call an office in the steps. If they can't tell you, call <a href="tel:211" className="underline">211</a>.</p>
        </>
      )}
    </section>
  );
}

export function CheckedSteps({ list, place_name }: { list: CheckedStepList; place_name: string }) {
  return (
    <section aria-labelledby="state-steps" className="space-y-4">
      <h2 id="state-steps" className="text-xl font-semibold">What to do in {place_name}</h2>
      {list.not_confirmed.length > 0 && (
        <p>Some facts for {place_name} aren't confirmed yet. <a href="#state-facts" className="underline">See which ones</a>.</p>
      )}
      {list.office && <p><strong>Office:</strong> <OfficeLine office={list.office} /></p>}
      <p><strong>Time limit:</strong> {list.deadline.text}
        {list.deadline.source_urls.length > 0 && <> (<SiteLinks urls={list.deadline.source_urls} />)</>}
      </p>
      {list.deadline.note && <p>{list.deadline.note}</p>}
      {list.local.length > 0 && (
        <section aria-labelledby="local-help" className="space-y-3">
          <h3 id="local-help" className="text-lg font-semibold">More help in parts of {place_name}</h3>
          {list.local.map(place => (
            <div key={place.place} className="space-y-2 rounded-lg border border-border p-4">
              <h4 className="font-semibold">{place.place}</h4>
              <p className="text-sm text-muted-foreground">{place.applies_to}</p>
              <ul className="list-disc space-y-2 pl-5">
                {place.steps.map(step => <li key={step}><LinkedText text={step} /></li>)}
              </ul>
              {place.pages.map(page => (
                <p key={page.url}><a href={page.url} target="_blank" rel="noopener noreferrer" className="underline">Open the page for {page.office}</a></p>
              ))}
            </div>
          ))}
        </section>
      )}
      <ol className="space-y-3">
        {list.steps.map(step => {
          const [heading, ...details] = step.action.split("\n");
          return (
            <li key={step.step_number} className="space-y-1 rounded-lg border border-border p-4">
              <p className="font-semibold">{step.step_number}. {heading}</p>
              {details.length > 0 && <p className="whitespace-pre-line"><LinkedText text={details.join("\n")} /></p>}
              <p className="text-sm"><strong>When:</strong> {step.deadline}</p>
              {step.contact && <p className="whitespace-pre-line text-sm"><strong>Who:</strong> <LinkedText text={step.contact} /></p>}
              <p className="whitespace-pre-line text-sm"><strong>Have ready:</strong> {step.documents}</p>
            </li>
          );
        })}
      </ol>
      <StateFacts list={list} place_name={place_name} />
      <p className="text-sm text-muted-foreground">Sources, read {format_date(list.checked_on)}: <SiteLinks urls={list.source_urls} />. Numbers can change. If one doesn't work, call 211.</p>
    </section>
  );
}

// The sign-in gate answers a visitor with 401 before the steps are looked up.
function needs_sign_in(error: { meta?: unknown }): boolean {
  const response = (error.meta as { response?: { status?: number } } | undefined)?.response;
  return response?.status === 401;
}

function StateSteps({ problem, state_code, place_name }: { problem: FindHelpProblem; state_code: string; place_name: string }) {
  const step_list = trpc.lighthouseFindHelp.step_list.useQuery(
    { problem: problem.key, state_code },
    { retry: false },
  );
  if (step_list.data?.status === "checked") return <CheckedSteps list={step_list.data.list} place_name={place_name} />;
  if (step_list.isError && needs_sign_in(step_list.error)) {
    // The choices on the page, not the ones in the address: people change them here.
    const return_params = new URLSearchParams(window.location.search);
    if (return_params.get("problem") !== problem.key) return_params.delete("situation");
    return_params.set("problem", problem.key);
    return_params.set("state", state_code);
    const return_path = `/find-help?${return_params}`;
    return (
      <p role="status">
        We're still checking the steps state by state.{" "}
        <a href={getLoginUrl(return_path)} className="font-medium underline underline-offset-4">Sign in</a>{" "}
        to see if {place_name}'s are ready. The contacts below work now.
      </p>
    );
  }
  return (
    <p role="status">
      {step_list.isLoading
        ? `Looking for the steps in ${place_name}. You can use the contacts below now.`
        : step_list.isError
          ? `We couldn't load the steps for ${place_name}. The contacts below still work.`
          : `We're still checking the steps state by state, and we won't guess. ${place_name}'s aren't ready yet. These contacts can tell you what applies there.`}
    </p>
  );
}

export default function FindHelp() {
  const params = new URLSearchParams(useSearch());
  const requested_problem = params.get("problem");
  const requested_state = params.get("state")?.toUpperCase();
  const [problem_key, set_problem_key] = useState(
    is_find_help_problem(requested_problem) || requested_problem === NOT_LISTED ? requested_problem : "",
  );
  const [state_code, set_state_code] = useState(PLACES.find(place => place.code === requested_state)?.code ?? "");

  const problem = FIND_HELP_PROBLEMS.find(item => item.key === problem_key);
  const place_name = PLACES.find(place => place.code === state_code)?.name;
  // Keep the exact link the person came from while they stay on its problem.
  const situation = problem && (requested_problem === problem.key && params.get("situation") || problem.intake_situation);
  const not_listed = problem_key === NOT_LISTED;
  const contacts = problem ? problem.contacts : [LEGAL_AID_CONTACT];

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground">
      <div className="mx-auto max-w-3xl space-y-6 text-base leading-relaxed">
        <StationNav />
        <header>
          <h1 className="text-3xl font-bold">Find help</h1>
          <p className="mt-2">Pick what is happening and where. In danger right now? <a href="tel:911" className="underline">Call 911</a>.</p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="font-medium">What is happening?
            <select className={SELECT_CLASS} value={problem_key} onChange={event => set_problem_key(event.target.value)}>
              <option value="">Choose one</option>
              {FIND_HELP_PROBLEMS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
              <option value={NOT_LISTED}>Something else</option>
            </select>
          </label>
          <label className="font-medium">Which state or territory?
            <select className={SELECT_CLASS} value={state_code} onChange={event => set_state_code(event.target.value)}>
              <option value="">Choose one</option>
              {PLACES.map(place => <option key={place.code} value={place.code}>{place.name}</option>)}
            </select>
          </label>
        </div>

        {(problem || not_listed) && (
          <>
            {problem && (
              <section aria-label="First step" className="space-y-2">
                <p><strong>Do this first:</strong> {problem.do_first}</p>
                <p><strong>Why we suggest this:</strong> {problem.why}</p>
              </section>
            )}

            {problem && place_name && (
              <StateSteps key={`${problem.key}:${state_code}`} problem={problem} state_code={state_code} place_name={place_name} />
            )}

            <section aria-labelledby="who-to-call" className="space-y-4">
              <h2 id="who-to-call" className="text-xl font-semibold">Who can help in any state</h2>
              <ul className="space-y-4">
                {[...contacts, LOCAL_HELP_CONTACT].map(contact => <ContactCard key={contact.name} contact={contact} />)}
              </ul>
            </section>

            {problem && problem.deadlines.length > 0 && (
              <section aria-labelledby="deadlines" className="space-y-3">
                <h2 id="deadlines" className="text-xl font-semibold">Time limits</h2>
                {problem.deadlines.map(deadline => (
                  <div key={deadline.text}>
                    <p>{deadline.text}</p>
                    <SourceLine source={deadline.source} />
                  </div>
                ))}
              </section>
            )}

            <section aria-labelledby="own-record" className="space-y-3 border-t border-border pt-6">
              <h2 id="own-record" className="text-xl font-semibold">Keep a record of it here</h2>
              <p>You can also tell us what happened and build a case file with your documents. It doesn't contact any office for you.</p>
              <Link href={`/intake?situation=${encodeURIComponent(situation || "other")}`} className={ACTION_CLASS}>
                Tell us what happened
              </Link>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
