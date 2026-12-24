/** Pages only the administrator uses. The server guards their data and actions; this keeps the page itself shut. */
const ADMIN_PAGES = [
  "/admin",
  "/business-analytics",
  "/ingestion-control",
  "/mission-control",
  "/recognition-gideon",
  "/repair",
  "/sovereign-control",
] as const;

/** The router ignores letter case and extra slashes, so this does too. */
export function is_admin_page(location: string): boolean {
  const pathname = location.split(/[?#]/, 1)[0].toLowerCase().replace(/\/{2,}/g, "/").replace(/(.)\/$/, "$1");
  return ADMIN_PAGES.some(page => pathname === page || pathname.startsWith(`${page}/`));
}
