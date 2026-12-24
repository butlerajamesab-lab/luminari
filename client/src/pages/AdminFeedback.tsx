import { useAuth } from "@/core/hooks/useAuth";
import { ChevronLeft } from "lucide-react";
import { Link } from "wouter";
import { FeedbackMessages } from "@/components/feedback/FeedbackMessages";
import { PublicWalkthroughShell } from "@/components/PublicWalkthroughShell";

export default function AdminFeedback() {
  const { user } = useAuth();

  if (user?.role !== "admin") {
    return (
      <PublicWalkthroughShell
        title="Feedback Dashboard"
        description="The feedback-administration route is open for walkthrough. Messages, contact details, status history, and moderation actions remain private."
        sections={["Feedback Summary", "Status Filters", "Message Review", "Moderation Queue"]}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container max-w-4xl py-8">
        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <Link href="/" className="text-muted-foreground hover:text-foreground transition-colors">
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold">Feedback Dashboard</h1>
            <p className="text-sm text-muted-foreground">
              Review and manage user feedback, suggestions, and bug reports
            </p>
          </div>
        </div>

        <FeedbackMessages />
      </div>
    </div>
  );
}
