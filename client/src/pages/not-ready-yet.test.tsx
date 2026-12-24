import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { beforeEach, describe, expect, it, vi } from "vitest";

const shown = vi.hoisted(() => ({ info: vi.fn(), cases: [] as object[], clicks: [] as { label: string; press: (event: unknown) => void }[] }));
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("sonner", () => ({ toast: { info: shown.info, error: vi.fn(), success: vi.fn() } }));
vi.mock("@/contexts/CaseContext", () => ({ useCase: () => ({ cases: shown.cases, currentCaseId: 7, setCurrentCaseId: vi.fn() }) }));
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1 }, isAuthenticated: true }) }));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, title, disabled }: { children: React.ReactNode; onClick?: (event: unknown) => void; title?: string; disabled?: boolean }) => {
    const words = title ?? renderToStaticMarkup(<>{children}</>).replace(/<[^>]+>/g, "").trim();
    if (onClick) shown.clicks.push({ label: words, press: onClick });
    return <button title={title} disabled={disabled}>{children}</button>;
  },
}));
vi.mock("@/lib/trpc", () => {
  const run = { id: 5, status: "complete", startedAt: 0, completedAt: 0, specVersion: "1", activeFailureFlags: [] };
  const answers: Record<string, unknown> = { listRuns: [run], getRunBundle: { run, artifacts: [], flags: [] } };
  const useMutation = () => ({ mutate: vi.fn(), isPending: false });
  const cases = { list: { useQuery: () => ({ data: [] }) }, create: { useMutation }, delete: { useMutation: () => { throw new Error("the page must not ask the server to delete"); } } };
  const useUtils = () => ({ cases: { list: { invalidate: vi.fn() } } });
  return { trpc: { cases, useUtils, analytics: { logEvent: { useMutation } }, cda: new Proxy({}, { get: (_, name: string) => ({ useQuery: () => ({ data: answers[name], isLoading: false }) }) }) } };
});

import { CASE_DELETE_NOT_READY, DOWNLOAD_NOT_READY, IMPORT_IS_CONNECTED, IMPORT_NOT_READY, OFFLINE_BUNDLE_NOT_AVAILABLE } from "@/lib/not-ready-yet";
import Cases from "./Cases";
import CdaRunDetail from "./CdaRunDetail";
import CdaRunList from "./CdaRunList";
import ImportBundle from "./ImportBundle";
import Welcome from "./Welcome";

const open = vi.fn();
const page_at = (path: string, page: React.ReactNode) => renderToStaticMarkup(<Router ssrPath={path}>{page}</Router>);
const press = (label: string) => shown.clicks.find(click => click.label === label)!.press({ stopPropagation: () => undefined });

beforeEach(() => {
  shown.info.mockReset(); shown.clicks.length = 0; open.mockReset();
  vi.stubGlobal("window", { open });
});

describe("a button whose address isn't connected says so", () => {
  it.each([
    ["the list of analyses", "/cda", <CdaRunList />, "Download (not ready yet)"],
    ["one analysis", "/cda/5", <CdaRunDetail />, "Export Bundle (not ready yet)"],
    ["Welcome", "/welcome", <Welcome />, "Offline Bundle (not available right now)", OFFLINE_BUNDLE_NOT_AVAILABLE],
    ["My Cases", "/cases", <Cases />, "Delete case (not working yet)", CASE_DELETE_NOT_READY],
  ])("on %s", (_name, path, page, label, message = DOWNLOAD_NOT_READY) => {
    shown.cases = path === "/cases" ? [{ id: 7, name: "Made-up case", status: "active", createdAt: 0 }] : [];
    page_at(path, page);
    press(label);
    expect(shown.info).toHaveBeenCalledWith(message);
    expect(open).not.toHaveBeenCalled();
  });

  it("on the Import page, before a person picks a file", () => {
    const html = page_at("/import-bundle", <ImportBundle />).replace(/&#x27;/g, "'");
    expect(html).toContain(IMPORT_NOT_READY);
    expect(html).toContain(OFFLINE_BUNDLE_NOT_AVAILABLE);
    expect(html).not.toContain("drag and drop");
  });
});

it("the import button stays off until the import is connected", () => {
  const source = readFileSync("client/src/pages/ImportBundle.tsx", "utf8");
  const [button] = source.match(/<Button(?:(?!<Button)[\s\S])*?onClick=\{handleUpload\}[\s\S]*?>/)!;
  expect(button).toMatch(/disabled=\{[^}]*\|\| !IMPORT_IS_CONNECTED\}/);
  expect(IMPORT_IS_CONNECTED).toBe(false);
});

it("no page opens an address the live server doesn't have, or says a timer runs", () => {
  const pages = readdirSync("client/src", { recursive: true, encoding: "utf8" })
    .filter(file => /\.tsx?$/.test(file) && !file.includes(".test."))
    .map(file => [file, readFileSync(join("client/src", file), "utf8")] as const);
  expect(pages.length).toBeGreaterThan(100);
  const using = (text: RegExp) => pages.filter(([, source]) => text.test(source)).map(([file]) => file);
  expect(using(/\/api\/cda\/export|\/api\/bundle\/download/)).toEqual([]);
  expect(using(/every 6 hours/)).toEqual([]);
});
