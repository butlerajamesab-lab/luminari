import { useState } from "react";
import { useLocation } from "wouter";
import { DISTRICT_OF_COLUMBIA, US_STATES, US_TERRITORIES } from "@shared/jurisdiction-substrate";

const PLACES = [...US_STATES, DISTRICT_OF_COLUMBIA, ...US_TERRITORIES];

/**
 * Stands where the state alerts box was. That box read per-state files that
 * were never deployed, so every state came up blank.
 */
export function StateHelpLookup() {
  const [state_code, set_state_code] = useState("");
  const [, navigate] = useLocation();
  return (
    <section aria-labelledby="state-help" className="mb-10 space-y-4 rounded-lg border border-white/15 bg-white/5 p-6 text-[#f5f0e6]">
      <h2 id="state-help" className="text-xl font-semibold">Who can help, and by when</h2>
      <p className="text-base leading-relaxed">Pick your state, then what is happening. You'll see who to call and the time limits, with the source of each.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium">State or territory
          <select
            className="mt-1 block min-h-11 w-64 max-w-full rounded-md border border-white/20 bg-[#0c0f14] px-3 text-base"
            value={state_code}
            onChange={event => set_state_code(event.target.value)}
          >
            <option value="">Choose one</option>
            {PLACES.map(place => <option key={place.code} value={place.code}>{place.name}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="min-h-11 rounded-md border border-white/20 px-4 text-base font-medium hover:underline"
          onClick={() => navigate(state_code ? `/find-help?state=${state_code}` : "/find-help")}
        >
          Find help
        </button>
      </div>
    </section>
  );
}
