/**
 * PatternRegistryPanel.tsx
 *
 * Patterns counted from official records, from lighthousePatterns.counted.
 * Each one is a count beside its total, with its rule and source. No scores,
 * ranks or statements of cause. Admin only. Read-only.
 */

import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RefreshCw, Loader2 } from "lucide-react";

const ALL_PLACES = "ALL";

type place_count = { place_code: string; counted: number | null; total: number };

function CountBesideTotal({ place, unit }: { place: place_count | undefined; unit: string }) {
  if (!place) return <span className="text-slate-400">No count for this place</span>;
  if (place.counted === null) {
    return <span className="text-slate-300">Not raised by the source ({place.total.toLocaleString()} {unit})</span>;
  }
  return (
    <span>
      <span className="text-lg font-mono font-bold text-white">
        {place.counted.toLocaleString()} of {place.total.toLocaleString()}
      </span>{" "}
      <span className="text-slate-300">{unit}</span>
    </span>
  );
}

export function PatternRegistryPanel() {
  const [place_code, set_place_code] = useState(ALL_PLACES);
  const { data, isLoading, isFetching, error, refetch } = trpc.lighthousePatterns.counted.useQuery(undefined, {
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12" role="status" aria-label="Loading patterns">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }
  if (error) {
    const is_admin_only = error.data?.code === "FORBIDDEN" || error.data?.code === "UNAUTHORIZED";
    return (
      <div className="text-center py-12 text-slate-300 text-sm space-y-3">
        <p>{is_admin_only ? "These patterns are open to admins only for now." : "The patterns could not be loaded."}</p>
        {!is_admin_only && (
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            Load again
          </Button>
        )}
      </div>
    );
  }

  const patterns = data?.patterns ?? [];
  if (patterns.length === 0) {
    return <div className="text-center py-12 text-slate-300 text-sm">No patterns have been loaded yet.</div>;
  }
  const place_codes = [...new Set(patterns.flatMap((pattern) => pattern.places.map((place) => place.place_code)))]
    .filter((code) => code !== ALL_PLACES)
    .sort();

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-300">
        Each pattern is the same count applied the same way in every place. It does not say why something happened.
      </p>

      <div className="flex items-center gap-3">
        <Select value={place_code} onValueChange={set_place_code}>
          <SelectTrigger className="w-44 bg-slate-900 border-slate-700 text-sm" aria-label="Place">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_PLACES}>All places</SelectItem>
            {place_codes.map((code) => (
              <SelectItem key={code} value={code}>{code}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          className="ml-auto border-slate-700 text-slate-300 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <ul className="space-y-2">
        {patterns.map((pattern) => {
          const find_place = (code: string) => pattern.places.find((place) => place.place_code === code);
          const all_places = find_place(ALL_PLACES);
          return (
            <li key={pattern.pattern_key}>
              <Card className="bg-slate-900/60 border-slate-700/50">
                <CardContent className="pt-4 pb-4 space-y-1.5">
                  <div className="flex items-start gap-2 flex-wrap">
                    <h3 className="text-sm font-medium text-white">{pattern.name.replace(" (candidate)", "")}</h3>
                    {pattern.is_candidate && (
                      <Badge variant="outline" className="text-xs text-amber-300 border-amber-500/40">Candidate</Badge>
                    )}
                  </div>
                  <p className="text-sm">
                    <CountBesideTotal place={find_place(place_code)} unit={pattern.unit} />
                  </p>
                  {place_code !== ALL_PLACES && all_places && all_places.counted !== null && (
                    <p className="text-xs text-slate-400">
                      All places: {all_places.counted.toLocaleString()} of {all_places.total.toLocaleString()}
                    </p>
                  )}
                  {pattern.missing_piece && (
                    <p className="text-xs text-amber-200">Still missing: {pattern.missing_piece}</p>
                  )}
                  {pattern.note && <p className="text-xs text-slate-400">Note: {pattern.note}</p>}
                  <p className="text-xs text-slate-400 break-words">
                    {pattern.subject} · {pattern.source_name}, {pattern.source_release} · Rule {pattern.pattern_id}, written{" "}
                    {pattern.rules_written_on}: {pattern.count_rule} over {pattern.total_rule}
                  </p>
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
