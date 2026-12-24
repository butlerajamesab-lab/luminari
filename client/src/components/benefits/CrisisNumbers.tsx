import { ExternalLink, LifeBuoy, MessageSquare, Phone } from "lucide-react";
import { CRISIS_NUMBERS, crisis_number, type CrisisLink, type CrisisNumber } from "@shared/crisis-numbers";
import { format_date } from "@/pages/FindHelp";

const LINK_CLASS = "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-2 text-sm transition-colors";

function Crisis_link({ link, icon: Icon, main, service }: { link: CrisisLink; icon: React.ElementType; main?: boolean; service: string }) {
  const is_web = link.href.startsWith("https:");
  return (
    <a
      href={link.href}
      aria-label={`${link.label}, ${service}`}
      {...(is_web ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`${LINK_CLASS} ${main
        ? "border-red-500/40 bg-red-500/15 font-semibold text-red-200 hover:bg-red-500/25"
        : "border-border/60 bg-muted/30 text-foreground hover:bg-muted/60"}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {link.label}
    </a>
  );
}

/** Always on the page, whatever a search does. */
export function Crisis_line({ on_show_all }: { on_show_all: () => void }) {
  const lifeline = crisis_number("lifeline_988");
  return (
    <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4">
      <p className="text-sm text-foreground">
        In danger right now? <a href="tel:911" className="font-semibold underline underline-offset-2">Call 911</a>.
        {" "}Thinking about suicide, or need someone to talk to?
        {" "}<a href={lifeline.call!.href} className="font-semibold underline underline-offset-2">Call 988</a>
        {" "}or <a href={lifeline.text!.href} className="font-semibold underline underline-offset-2">text 988</a>, any time.
      </p>
      <button type="button" onClick={on_show_all} className="mt-2 min-h-11 text-left text-sm font-medium text-foreground underline underline-offset-2">
        Show all {CRISIS_NUMBERS.length} crisis numbers
      </button>
    </div>
  );
}

/** The list behind the Crisis Hotlines tile and the Mental Health page. It asks the server for nothing. */
export function Crisis_numbers({ services = CRISIS_NUMBERS }: { services?: readonly CrisisNumber[] }) {
  return (
    <ul className="space-y-3">
      {services.map(service => (
        <li key={service.id} className="rounded-lg border border-border/60 bg-card/60 p-4">
          <h3 className="flex items-start gap-2 text-sm font-semibold text-foreground">
            <LifeBuoy className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
            {service.name}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">{service.who_it_helps}</p>
          {service.hours && <p className="mt-1 text-sm text-muted-foreground">{service.hours}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {service.call && <Crisis_link link={service.call} icon={Phone} service={service.name} main />}
            {service.text && <Crisis_link link={service.text} icon={MessageSquare} service={service.name} main={!service.call} />}
            {service.chat && <Crisis_link link={service.chat} icon={ExternalLink} service={service.name} />}
            {service.other && <Crisis_link link={service.other} icon={Phone} service={service.name} />}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Number read on <a href={service.source} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">the service's own page</a>, {format_date(service.checked_on)}
          </p>
        </li>
      ))}
    </ul>
  );
}
