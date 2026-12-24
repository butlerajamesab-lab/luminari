// @ts-nocheck
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Database,
  Network,
  RefreshCw,
  Radio,
  FileText,
  Globe,
  GitBranch,
  AlertTriangle,
} from "lucide-react";

/** A count that wasn't read is unknown. It is never shown as 0. */
export function count_or_unknown(value: unknown): string {
  return value == null ? "Unknown" : Number(value).toLocaleString();
}

function MetricTile({ label, value, icon, color }: { label: string; value: string | number | null | undefined; icon: React.ReactNode; color: string }) {
  const colorMap: Record<string, string> = {
    blue: "text-blue-400 bg-blue-500/10 border-blue-500/20",
    emerald: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    violet: "text-violet-400 bg-violet-500/10 border-violet-500/20",
    orange: "text-orange-400 bg-orange-500/10 border-orange-500/20",
    amber: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    red: "text-red-400 bg-red-500/10 border-red-500/20",
  };
  return (
    <div className={`p-3 rounded-lg border ${colorMap[color] ?? colorMap.blue}`}>
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
      <div className="text-lg font-bold font-mono">{count_or_unknown(value)}</div>
    </div>
  );
}

export function CanonicalSpineDashboard() {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const stateQuery = trpc.canonicalCore.currentState.useQuery(undefined, {
    refetchInterval: 30000,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });
  const nodesQuery = trpc.canonicalCore.graphNodes.useQuery({ limit: 16 }, {
    enabled: stateQuery.isFetched,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  const edgesQuery = trpc.canonicalCore.graphEdges.useQuery({ limit: 16, semanticOnly: true }, {
    enabled: nodesQuery.isFetched,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  const unresolvedQuery = trpc.canonicalCore.unresolvedRelationships.useQuery({ limit: 8 }, {
    enabled: edgesQuery.isFetched,
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });

  const state = stateQuery.data;
  const nodes = nodesQuery.data ?? [];
  const edges = edgesQuery.data ?? [];
  const unresolved = unresolvedQuery.data ?? [];
  // The answer lists only the domains that hold signals, so a missing one is a real 0.
  const domain_count = (domain: string) => state?.signal_domains && (state.signal_domains[domain] ?? 0);

  const refreshAll = async () => {
    setIsRefreshing(true);
    try {
      // These samples share the current civic-object boundary. Refresh them
      // sequentially so Mission Control cannot recreate the production timeout.
      await stateQuery.refetch();
      await nodesQuery.refetch();
      await edgesQuery.refetch();
      await unresolvedQuery.refetch();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <Network className="h-5 w-5 text-violet-400" />
            Canonical Spine — Current Civic Graph
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            Current reconciled civic objects plus source-declared relationships. Graph participation is a navigation layer, never a publication gate.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={refreshAll} disabled={isRefreshing}>
          <RefreshCw className={`h-3 w-3 mr-1 ${isRefreshing ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <MetricTile label="Source Artifacts" value={state?.source_artifacts} icon={<FileText className="h-4 w-4" />} color="blue" />
        <MetricTile label="Candidates" value={state?.candidate_records} icon={<Database className="h-4 w-4" />} color="blue" />
        <MetricTile label="Current Civic Objects" value={state?.current_civic_objects} icon={<Globe className="h-4 w-4" />} color="emerald" />
        <MetricTile label="Graph Nodes" value={state?.graph_nodes} icon={<Network className="h-4 w-4" />} color="violet" />
        <MetricTile label="Structural Edges" value={state?.structural_graph_edges} icon={<GitBranch className="h-4 w-4" />} color="orange" />
        <MetricTile label="Semantic Edges" value={state?.semantic_graph_edges} icon={<GitBranch className="h-4 w-4" />} color="emerald" />
        <MetricTile label="Unresolved Links" value={state?.unresolved_relationships} icon={<AlertTriangle className="h-4 w-4" />} color="red" />
        <MetricTile label="Current Signals" value={state?.current_signals} icon={<Radio className="h-4 w-4" />} color="amber" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card className="bg-card/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Current Object / Signal State</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <MetricTile label="Typed Ready" value={state?.typed_ready} icon={<Database className="h-3 w-3" />} color="emerald" />
              <MetricTile label="Jurisdiction Ready" value={state?.jurisdiction_ready} icon={<Globe className="h-3 w-3" />} color="blue" />
              <MetricTile label="Held / Unresolved" value={state?.unresolved_or_held} icon={<AlertTriangle className="h-3 w-3" />} color="red" />
              <MetricTile label="Jurisdictions" value={state?.jurisdictions} icon={<Globe className="h-3 w-3" />} color="violet" />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Resources</span><div className="font-mono text-emerald-400">{count_or_unknown(state?.resources)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Programs</span><div className="font-mono text-emerald-400">{count_or_unknown(state?.programs)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Legal Authorities</span><div className="font-mono text-blue-400">{count_or_unknown(state?.legal_authorities)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Workflows</span><div className="font-mono text-orange-400">{count_or_unknown(state?.workflows)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Agencies / Oversight</span><div className="font-mono text-violet-400">{count_or_unknown(state?.agencies)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Contacts</span><div className="font-mono text-blue-400">{count_or_unknown(state?.contacts)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Documents</span><div className="font-mono">{count_or_unknown(state?.documents)}</div></div>
              <div className="p-2 rounded bg-muted/30"><span className="text-muted-foreground">Findings</span><div className="font-mono">{count_or_unknown(state?.findings)}</div></div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <div className="p-2 rounded border border-border/50"><span className="text-muted-foreground">Intake Signals</span><div className="font-mono">{count_or_unknown(domain_count("intake"))}</div></div>
              <div className="p-2 rounded border border-border/50"><span className="text-muted-foreground">Legal Patterns</span><div className="font-mono">{count_or_unknown(domain_count("legal"))}</div></div>
              <div className="p-2 rounded border border-border/50"><span className="text-muted-foreground">Live Data Signals</span><div className="font-mono text-emerald-400">{count_or_unknown(domain_count("live_data"))}</div></div>
              <div className="p-2 rounded border border-border/50"><span className="text-muted-foreground">Convergences</span><div className="font-mono">{count_or_unknown(domain_count("convergence"))}</div></div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-card/50">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-emerald-400" /> Source-Declared Connections — Sample
              </CardTitle>
              <Badge variant="outline" className="text-xs">
                {count_or_unknown(state?.semantic_graph_edges)} semantic edges
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {edgesQuery.isLoading ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Loading semantic graph edges…</p>
            ) : edgesQuery.isError ? (
              <p role="alert" className="text-xs text-amber-300 py-4 text-center">This list couldn't be read just now. How many there are is unknown. Press Refresh to try again.</p>
            ) : edges.length === 0 ? (
              <p className="text-xs text-red-300 py-4 text-center">No semantic graph edges returned. Structural source/jurisdiction tethers do not count as civic relationships.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {edges.map((edge: any) => (
                  <div key={edge.edge_id} className="p-2 rounded bg-background/50 border border-border/50 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium">{edge.from_label ?? edge.from_node_id}</span>
                      <span className="text-muted-foreground">→</span>
                      <Badge variant="outline" className="text-[10px]">{edge.edge_type}</Badge>
                      <span className="text-muted-foreground">→</span>
                      <span className="font-medium">{edge.to_label ?? edge.to_node_id}</span>
                    </div>
                    <div className="mt-1 text-[10px] text-muted-foreground font-mono">
                      {edge.evidence_state} · {edge.metadata?.match_strategy ?? "exact source declaration"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card className="bg-card/50">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <Network className="h-4 w-4 text-violet-400" /> Current Civic Nodes — Sample
              </CardTitle>
              <Badge variant="outline" className="text-xs">
                {count_or_unknown(state?.graph_object_nodes)} object nodes
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {nodesQuery.isLoading ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Loading derived graph nodes…</p>
            ) : nodesQuery.isError ? (
              <p role="alert" className="text-xs text-amber-300 py-4 text-center">This list couldn't be read just now. How many there are is unknown. Press Refresh to try again.</p>
            ) : nodes.length === 0 ? (
              <p className="text-xs text-red-300 py-4 text-center">No derived graph nodes returned. This is a canonical-spine failure, not an invitation to add nodes manually.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {nodes.map((node: any) => (
                  <div key={node.node_id} className="p-2 rounded bg-background/50 border border-border/50 text-xs">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-medium truncate">{node.label}</span>
                      <Badge variant="outline" className="text-[10px] shrink-0">{node.node_type}</Badge>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                      <span>{node.jurisdiction_code ?? "national / unresolved"}</span>
                      <span>{node.node_origin}</span>
                      <span>{node.node_state}</span>
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground mt-1 truncate">{node.node_id}</div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-card/50">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" /> Unresolved Relationship Declarations
              </CardTitle>
              <Badge variant="outline" className="text-xs">
                {count_or_unknown(state?.unresolved_relationships)} held
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {unresolvedQuery.isLoading ? (
              <p className="text-xs text-muted-foreground py-4 text-center">Loading unresolved relationship declarations…</p>
            ) : unresolvedQuery.isError ? (
              <p role="alert" className="text-xs text-amber-300 py-4 text-center">This list couldn't be read just now. How many there are is unknown. Press Refresh to try again.</p>
            ) : unresolved.length === 0 ? (
              <p className="text-xs text-emerald-300 py-4 text-center">No unresolved source-declared relationships in the current projection.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {unresolved.map((item: any) => (
                  <div key={item.declaration_id} className="p-2 rounded bg-background/50 border border-amber-500/20 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{item.from_label ?? item.from_node_id}</span>
                      <Badge variant="outline" className="text-[10px]">{item.resolution_state}</Badge>
                    </div>
                    <div className="mt-1 text-muted-foreground">
                      {item.intended_edge_type} → <span className="font-mono">{item.target_reference}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="text-xs text-muted-foreground border border-border/50 rounded-lg p-3">
        Total graph edges: <span className="font-mono">{count_or_unknown(state?.graph_edges)}</span> = structural provenance/jurisdiction edges <span className="font-mono">{count_or_unknown(state?.structural_graph_edges)}</span> + source-declared semantic edges <span className="font-mono">{count_or_unknown(state?.semantic_graph_edges)}</span>. Unresolved declarations remain held rather than guessed. Legacy manual world nodes: <span className="font-mono">{count_or_unknown(state?.legacy_manual_world_nodes)}</span>.
      </div>
    </div>
  );
}
