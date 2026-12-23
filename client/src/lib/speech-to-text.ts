/**
 * Speech to text through the browser's own SpeechRecognition.
 * Lighthouse never receives the recording: the browser hands back words.
 */
export interface SpeechRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type LocalSupportOptions = { langs: string[]; processLocally: true };

interface SpeechRecognizerClass {
  new (): SpeechRecognizer;
  available?(options: LocalSupportOptions): Promise<string>;
  install?(options: LocalSupportOptions): Promise<boolean>;
}

export type LocalSpeechSupport = "ready" | "can_download" | "no";

export function speech_recognizer_class(): SpeechRecognizerClass | null {
  const scope = globalThis as { SpeechRecognition?: SpeechRecognizerClass; webkitSpeechRecognition?: SpeechRecognizerClass };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** Whether this browser can turn speech into text without sending it anywhere. */
export async function local_speech_support(recognizer: SpeechRecognizerClass, lang: string): Promise<LocalSpeechSupport> {
  if (!recognizer.available || !recognizer.install) return "no";
  try {
    const status = await recognizer.available({ langs: [lang], processLocally: true });
    if (status === "available") return "ready";
    return status === "downloadable" || status === "downloading" ? "can_download" : "no";
  } catch {
    return "no";
  }
}

export function append_spoken_words(current: string, spoken: string, max_length: number): string {
  const words = spoken.trim();
  if (!words) return current;
  const separator = current && !/\s$/.test(current) ? " " : "";
  return `${current}${separator}${words}`.slice(0, max_length);
}

export function speech_problem_message(error: string): string | null {
  switch (error) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "The microphone or speech service is blocked in this browser. Allow the microphone for this site in your browser's settings, or keep typing.";
    case "audio-capture":
      return "No microphone was found. Plug one in or keep typing.";
    case "no-speech":
      return "Nothing was heard. Press Speak to try again.";
    case "network":
      return "The speech service couldn't be reached. Try again, or keep typing.";
    default:
      return "Speech stopped working. What you have so far is still in the box.";
  }
}
