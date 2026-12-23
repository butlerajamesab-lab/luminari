import { describe, expect, it } from "vitest";
import { append_spoken_words, local_speech_support, speech_problem_message } from "./speech-to-text";

const browser = (status: string | Error) => ({
  available: async () => { if (status instanceof Error) throw status; return status; },
  install: async () => true,
}) as unknown as Parameters<typeof local_speech_support>[0];

describe("speech to text", () => {
  it("adds spoken words after what is already typed and respects the limit", () => {
    expect(append_spoken_words("", " my pay is short ", 100)).toBe("my pay is short");
    expect(append_spoken_words("In May", "my pay stopped", 100)).toBe("In May my pay stopped");
    expect(append_spoken_words("In May\n", "my pay stopped", 100)).toBe("In May\nmy pay stopped");
    expect(append_spoken_words("In May", "my pay stopped", 10)).toBe("In May my ");
    expect(append_spoken_words("In May", "  ", 100)).toBe("In May");
  });

  it("claims the voice stays on the device only when the browser says it can", async () => {
    expect(await local_speech_support(browser("available"), "en-US")).toBe("ready");
    expect(await local_speech_support(browser("downloadable"), "en-US")).toBe("can_download");
    expect(await local_speech_support(browser("unavailable"), "en-US")).toBe("no");
    expect(await local_speech_support(browser(new SyntaxError("bad tag")), "xx")).toBe("no");
    expect(await local_speech_support({} as Parameters<typeof local_speech_support>[0], "en-US")).toBe("no");
  });

  it("tells the person what to do when it fails, and stays quiet when they stop it", () => {
    expect(speech_problem_message("not-allowed")).toContain("keep typing");
    expect(speech_problem_message("aborted")).toBeNull();
  });
});

it("gives the Speak button a new key for each answer, so a session can't run into the next one", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const page of ["GuidedIntake", "Intake"]) {
    expect(await readFile(new URL(`../pages/${page}.tsx`, import.meta.url), "utf8")).toMatch(/<SpeakButton key=\{/);
  }
});
