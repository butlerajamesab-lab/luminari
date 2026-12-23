import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  append_spoken_words,
  local_speech_support,
  speech_problem_message,
  speech_recognizer_class,
  type SpeechRecognizer,
} from "@/lib/speech-to-text";

type SpeakState = "idle" | "ask" | "downloading" | "listening";

interface SpeakButtonProps {
  value: string;
  on_change: (value: string) => void;
  max_length: number;
  disabled?: boolean;
}

/** Kept for the page's life, so a person who agreed isn't asked again at every question. */
let agreed_to_speech_service = false;

/**
 * Talk instead of type. Give it a new `key` for each answer: that ends the
 * session, so late words can't land in the next one. Words land in the text box for the person to read over;
 * nothing is sent. Speech is kept on the device where the browser can do that,
 * and the person is told and asked first where it can't.
 */
export function SpeakButton({ value, on_change, max_length, disabled = false }: SpeakButtonProps) {
  const [state, set_state] = useState<SpeakState>("idle");
  const [can_download, set_can_download] = useState(false);
  const [on_device, set_on_device] = useState(false);
  const [message, set_message] = useState<string | null>(null);
  const recognizer_ref = useRef<SpeechRecognizer | null>(null);
  const mounted_ref = useRef(true);
  const latest_ref = useRef({ value, on_change });
  latest_ref.current = { value, on_change };

  useEffect(() => {
    mounted_ref.current = true;
    return () => {
      mounted_ref.current = false;
      if (!recognizer_ref.current) return;
      recognizer_ref.current.onresult = null;
      recognizer_ref.current.abort();
    };
  }, []);

  const listen = (keep_on_device: boolean) => {
    const recognizer_class = speech_recognizer_class();
    if (!recognizer_class) return;
    const recognizer = new recognizer_class();
    recognizer.lang = navigator.language || "en-US";
    recognizer.continuous = true;
    recognizer.interimResults = false;
    if (keep_on_device) recognizer.processLocally = true;
    recognizer.onresult = event => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result.isFinal) continue;
        const next_value = append_spoken_words(latest_ref.current.value, result[0].transcript, max_length);
        latest_ref.current.value = next_value;
        latest_ref.current.on_change(next_value);
      }
    };
    recognizer.onerror = event => set_message(speech_problem_message(event.error));
    recognizer.onend = () => {
      recognizer_ref.current = null;
      if (mounted_ref.current) set_state("idle");
    };
    // The page can read replies aloud; don't let the microphone hear them.
    window.speechSynthesis?.cancel();
    recognizer_ref.current = recognizer;
    set_on_device(keep_on_device);
    set_message(null);
    try {
      recognizer.start();
      set_state("listening");
    } catch {
      recognizer_ref.current = null;
      set_state("idle");
      set_message(speech_problem_message("unknown"));
    }
  };

  const begin = async () => {
    set_message(null);
    const recognizer_class = speech_recognizer_class();
    if (!recognizer_class) {
      set_message("This browser can't turn speech into text. On a phone, tap the microphone on your keyboard instead.");
      return;
    }
    const support = await local_speech_support(recognizer_class, navigator.language || "en-US");
    if (!mounted_ref.current) return;
    if (support === "ready") return listen(true);
    if (agreed_to_speech_service) return listen(false);
    set_can_download(support === "can_download");
    set_state("ask");
  };

  const download_then_listen = async () => {
    const recognizer_class = speech_recognizer_class();
    if (!recognizer_class?.install) return;
    set_state("downloading");
    const installed = await recognizer_class
      .install({ langs: [navigator.language || "en-US"], processLocally: true })
      .catch(() => false);
    if (!mounted_ref.current) return;
    if (installed) return listen(true);
    set_can_download(false);
    set_state("ask");
    set_message("The download didn't work.");
  };

  return (
    <div className="space-y-2">
      {state === "listening" ? (
        <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={() => recognizer_ref.current?.stop()}>
          <Square className="h-4 w-4" aria-hidden="true" /> Stop listening
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 gap-2"
          onClick={begin}
          disabled={disabled || state === "downloading"}
        >
          <Mic className="h-4 w-4" aria-hidden="true" /> Speak
        </Button>
      )}

      {state === "ask" && (
        <div role="group" aria-label="Before you speak" className="space-y-3 rounded-md border border-border p-3 text-sm">
          <p>
            Your browser may send your voice to its own speech service to turn it into words. Lighthouse never gets the
            recording, only the words that appear in the box.
          </p>
          <div className="flex flex-wrap gap-2">
            {can_download && (
              <Button type="button" className="min-h-11" onClick={download_then_listen}>
                Download once and keep my voice on this device
              </Button>
            )}
            <Button type="button" variant="outline" className="min-h-11" onClick={() => { agreed_to_speech_service = true; listen(false); }}>
              Use the speech service
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => set_state("idle")}>
              Keep typing
            </Button>
          </div>
        </div>
      )}

      <p role="status" className="text-sm text-muted-foreground">
        {state === "listening" && (on_device
          ? "Listening. Your voice stays on this device. Read the words over before you send them."
          : "Listening. Read the words over before you send them.")}
        {state === "downloading" && "Getting speech ready on this device."}
        {message}
      </p>
    </div>
  );
}
