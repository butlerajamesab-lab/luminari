import { useState } from "react";
import { trpc } from "@/lib/trpc";

/** Opens a private source file. The link lasts a minute, so it is asked for on the click. */
export function PrivateSourceButton({ node_id }: { node_id: string }) {
  const utils = trpc.useUtils();
  const [failed, set_failed] = useState(false);

  async function open() {
    set_failed(false);
    // Opened during the click, or the browser blocks it as a pop-up.
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { url } = await utils.canonicalCore.graph_node_source_link.fetch({ node_id }, { staleTime: 0 });
      if (!url) throw new Error("no link");
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch {
      tab?.close();
      set_failed(true);
    }
  }

  return (
    <div>
      <button type="button" className="min-h-11 text-sm text-cyan-200 underline" onClick={() => void open()}>
        Open original source document
      </button>
      {failed && <p role="alert" className="text-xs">The document couldn't be opened. Sign in and try again.</p>}
    </div>
  );
}
