import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Link, Route, Switch } from "wouter";
import { useEffect } from "react";
import { Briefcase, Volume2, VolumeX } from "lucide-react";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CaseProvider } from "./contexts/CaseContext";
import { useClickToRead } from "./contexts/ClickToReadContext";
import DocketRoom from "./pages/DocketRoom";
import MobileBottomNav from "./components/MobileBottomNav";
import { PageTitle } from "./lib/page-title";
import { use_ways_back } from "./lib/way-back";

/**
 * The way back and read-aloud for the direct-Docket shell. This shell never
 * mounts the Luminari Helper, where both live in the full application, so it
 * carries its own at the same corner. Without them, read-aloud could never be
 * switched on during a direct Docket visit, and nothing led to the person's cases.
 */
function DocketCornerControls() {
  const { enabled, toggle } = useClickToRead();
  const [own] = use_ways_back();
  return (
    <div className="fixed bottom-20 right-4 z-50 flex items-center overflow-hidden rounded-full border border-border/60 bg-card/90 text-xs text-foreground shadow-lg backdrop-blur md:bottom-6 md:right-6">
      <Link href={own.href} className="flex min-h-11 items-center gap-2 border-r border-border/60 px-4 transition hover:bg-card">
        <Briefcase className="h-3.5 w-3.5" /> {own.label}
      </Link>
      <button
        onClick={toggle}
        aria-pressed={enabled}
        aria-label={enabled ? "Turn off read aloud" : "Turn on read aloud"}
        className="flex min-h-11 items-center gap-2 px-4 transition hover:bg-card"
      >
        {enabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        Read aloud: {enabled ? "On" : "Off"}
      </button>
    </div>
  );
}

function FullApplicationForwarder() {
  useEffect(() => {
    window.location.reload();
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center bg-background text-foreground">
      <div className="animate-pulse text-muted-foreground">Loading Luminari...</div>
    </main>
  );
}

/**
 * Read-focused initial shell for direct Docket Room visits.
 *
 * The full Luminari application remains available after navigation leaves the
 * Docket routes, but the public first paint does not import every unrelated
 * application page. The <main> boundary also supplies the landmark expected by
 * assistive technology without changing Docket data or analysis semantics.
 */
export default function DocketPublicApp() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <Toaster position="top-center" />
          <CaseProvider>
            <main aria-label="The Docket Room" style={{ minHeight: "100vh" }}>
              <Switch>
                <Route path="/docket" component={DocketRoom} />
                <Route path="/docket/:slug" component={DocketRoom} />
                <Route component={FullApplicationForwarder} />
              </Switch>
            </main>
            <PageTitle />
            <MobileBottomNav />
            <DocketCornerControls />
          </CaseProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
