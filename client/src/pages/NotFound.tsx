import { Button } from "@/components/ui/button";
import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { caseWorkspacePath } from "@/lib/caseNavigation";
import { use_ways_back } from "@/lib/way-back";

export default function NotFound() {
  const [location, setLocation] = useLocation();
  const ways_back = use_ways_back();

  useEffect(() => {
    const legacy_case_id_match = location.match(/^\/(\d+)$/);
    if (!legacy_case_id_match) return;

    setLocation(caseWorkspacePath(legacy_case_id_match[1]), { replace: true });
  }, [location, setLocation]);

  if (/^\/(\d+)$/.test(location)) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] text-sm text-muted-foreground">
        Opening case workspace...
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
      <h1 className="text-4xl font-bold text-foreground">404</h1>
      <p className="text-muted-foreground">Page not found</p>
      <div className="flex flex-wrap justify-center gap-2">
        {ways_back.map(way => <Button key={way.href} variant="outline" asChild><Link href={way.href}>{way.label}</Link></Button>)}
      </div>
    </div>
  );
}
