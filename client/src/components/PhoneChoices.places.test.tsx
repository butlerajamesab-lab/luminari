import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Router } from "wouter";

const OFFICE_FIRST = "406-443-7794 (office) · National DV Hotline: 800-799-7233 (24/7) · Text START to 88788";
const entries = vi.hoisted(() => ({ rows: [] as any[] }));

/** Every folded list starts open, because nothing can be pressed here. */
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return { ...react, useState: (first: unknown) => react.useState(first === false ? true : first) };
});
vi.mock("@/core/hooks/useAuth", () => ({ useAuth: () => ({ user: { role: "admin" }, isAuthenticated: true }) }));
vi.mock("@/lib/trpc", () => {
  const answers: Record<string, () => unknown> = {
    "resourceDirectory.search": () => ({ total: 1, total_is_exact: true, items: entries.rows.map(phones => ({
      resource_entity_id: "1", resource_name: "Made-up office", contacts: phones.map((contact_value: string, at: number) => ({ contact_point_id: String(at), contact_type: at ? "hotline" : "phone", contact_value })),
    })) }),
    "lighthouse.map.nearby": () => ({ resources: entries.rows.map(phones => ({ name: "Made-up office", type: "program", stateCode: "MT", phone: phones.join(" | ") })) }),
  };
  const node = (path: string[]): any => new Proxy({}, { get: (_target, name: string) =>
    name === "useQuery" ? () => ({ data: answers[path.join(".")]?.(), isLoading: false })
      : name === "useMutation" ? () => ({ mutate() {}, mutateAsync: async () => ({}) }) : node([...path, name]) });
  return { trpc: node([]) };
});

import MapIntakePanel from "@/pages/MapIntakePanel";
import { ResourceDirectory } from "./ResourceDirectory";

const places = {
  "the list inside a case": () => <ResourceDirectory pipelineType="housing" />,
  "the map's panel": () => <MapIntakePanel lat={46} lng={-112} onClose={() => {}} onNavigate={() => {}} isAuthenticated />,
};
const call_links = (place: () => JSX.Element, ...phones: string[][]) => {
  entries.rows = phones;
  const markup = renderToStaticMarkup(<Router ssrPath="/">{place()}</Router>);
  return [...markup.matchAll(/<a href="((?:tel|sms):[^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, inside]) => [href, inside.replace(/<[^>]*>/g, "").trim()]);
};

it.each(Object.entries(places))("%s offers each number with its own words, the hotline first", (_name, place) => {
  expect(call_links(place, [OFFICE_FIRST])).toEqual([
    ["tel:+18007997233", "National DV Hotline (24/7) 800-799-7233"],
    ["tel:+14064437794", "office 406-443-7794"],
    ["sms:88788", "Text START to 88788"],
  ]);
});

it.each(Object.entries(places))("%s keeps its one button for an entry with one number", (_name, place) => {
  const [[href, words], ...more] = call_links(place, ["406-443-7794 (office)"]);
  expect(href).toBe("tel:+14064437794");
  expect(["Call", ""]).toContain(words);
  expect(more).toEqual([]);
});

it("the list inside a case reads every phone row of an entry", () => {
  expect(call_links(places["the list inside a case"], ["406-443-7794", "Crisis line 800-273-8255"])).toEqual([
    ["tel:+18002738255", "Crisis line 800-273-8255"], ["tel:+14064437794", "406-443-7794"],
  ]);
});
