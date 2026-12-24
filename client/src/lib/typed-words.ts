import { useEffect, useState } from "react";

/**
 * Hands what a person typed from one page to the next inside this tab.
 *
 * The words are held in memory only: not in the address, and not in saved storage.
 * The page they were meant for takes them once, and then they are gone from here.
 */
export type WordsFor = "benefits" | "resolve" | "intake" | "lumensend" | "diagnostics";
let held: { page: WordsFor; words: string } | null = null;

export function hand_over_words(page: WordsFor, words: string): void {
  held = { page, words };
}

export function held_words(page: WordsFor): string | null {
  return held?.page === page ? held.words : null;
}

export function clear_held_words(): void {
  held = null;
}

/**
 * The words handed to this page. An older saved link may still carry them as
 * `situation`: the page passes what it read there, and this takes them out of the
 * address and this tab's history.
 */
export function use_handed_words(page: WordsFor, from_old_link?: string | null): string {
  const [words] = useState(() => held_words(page) ?? from_old_link ?? "");
  useEffect(() => {
    clear_held_words();
    if (from_old_link === undefined) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("situation")) return;
    params.delete("situation");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    // Once, when the page opens.
  }, []);
  return words;
}

/** The value once typing pauses, so a search box asks once instead of on every key. */
export function use_settled<T>(value: T, wait_ms = 400): T {
  const [settled, set_settled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => set_settled(value), wait_ms);
    return () => clearTimeout(timer);
  }, [value, wait_ms]);
  return settled;
}
