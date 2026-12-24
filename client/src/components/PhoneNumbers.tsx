import type { ReactNode } from "react";
import { find_phone_numbers, type PhoneChoice, type PhoneLink } from "@shared/contact-details";

const SEPARATE_LINK = "underline underline-offset-2";

export const NO_PHONE_NUMBER = "No phone number on file";
export const PHONE_NOT_SHOWN = "We don't have a working phone number for this entry yet.";

/** Said in place of a phone. An entry filed as crisis help with an unreadable number points to numbers that work. */
export function NoPhone({ entry, className }: {
  entry: { phone_not_shown?: boolean; is_crisis_help?: boolean };
  className?: string;
}) {
  if (!entry.phone_not_shown) return <p className={className}>{NO_PHONE_NUMBER}</p>;
  return (
    <p className={className}>
      {PHONE_NOT_SHOWN}
      {entry.is_crisis_help && <> <a href="/mental-health" className={SEPARATE_LINK}>See crisis numbers you can call or text now</a></>}
    </p>
  );
}

/** A value with each number in it as its own link, and the words around them kept. */
function linked_numbers(value: string, links: PhoneLink[]): ReactNode[] {
  return links.flatMap((link, index) => [
    value.slice(links[index - 1]?.end ?? 0, link.start),
    <a key={link.start} href={link.href} className={SEPARATE_LINK}>{link.text}</a>,
    index === links.length - 1 ? value.slice(link.end) : "",
  ]);
}

/**
 * A stored phone, as links a person can tap. One number makes the whole line
 * the link; several make one link each. A value nobody can dial isn't shown.
 */
export function PhoneNumbers({ value, className, style, icon, children }: {
  value: string | null | undefined;
  className?: string;
  style?: React.CSSProperties;
  icon?: ReactNode;
  /** Shown beside the numbers, such as what the number is for. */
  children?: ReactNode;
}) {
  const links = find_phone_numbers(value);
  if (!value || links.length === 0) return <span className="text-sm">{NO_PHONE_NUMBER}</span>;
  if (links.length === 1) {
    return (
      <a href={links[0].href} className={className} style={style} onClick={event => event.stopPropagation()}>
        {icon}<span className="min-w-0 break-words">{value}</span>{children}
      </a>
    );
  }
  return (
    <span className={className} style={style} onClick={event => event.stopPropagation()}>
      {icon}<span className="min-w-0 break-words">{linked_numbers(value, links)}</span>{children}
    </span>
  );
}

/**
 * Several numbers in one field, each as its own link with its own words, for a
 * place too small for the whole field. See phone_choices for the order.
 */
export function PhoneChoices({ choices, className = "flex flex-col gap-1.5", link_class = "underline underline-offset-2", link_style }: {
  choices: PhoneChoice[];
  className?: string;
  link_class?: string;
  link_style?: React.CSSProperties;
}) {
  return (
    <ul className={className} aria-label="Phone numbers">
      {choices.map(({ href, label, text }) => (
        <li key={href} className="min-w-0">
          <a href={href} className={link_class} style={link_style} onClick={event => event.stopPropagation()}>
            <span className="min-w-0 break-words">{label ? `${label} ` : ""}<span className="whitespace-nowrap">{text}</span></span>
          </a>
        </li>
      ))}
    </ul>
  );
}
