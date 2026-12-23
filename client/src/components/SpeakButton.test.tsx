// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SpeakButton } from "./SpeakButton";

it("ends the session when the answer changes, so late words don't reach the next one", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const started: FakeRecognizer[] = [];
  class FakeRecognizer {
    static available = async () => "available";
    static install = async () => true;
    onresult: ((event: unknown) => void) | null = null;
    onend: (() => void) | null = null;
    abort = vi.fn();
    start() { started.push(this); }
    stop() {}
  }
  vi.stubGlobal("SpeechRecognition", FakeRecognizer);
  const say = (words: string) => started[0].onresult?.({
    resultIndex: 0,
    results: [Object.assign([{ transcript: words }], { isFinal: true })],
  });
  const first = vi.fn();
  const second = vi.fn();
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(<SpeakButton key="1" value="" on_change={first} max_length={100} />));
  await act(async () => document.querySelector("button")!.click());
  say("I was evicted");
  expect(first).toHaveBeenCalledWith("I was evicted");

  await act(async () => root.render(<SpeakButton key="2" value="" on_change={second} max_length={100} />));
  expect(started[0].abort).toHaveBeenCalled();
  say("late words");
  expect(second).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
