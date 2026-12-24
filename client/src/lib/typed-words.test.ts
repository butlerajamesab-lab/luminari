import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { clear_held_words, hand_over_words, held_words } from "./typed-words";

/** Address fields that could carry a person's own words. */
const WORD_FIELDS = "situation|description|query|q|search|text|words|story|narrative|message|problem_description|problem_context|address|note|notes|topic";
const IN_A_LINK = new RegExp(`[?&](?:${WORD_FIELDS})=(?:\\$\\{|["'\`]\\s*\\+)`);
const SET_ON_ONE = new RegExp(`\\.(?:set|append)\\(\\s*["'\`](?:${WORD_FIELDS})["'\`]`);
const BUILT_AS_ONE = new RegExp(`URLSearchParams\\(\\{[^}]*\\b(?:${WORD_FIELDS})\\s*:`);
/** A sentence spoken as the person, written out in a link: `=I%20was`, `=My+landlord`, or `=${...(`I need`. */
const THEIR_SENTENCE_IN_A_LINK = /[?&]\w+=(?:\$\{[^}]*?["'`])?(?:I|My|We|Our)(?:%20|\+|\s)/i;
const LOOKUP_IN_ADDRESS = /\/api\/trpc\/[^"'`\s]*\?/;

/** Every place that still puts one of those fields in an address, and why it isn't a person's own words. */
const NOT_THEIR_WORDS: Record<string, { count: number; why: string }> = {
  "client/src/components/StoryHelpCard.tsx": { count: 1, why: "the key of the situation picked on Welcome" },
  "client/src/lib/help-links.ts": { count: 1, why: "the key of the situation picked on Welcome" },
  "client/src/pages/HelpForLink.tsx": { count: 1, why: "the key of the situation picked on Welcome" },
  "client/src/pages/FindHelp.tsx": { count: 1, why: "the key of the situation picked on Welcome" },
  "client/src/pages/GuidedIntake.tsx": { count: 1, why: "the key of the pipeline picked" },
  "client/src/pages/CategoryLanding.tsx": { count: 1, why: "the key of the pipeline picked" },
  "client/src/pages/Lighthouse.tsx": { count: 1, why: "our own label for the letter picked" },
  "client/src/components/ResourceDirectory.tsx": { count: 1, why: "our own search for the case's pipeline" },
  "client/src/components/benefits/BenefitsResourceSections.tsx": { count: 1, why: "our own search for the section" },
  "client/src/pages/ResourceDirectory.tsx": { count: 1, why: "only a search another of our pages linked to, never one typed here" },
  "client/public/civicmap.html": { count: 1, why: "the name of the resource picked on the map" },
  "client/src/pages/DocketRoom.tsx": { count: 1, why: "a search for a bill" },
};

const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
  const path = join(folder, entry.name);
  return entry.isDirectory() ? files(path) : /\.(tsx?|html|js)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
});
const sources = [...files("client/src"), ...files("client/public")];

describe("no page puts typed words in an address", () => {
  it("knows every link that carries a field of words, and none of them is a person's own", () => {
    const found: Record<string, number> = {};
    for (const file of sources) {
      const code = readFileSync(file, "utf8");
      const count = [IN_A_LINK, SET_ON_ONE, BUILT_AS_ONE]
        .reduce((sum, pattern) => sum + (code.match(new RegExp(pattern, "g"))?.length ?? 0), 0);
      if (count) found[file] = count;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(NOT_THEIR_WORDS).map(([file, entry]) => [file, entry.count])));
  });

  it("has no sentence about the person written into a link", () => {
    expect("/intake?situation=I%20was%20held").toMatch(THEIR_SENTENCE_IN_A_LINK);
    expect("/intake?situation=${encodeURIComponent(`I need help with ${label}`)}").toMatch(THEIR_SENTENCE_IN_A_LINK);
    expect(sources.filter(file => THEIR_SENTENCE_IN_A_LINK.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("never writes a lookup's input into its address", () => {
    expect(sources.filter(file => LOOKUP_IN_ADDRESS.test(readFileSync(file, "utf8")))).toEqual([]);
    const makes_a_client = sources.filter(file => /httpBatchLink|httpLink\b|httpBatchStreamLink/.test(readFileSync(file, "utf8")));
    expect(makes_a_client).toEqual(["client/src/lib/trpc-links.ts"]);
  });
});

describe("words handed from one page to the next", () => {
  beforeEach(clear_held_words);

  it("reach only the page they were meant for, and are gone once cleared", () => {
    hand_over_words("benefits", "my made-up story");
    expect(held_words("lumensend")).toBeNull();
    expect(held_words("benefits")).toBe("my made-up story");
    clear_held_words();
    expect(held_words("benefits")).toBeNull();
  });

  it("carry the state typed on Resolve to Structural Diagnostics without the address", () => {
    const resolve_page = readFileSync("client/src/pages/CaseResolutionLens.tsx", "utf8");
    expect(resolve_page).toContain('hand_over_words("diagnostics", jurisdiction)');
    expect(resolve_page).not.toMatch(/\.set\("jurisdiction"/);
  });

  it("are never put in saved storage", () => {
    const code = readFileSync("client/src/lib/typed-words.ts", "utf8");
    expect(code).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB/);
  });
});
