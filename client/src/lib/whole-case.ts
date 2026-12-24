export type WholeCaseResult = { files_in_case: number; files_included: number; problems: string[]; notes: string[] };

export const WHOLE_CASE_NOT_FINISHED = "The download didn't finish, so nothing was saved to your device. Your case hasn't changed. Try again.";

/**
 * Opens the zip before it is saved. A download that broke off has no list of
 * contents at its end, so it can't be opened and is never handed over as whole.
 */
export async function read_whole_case(zip: Blob | ArrayBuffer | Uint8Array): Promise<WholeCaseResult> {
  try {
    const { default: JSZip } = await import("jszip");
    const opened = await JSZip.loadAsync(zip);
    const data = JSON.parse(await opened.file("Your case.json")!.async("string")) as { contract?: string; result?: WholeCaseResult };
    if (data.contract !== "lighthouse.whole-case.v1" || !data.result || !opened.file("Open this first.html")) throw new Error("not a whole case");
    return data.result;
  } catch {
    throw new Error(WHOLE_CASE_NOT_FINISHED);
  }
}

/** Asks for the case in the request body, so its number is in no address. */
export async function fetch_whole_case(case_id: number): Promise<{ zip: Blob; file_name: string; result: WholeCaseResult }> {
  let response: Response;
  try {
    response = await fetch("/api/export/whole-case", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ case_id }),
    });
  } catch {
    throw new Error("Lighthouse didn't answer. Check your connection, then try again.");
  }
  if (!response.ok) {
    const answer = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new Error(typeof answer?.error === "string" ? answer.error : "Lighthouse couldn't make your download just now. Try again in a few minutes.");
  }
  const zip = await response.blob().catch(() => { throw new Error(WHOLE_CASE_NOT_FINISHED); });
  const result = await read_whole_case(zip);
  const file_name = /filename="(my-files-[\d-]+\.zip)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "my-files.zip";
  return { zip, file_name, result };
}
