import { useEffect } from "react";
import { useLocation } from "wouter";
import { find_registered_client_route } from "@shared/client-route-registry";

/** Pages whose address doesn't read as their name. */
const TITLES: Record<string, string> = {
  "/": "Luminari",
  "/benefits": "Benefits",
  "/cda": "Document Analysis",
  "/cda/:id": "Document Analysis",
  "/docket": "The Docket Room",
  "/docket/:slug": "The Docket Room",
  "/foia": "Records Requests",
  "/find-an-office": "Find an Office",
  "/help/:situation": "Help",
  "/lighthouse": "The Lighthouse",
  "/lumensend": "LumenSend",
  "/resolve": "Find What to File and Where",
  "/shared/:token": "Shared Case",
  "/signals": "Published Signals",
};

/**
 * The browser title for a page. It comes from the page's registered address
 * only, never from a case name or anything a person typed, because titles are
 * kept in the browser's history.
 */
export function page_title(path: string): string {
  const pattern = find_registered_client_route(path);
  if (pattern === null) return "Page not found | Luminari";
  const name = TITLES[pattern] ?? pattern
    .split("/")
    .filter(part => part && !part.startsWith(":"))
    .at(-1)!
    .split("-")
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join(" ");
  return name === "Luminari" ? name : `${name} | Luminari`;
}

export function PageTitle() {
  const [path] = useLocation();
  useEffect(() => {
    document.title = page_title(path);
  }, [path]);
  return null;
}
