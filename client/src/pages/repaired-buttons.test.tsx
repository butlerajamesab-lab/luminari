import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { Router } from "wouter";

const seen = vi.hoisted(() => ({ asked: [] as string[], options: {} as Record<string, any>, told: [] as string[], buttons: [] as any[] }));

/** Keeps every button a page draws, because nothing can be pressed here. */
vi.mock("react/jsx-dev-runtime", async (original) => {
  const runtime = await original<any>();
  return { ...runtime, jsxDEV: (type: unknown, props: any, ...rest: unknown[]) => {
    if (type === "button") seen.buttons.push(props);
    return runtime.jsxDEV(type, props, ...rest);
  } };
});
vi.mock("sonner", () => ({ toast: { success: (words: string) => seen.told.push(words), info: (words: string) => seen.told.push(words), error: (words: string) => seen.told.push(words) } }));
vi.mock("@/contexts/CaseContext", () => ({ useCase: () => ({ currentCaseId: 1 }) }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "user" }, isAuthenticated: true }) }));
vi.mock("@/lib/trpc", () => {
  const node = (path: string[]): any => new Proxy({}, { get: (_target, name: string) => {
    const key = path.join(".");
    if (name === "useQuery") return () => ({ data: key === "lighthouse.mapIntake.suggestPipelines" ? { detectedState: "WA", suggestions: [] } : undefined, isLoading: false, refetch() {} });
    if (name === "useMutation") return (options: any) => { seen.options[key] = options; return { mutate: () => seen.asked.push(key), mutateAsync: async () => { seen.asked.push(key); return {}; } }; };
    if (name === "useUtils") return () => node([]);
    if (name === "invalidate") return () => undefined;
    return node([...path, name]);
  } });
  return { trpc: node([]) };
});

import MapIntakePanel from "./MapIntakePanel";
import Provenance from "./Provenance";

beforeEach(() => Object.assign(seen, { asked: [], options: {}, told: [], buttons: [] }));

it("starting intake from the map opens the questions, and saves nothing about the place", async () => {
  const opened: string[] = [];
  renderToStaticMarkup(<MapIntakePanel lat={47.6} lng={-122.3} onClose={() => {}} onNavigate={path => opened.push(path)} isAuthenticated />);
  await seen.buttons.find(button => JSON.stringify(button.children).includes("Start my intake")).onClick();
  expect(opened).toEqual(["/guided-intake?state=WA"]);
  expect(seen.asked).toEqual([]);
});

it("matching a finding again says how many claims it matched, or how many it looked at", () => {
  renderToStaticMarkup(<Router ssrPath="/provenance"><Provenance /></Router>);
  const { onSuccess } = seen.options["provenance.reRunMatching"];
  onSuccess({ success: true, matched_claim_ids: [4, 5], candidate_count: 9 }, { findingId: 3 });
  onSuccess({ success: true, matched_claim_ids: [], candidate_count: 9 }, { findingId: 3 });
  expect(seen.told).toEqual(["Matched 2 claims — finding is now linked", "Re-run complete — 9 candidates evaluated, no matches found"]);
});
