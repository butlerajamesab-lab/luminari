import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetch_whole_case, type WholeCaseResult } from "@/lib/whole-case";

type Shown = { state: "ready" } | { state: "making" } | { state: "saved"; file_name: string; result: WholeCaseResult } | { state: "failed"; why: string };

/** What the page says after a download: complete only when it is. */
export function WholeCaseAnswer({ shown }: { shown: Shown }) {
  if (shown.state === "failed") return <p>{shown.why}</p>;
  if (shown.state !== "saved") return null;
  const { files_in_case, problems, notes } = shown.result;
  return (
    <>
      <p>
        Saved as {shown.file_name}. {problems.length > 0 ? "Something isn't in it:" : files_in_case === 0 ? "Everything in this case is in it. There were no files to include." : `Everything in this case is in it, with ${files_in_case === 1 ? "your 1 file" : `all ${files_in_case} files`}.`}
      </p>
      {problems.length > 0 && <ul className="list-disc space-y-1 pl-5">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul>}
      {notes.length > 0 && <><p>Before you give it to anyone:</p><ul className="list-disc space-y-1 pl-5">{notes.map(note => <li key={note}>{note}</li>)}</ul></>}
      <p>Unzip it, then open the page named "Open this first".</p>
    </>
  );
}

export function WholeCaseDownload({ case_id }: { case_id: number }) {
  const [shown, set_shown] = useState<Shown>({ state: "ready" });
  const make = async () => {
    set_shown({ state: "making" });
    try {
      const { zip, file_name, result } = await fetch_whole_case(case_id);
      const address = URL.createObjectURL(zip);
      const link = document.createElement("a");
      link.href = address;
      link.download = file_name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(address), 60_000);
      set_shown({ state: "saved", file_name, result });
    } catch (error) {
      set_shown({ state: "failed", why: error instanceof Error ? error.message : "The download didn't finish. Try again." });
    }
  };
  const is_making = shown.state === "making";
  return (
    <section aria-labelledby="whole-case-title" className="space-y-3 rounded-lg border border-primary/40 bg-card p-4 sm:p-6">
      <h2 id="whole-case-title" className="text-lg font-semibold">Your whole case</h2>
      <p className="text-sm text-muted-foreground">
        One zip file with your original files, what you wrote, your letters and lists, and what was found. It opens without the internet and without an account.
      </p>
      <p className="text-sm text-muted-foreground">Anyone who can use this device can open the file once it's saved here.</p>
      <Button className="h-auto min-h-11 w-full gap-2 whitespace-normal sm:w-auto" onClick={make} disabled={is_making}>
        {is_making ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
        {is_making ? "Making your download. Keep this page open." : "Download my whole case"}
      </Button>
      <div role="status" className="space-y-2 text-sm"><WholeCaseAnswer shown={shown} /></div>
    </section>
  );
}
