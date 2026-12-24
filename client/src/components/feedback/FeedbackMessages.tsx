import { useState } from "react";
import {
  Archive, Bug, CheckCircle2, Clock, Filter, Heart, HelpCircle, Lightbulb, MoreHorizontal, User,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";

const TYPE_CONFIG: Record<string, { icon: any; label: string; color: string }> = {
  question: { icon: HelpCircle, label: "Question", color: "text-blue-400" },
  suggestion: { icon: Lightbulb, label: "Suggestion", color: "text-amber-400" },
  bug_report: { icon: Bug, label: "Bug Report", color: "text-red-400" },
  praise: { icon: Heart, label: "Praise", color: "text-pink-400" },
  other: { icon: MoreHorizontal, label: "Other", color: "text-muted-foreground" },
};

const STATUS_CONFIG: Record<string, { icon: any; label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  new: { icon: Clock, label: "New", variant: "default" },
  reviewed: { icon: CheckCircle2, label: "Reviewed", variant: "secondary" },
  resolved: { icon: CheckCircle2, label: "Resolved", variant: "outline" },
  archived: { icon: Archive, label: "Archived", variant: "outline" },
};

const MOST_SHOWN = 500;

/** The messages people sent from the helper button. The server gives them to an admin only. */
export function FeedbackMessages() {
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: feedbackList, error, isLoading, refetch } = trpc.feedback.list.useQuery({ limit: MOST_SHOWN }, { retry: false });

  const updateStatus = trpc.feedback.updateStatus.useMutation({
    onSuccess: () => {
      toast.success("Status updated");
      refetch();
    },
    onError: () => { toast.error("The status didn't change. Try again."); },
  });

  if (isLoading) return <p role="status" className="py-8 text-center text-sm text-muted-foreground">Loading messages…</p>;
  if (error || !feedbackList) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-border p-6 text-center text-sm">
        <p>The messages couldn't be loaded. That doesn't mean there are none.</p>
        <Button size="sm" variant="outline" onClick={() => refetch()}>Try again</Button>
      </div>
    );
  }

  const filtered = feedbackList.filter((f: any) =>
    statusFilter === "all" ? true : f.status === statusFilter
  );

  const counts = {
    all: feedbackList.length,
    new: feedbackList.filter((f: any) => f.status === "new").length,
    reviewed: feedbackList.filter((f: any) => f.status === "reviewed").length,
    resolved: feedbackList.filter((f: any) => f.status === "resolved").length,
    archived: feedbackList.filter((f: any) => f.status === "archived").length,
  };

  return (
    <div>
        {/* Summary cards — counts.new, counts.reviewed, counts.resolved, counts.archived */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
          {Object.entries(counts).map(([key, count]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg border p-3 text-center transition-colors ${
                statusFilter === key
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/30"
              }`}
            >
              <div className="text-xl font-bold">{count}</div>
              <div className="text-[10px] text-muted-foreground capitalize">{key}</div>
            </button>
          ))}
        </div>

        {feedbackList.length === MOST_SHOWN && (
          <p className="mb-3 text-xs text-muted-foreground">These are the newest {MOST_SHOWN} messages. Older ones are saved and not shown here.</p>
        )}

        {/* Feedback list */}
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <Filter className="h-8 w-8 text-muted-foreground/40 mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">
                  {statusFilter === "all"
                    ? "No messages yet. People send them from the helper button in the corner."
                    : `No ${statusFilter} feedback items.`}
                </p>
              </CardContent>
            </Card>
          ) : (
            filtered.map((item: any) => {
              const typeConf = TYPE_CONFIG[item.feedbackType] || TYPE_CONFIG.other;
              const statusConf = STATUS_CONFIG[item.status] || STATUS_CONFIG.new;
              const TypeIcon = typeConf.icon;
              const StatusIcon = statusConf.icon;

              return (
                <Card key={item.id} className="hover:border-primary/20 transition-colors">
                  <CardContent className="py-4 px-5">
                    <div className="flex items-start gap-3">
                      <TypeIcon className={`h-5 w-5 mt-0.5 shrink-0 ${typeConf.color}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <Badge variant={statusConf.variant} className="text-[9px] gap-1">
                            <StatusIcon className="h-2.5 w-2.5" />
                            {statusConf.label}
                          </Badge>
                          <Badge variant="outline" className="text-[9px]">
                            {typeConf.label}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">
                            {new Date(item.createdAt).toLocaleDateString()} at{" "}
                            {new Date(item.createdAt).toLocaleTimeString()}
                          </span>
                        </div>

                        <p className="text-sm mt-2 whitespace-pre-wrap break-words">{item.message}</p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1.5"><User className="h-3 w-3" /> {item.sender_name || `Account ${item.userId}`}</span>
                          {item.sender_email && <a href={`mailto:${item.sender_email}`} className="break-all hover:text-primary transition-colors">{item.sender_email}</a>}
                          {item.currentPage && <span className="break-all">Sent from {item.currentPage}</span>}
                        </div>

                        {/* Status actions */}
                        <div className="flex items-center gap-1.5 mt-3">
                          {item.status !== "reviewed" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-[10px] gap-1"
                              onClick={() => updateStatus.mutate({ feedbackId: item.id, status: "reviewed" })}
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Mark Reviewed
                            </Button>
                          )}
                          {item.status !== "resolved" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-[10px] gap-1"
                              onClick={() => updateStatus.mutate({ feedbackId: item.id, status: "resolved" })}
                            >
                              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                              Resolve
                            </Button>
                          )}
                          {item.status !== "new" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-[10px] gap-1 text-muted-foreground"
                              onClick={() => updateStatus.mutate({ feedbackId: item.id, status: "new" })}
                            >
                              <Clock className="h-3 w-3" />
                              Mark New
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
    </div>
  );
}
