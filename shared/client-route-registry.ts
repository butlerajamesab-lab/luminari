/**
 * Client routes registered by client/src/App.tsx.
 *
 * Keep this registry set-for-set aligned with the literal <Route path="...">
 * declarations in App.tsx. The parity contract test enforces that agreement.
 */
export const REGISTERED_CLIENT_ROUTE_PATTERNS = [
  "/dashboard",
  "/case-overview",
  "/",
  "/control-room",
  "/cases/:id/control-room",
  "/cases",
  "/documents",
  "/documents/:id",
  "/upload",
  "/entities",
  "/entities/dedup",
  "/entities/:id",
  "/findings",
  "/timeline",
  "/network",
  "/chat",
  "/exports",
  "/audit",
  "/repair",
  "/cda",
  "/cda/:id",
  "/provenance",
  "/provenance/history",
  "/extraction-failures",
  "/integrity",
  "/foia",
  "/narrative",
  "/patterns",
  "/presentations",
  "/presentations/:id",
  "/welcome",
  "/intake",
  "/case/:id",
  "/luminari-intake",
  "/guided-intake",
  "/benefits",
  "/my-applications",
  "/discover",
  "/guide/:caseId",
  "/shared/:token",
  "/admin/feedback",
  "/admin/analytics",
  "/admin/users",
  "/admin/test-scenarios",
  "/admin/resource-verification",
  "/invite/:token",
  "/templates",
  "/import-bundle",
  "/mission-control/live",
  "/mission-control/intake",
  "/mission-control/full",
  "/mission-control",
  "/sovereign-control",
  "/ingestion-control",
  "/lighthouse",
  "/civic-map",
  "/viewfinder",
  "/signals",
  "/docket",
  "/docket/:slug",
  "/civic-genome",
  "/civic-genome/bill/:bill_id",
  "/lumensend",
  "/legal-library",
  "/agency-metrics",
  "/civil-gideon",
  "/native-nations",
  "/legislators",
  "/find-an-office",
  "/find-help",
  "/help/:situation",
  "/veterans/facilities",
  "/recognition-gideon",
  "/recognition-atlas/:tribe_id/:layer_slug",
  "/recognition-atlas/:tribe_id",
  "/recognition-atlas",
  "/mental-health",
  "/categories",
  "/category/:categoryId",
  "/doctrine-graph",
  "/barriers",
  "/litigation-barriers",
  "/signal-registry",
  "/integrity-review",
  "/enforcement-intel",
  "/deadline-calculator",
  "/contradiction-scoring",
  "/enforcement-pathway",
  "/investigation-workflow",
  "/architecture-map",
  "/architecture",
  "/filing-generator",
  "/proof-frameworks",
  "/claim-elements",
  "/investigation-guidance",
  "/command-board",
  "/admin/knowledge-population",
  "/resolve",
  "/diagnostics",
  "/mudroom",
  "/oauth/consent",
  "/login",
  "/workshop",
  "/workbench/:caseId",
  "/workbench",
  "/evidence-lab",
  "/shop-office",
  "/resources",
  "/resource-directory",
  "/resource/:id",
  "/mission-control/governance",
  "/verify",
  "/business-analytics",
] as const;

const registered_client_route_patterns = new Set<string>(
  REGISTERED_CLIENT_ROUTE_PATTERNS,
);

function normalizeClientRoutePath(path: string): string {
  const pathname = path.split(/[?#]/, 1)[0] || "/";
  if (!pathname.startsWith("/")) return pathname;
  if (pathname.length === 1) return pathname;
  let end = pathname.length;
  while (end > 0 && pathname[end - 1] === "/") end -= 1;
  return pathname.slice(0, end);
}

function matchesRegisteredPattern(pathname: string, pattern: string): boolean {
  const path_segments = pathname.split("/").filter(Boolean);
  const pattern_segments = pattern.split("/").filter(Boolean);

  if (path_segments.length !== pattern_segments.length) return false;

  return pattern_segments.every((segment, index) => {
    if (segment.startsWith(":")) return path_segments[index]?.length > 0;
    return segment === path_segments[index];
  });
}

/**
 * Returns true for both registered route patterns and concrete paths that
 * satisfy a registered parameterized route.
 */
export function isRegisteredClientRoute(path: string): boolean {
  const pathname = normalizeClientRoutePath(path);

  if (registered_client_route_patterns.has(pathname)) return true;

  return REGISTERED_CLIENT_ROUTE_PATTERNS.some((pattern) =>
    matchesRegisteredPattern(pathname, pattern),
  );
}

/** The registered pattern a concrete path belongs to, or null. */
export function find_registered_client_route(path: string): string | null {
  const pathname = normalizeClientRoutePath(path);
  if (registered_client_route_patterns.has(pathname)) return pathname;
  return REGISTERED_CLIENT_ROUTE_PATTERNS.find((pattern) =>
    matchesRegisteredPattern(pathname, pattern),
  ) ?? null;
}
