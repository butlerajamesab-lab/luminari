/** Shown in place of steps when a workflow has none that have been checked. */
export function WorkflowWithoutSteps({ domain }: { domain?: string | null }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p>No checked steps are stored for this workflow yet.</p>
      {domain === "domestic_violence" && (
        <p>
          In danger right now? <a href="tel:911" className="underline">Call 911</a>. The National Domestic Violence
          Hotline is free, confidential and open 24 hours a day: <a href="tel:+18007997233" className="underline">call
          800-799-7233</a> or text START to 88788.
        </p>
      )}
    </div>
  );
}
