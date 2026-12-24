import { AfterSignIn } from "@/components/SignInNotice";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  FileText,
  Loader2,
  Replace,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { useCase } from "@/contexts/CaseContext";
import { trpc } from "@/lib/trpc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import ReplaceDocumentModalV2 from "@/components/ReplaceDocumentModalV2";

type ResolutionModal =
  | { type: "none" }
  | { type: "replace"; docId: number; docName: string; caseId: number }
  | { type: "corrupted" | "excluded"; docId: number; docName: string };

function Metric({ label, value, tone = "default" }: {
  label: string;
  value: number;
  tone?: "default" | "good" | "bad";
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold ${tone === "good" ? "text-emerald-400" : tone === "bad" ? "text-red-400" : ""}`}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

export default function IntegrityDashboard() {
  const { currentCaseId } = useCase();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [modal, setModal] = useState<ResolutionModal>({ type: "none" });
  const [reason, setReason] = useState("");

  const integrity = trpc.analyze.getIntakeIntegrityProjection.useQuery(
    { caseId: currentCaseId! },
    { enabled: !!currentCaseId, refetchInterval: 30000, retry: false },
  );
  const semanticCoverage = trpc.analyze.getIntakeSourceSemanticCoverage.useQuery(
    { caseId: currentCaseId! },
    { enabled: !!currentCaseId, refetchInterval: 30000, retry: false },
  );
  const documents = trpc.documents.list.useQuery(
    { caseId: currentCaseId! },
    { enabled: !!currentCaseId },
  );

  const documentById = useMemo(
    () => new Map((documents.data ?? []).map(document => [document.id, document])),
    [documents.data],
  );

  const invalidate = () => {
    void utils.documents.list.invalidate();
    void utils.documents.listResolved.invalidate();
    void utils.analyze.getIntakeIntegrityProjection.invalidate();
    void utils.analyze.getIntakeSourceSemanticCoverage.invalidate();
    void utils.analyze.getIntakeSpineStatus.invalidate();
  };

  const markCorrupted = trpc.documents.markCorrupted.useMutation({
    onSuccess: () => {
      toast.success("Source marked corrupted");
      setModal({ type: "none" });
      setReason("");
      invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const markExcluded = trpc.documents.markExcluded.useMutation({
    onSuccess: () => {
      toast.success("Source excluded from governed execution");
      setModal({ type: "none" });
      setReason("");
      invalidate();
    },
    onError: error => toast.error(error.message),
  });

  if (!currentCaseId) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4">
        <AfterSignIn to_see="your cases">
          <p className="text-muted-foreground">Select a case first</p>
          <Button variant="outline" onClick={() => setLocation("/cases")}>Manage Cases</Button>
        </AfterSignIn>
      </div>
    );
  }

  if (integrity.isLoading || documents.isLoading) {
    return <div className="flex min-h-[40vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }

  if (integrity.error || !integrity.data) {
    return (
      <Card className="border-red-500/30 bg-red-950/20">
        <CardContent className="p-6 text-sm text-red-300">
          Canonical evidence-integrity state is unavailable. No legacy snapshot state was substituted.
        </CardContent>
      </Card>
    );
  }

  const projection = integrity.data;
  const pendingCount = projection.source_artifact_count - projection.projected_artifact_count;
  const blockedCount = projection.quarantined_count + projection.referenced_missing_count;
  const semantic = semanticCoverage.data;
  const semanticByArtifact = new Map(
    (semantic?.artifacts ?? []).map(artifact => [artifact.artifact_id, artifact]),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <ShieldCheck className="h-6 w-6 text-primary" />
            Integrity Dashboard
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Receipt-bound Universal Intake Spine Layer 3 state for the live upload session.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setLocation("/control-room")}>Universal Intake Spine</Button>
          <Button onClick={() => setLocation("/upload")} className="gap-2"><Upload className="h-4 w-4" />Upload Evidence</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Registered sources" value={projection.source_artifact_count} />
        <Metric label="Preservation verified" value={projection.preserved_count} tone="good" />
        <Metric label="Pending governed run" value={pendingCount} />
        <Metric label="Blocked" value={blockedCount} tone={blockedCount > 0 ? "bad" : "good"} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Sources used downstream" value={semantic?.sources_with_some_semantic_use ?? 0} tone={semantic?.sources_with_some_semantic_use ? "good" : "default"} />
        <Metric label="Interpretation review" value={semantic?.sources_requiring_interpretation_review ?? 0} tone={(semantic?.sources_requiring_interpretation_review ?? 0) > 0 ? "bad" : "good"} />
        <Metric label="Images unproven" value={semantic?.image_sources_requiring_interpretation_review ?? 0} tone={(semantic?.image_sources_requiring_interpretation_review ?? 0) > 0 ? "bad" : "good"} />
        <Metric label="Other sources unproven" value={semantic?.non_image_sources_requiring_interpretation_review ?? 0} tone={(semantic?.non_image_sources_requiring_interpretation_review ?? 0) > 0 ? "bad" : "good"} />
      </div>

      {semanticCoverage.error && (
        <Card className="border-amber-500/30 bg-amber-950/20">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-200/80">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Source-to-semantic coverage is unavailable. Preservation status is still shown separately and is not being treated as proof of interpretation.
          </CardContent>
        </Card>
      )}

      {(semantic?.image_sources_requiring_interpretation_review ?? 0) > 0 && (
        <Card className="border-amber-500/30 bg-amber-950/20">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-amber-100/80">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium text-amber-100">Image interpretation is not proven for {semantic?.image_sources_requiring_interpretation_review} source{semantic?.image_sources_requiring_interpretation_review === 1 ? "" : "s"}.</p>
              <p className="mt-1 text-xs text-amber-200/70">
                These preserved images contribute zero source-bound chronology events, entity mentions, relationship references, or state transitions in the current sealed projections. This is an interpretation gap, not a preservation failure.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {semantic?.projection_state === "canonical_projection" && (
        <p className="text-xs text-muted-foreground">
          Semantic coverage is a minimum accounting gate only. A source appearing downstream proves some use; it does not prove that every meaningful fact in that source was interpreted.
        </p>
      )}

      {projection.projection_state === "not_run" && (
        <Card className="border-blue-500/30 bg-blue-950/20">
          <CardContent className="p-4 text-sm text-blue-200/80">
            Sources are registered, but preservation verification has not run. Declare jurisdiction and rule date in Control Room, then run the governed Intake Spine once.
          </CardContent>
        </Card>
      )}
      {projection.projection_state === "blocked" && (
        <Card className="border-red-500/30 bg-red-950/20">
          <CardContent className="flex items-start gap-3 p-4 text-sm text-red-200/80">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            One or more source artifacts failed byte availability or SHA-256 verification. Governed projections fail closed until the source is replaced or explicitly resolved.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Live source registry</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {projection.artifacts.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">No source artifacts registered.</div>
          ) : projection.artifacts.map(artifact => {
            const document = artifact.legacy_document_id ? documentById.get(artifact.legacy_document_id) : null;
            const status = artifact.integrity_status ?? "registered";
            const blocked = status === "quarantined" || status === "referenced_missing";
            const semanticArtifact = semanticByArtifact.get(artifact.artifact_id);
            return (
              <div key={artifact.artifact_id} className="flex flex-wrap items-center gap-3 rounded-md border p-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-muted"><FileText className="h-4 w-4" /></div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{artifact.filename || artifact.artifact_key}</p>
                  <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground">{artifact.source_sha256 || "SHA-256 unavailable"}</p>
                  {artifact.receipt_hash && <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground">receipt {artifact.receipt_hash}</p>}
                </div>
                <Badge variant="outline" className={blocked ? "border-red-500/40 text-red-300" : status === "preserved" ? "border-emerald-500/40 text-emerald-300" : "border-blue-500/40 text-blue-300"}>
                  {status.replace(/_/g, " ")}
                </Badge>
                {semanticArtifact && (
                  <div className="min-w-[190px] space-y-1">
                    <Badge
                      variant="outline"
                      className={
                        semanticArtifact.interpretation_state === "some_semantic_use"
                          ? "border-cyan-500/40 text-cyan-300"
                          : semanticArtifact.requires_interpretation_review
                            ? "border-amber-500/40 text-amber-300"
                            : "border-muted-foreground/30 text-muted-foreground"
                      }
                    >
                      {semanticArtifact.interpretation_state.replace(/_/g, " ")}
                    </Badge>
                    <p className="text-[10px] text-muted-foreground">
                      {semanticArtifact.contribution_counts.chronology_events} events · {semanticArtifact.contribution_counts.entity_mentions} entity mentions · {semanticArtifact.contribution_counts.relationship_refs} relationship refs · {semanticArtifact.contribution_counts.state_transitions} transitions
                    </p>
                  </div>
                )}
                {document && (
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" className="gap-1" onClick={() => setModal({ type: "replace", docId: document.id, docName: document.filename, caseId: document.caseId })}>
                      <Replace className="h-3.5 w-3.5" />Replace
                    </Button>
                    {blocked && (
                      <Button variant="ghost" size="sm" className="gap-1 text-amber-300" onClick={() => { setReason(""); setModal({ type: "excluded", docId: document.id, docName: document.filename }); }}>
                        <Ban className="h-3.5 w-3.5" />Resolve
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <ReplaceDocumentModalV2
        open={modal.type === "replace"}
        onClose={() => setModal({ type: "none" })}
        documentId={modal.type === "replace" ? modal.docId : 0}
        caseId={modal.type === "replace" ? modal.caseId : null}
        documentName={modal.type === "replace" ? modal.docName : ""}
        onSuccess={invalidate}
      />

      <Dialog open={modal.type === "corrupted" || modal.type === "excluded"} onOpenChange={open => !open && setModal({ type: "none" })}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{modal.type === "corrupted" ? "Mark Source Corrupted" : "Exclude Source"}</DialogTitle>
            <DialogDescription>
              This records an explicit resolution for <strong>{modal.type !== "none" ? modal.docName : ""}</strong>. The historical source and audit chain remain intact.
            </DialogDescription>
          </DialogHeader>
          <Textarea value={reason} onChange={event => setReason(event.target.value)} placeholder="Reason (minimum 10 characters)" rows={3} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setModal({ type: "none" })}>Cancel</Button>
            <Button
              disabled={reason.trim().length < 10 || markCorrupted.isPending || markExcluded.isPending}
              onClick={() => {
                if (modal.type === "corrupted") markCorrupted.mutate({ documentId: modal.docId, reason: reason.trim() });
                if (modal.type === "excluded") markExcluded.mutate({ documentId: modal.docId, reason: reason.trim() });
              }}
            >
              {markCorrupted.isPending || markExcluded.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Confirm Resolution
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
