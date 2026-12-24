import { useState } from "react";
import { useAuth } from "@/core/hooks/useAuth";
import { trpc } from "@/lib/trpc";

/** Opens a private source file for the admin. The link lasts a minute, so it is asked for on the click. */
export function PrivateSourceButton({ node_id, source_name }: { node_id: string; source_name: string }) {
  const { user, isAuthenticated: signed_in } = useAuth();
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

  if (!signed_in || user?.role !== "admin") {
    return <p className="text-xs text-muted-foreground break-words">The original file isn't open to view yet: {source_name}</p>;
  }

  return (
    <div>
      <button type="button" className="min-h-11 text-sm text-cyan-200 underline" onClick={() => void open()}>
        Open original source document
      </button>
      {failed && <p role="alert" className="text-xs">The document couldn't be opened. Please try again.</p>}
    </div>
  );
}
