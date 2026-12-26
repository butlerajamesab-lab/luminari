import { useAuth } from "@/core/hooks/useAuth";
import { useCase } from "@/contexts/CaseContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import { getLoginUrl } from "@/const";
import { useIsMobile } from "@/hooks/useMobile";
import {
  LayoutDashboard,
  LogOut,
  PanelLeft,
  Scale,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  Lock,
  ShieldAlert,
  Heart,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  Eye,
  Layers,
  Shield,
  Upload,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import PlainLanguageToggle from "./PlainLanguageToggle";
import { NotificationBell } from "./NotificationBell";
import { resetTour } from "./OnboardingTour";
import { CaseIntakeContinuityPanel } from "./CaseIntakeContinuityPanel";
import { related_subject_for_case_path } from "@/lib/caseIntakeContinuity";
import {
  allNavSections,
  adminSection,
  investigateItems,
  getNavSectionsForLens,
  admin_platforms_section,
  luminari_platforms_section,
  open_nav_path,
  LENS_OPTIONS,
  type NavItem,
  type NavSection,
  type UserLens,
} from "./navigation";

export type { UserLens } from "./navigation";

const LENS_KEY = "luminari-user-lens";

function getStoredLens(): UserLens {
  try {
    const saved = localStorage.getItem(LENS_KEY);
    if (saved && LENS_OPTIONS.includes(saved as UserLens)) {
      return saved as UserLens;
    }
  } catch {}
  return "professional";
}

function setStoredLens(lens: UserLens) {
  try { localStorage.setItem(LENS_KEY, lens); } catch {}
}

/* ─── Collapsible State Persistence ─── */

const SIDEBAR_SECTIONS_KEY = "sidebar-sections-state";

function loadSectionState(): Record<string, boolean> {
  try {
    const saved = localStorage.getItem(SIDEBAR_SECTIONS_KEY);
    if (saved) return JSON.parse(saved);
  } catch {}
  // Default: investigation open, rest closed
  const defaults: Record<string, boolean> = {};
  allNavSections.forEach(s => { defaults[s.id] = s.defaultOpen ?? false; });
  defaults[adminSection.id] = false;
  return defaults;
}

function saveSectionState(state: Record<string, boolean>) {
  try { localStorage.setItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(state)); } catch {}
}

/* ─── Sidebar Width ─── */

const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 200;
const MAX_WIDTH = 400;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const isMobile = useIsMobile();

  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);

  // Mobile layout: no sidebar, bottom nav instead
  if (isMobile) {
    return (
      <MobileLayout>{children}</MobileLayout>
    );
  }

  // Desktop layout: sidebar
  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": `${sidebarWidth}px`,
        } as CSSProperties
      }
    >
      <DesktopLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DesktopLayoutContent>
    </SidebarProvider>
  );
}

/* ─── Mobile Layout ─── */
function MobileLayout({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const { user, loading } = useAuth();
  const { currentCase, currentCaseId } = useCase();

  const allMenuItems = allNavSections.flatMap(section => section.items);
  const activeMenuItem = allMenuItems.find((item) => item.path === location);
  const showContinuityPanel = currentCaseId && !location.startsWith("/guide/");

  // Stats for guided journey step detection
  const caseStatsQuery = trpc.cases.stats.useQuery(
    { caseId: currentCaseId! },
    { enabled: Boolean(user) && !!currentCaseId }
  );
  const intakeStatusQuery = trpc.analyze.getIntakeSpineStatus.useQuery(
    { caseId: currentCaseId! },
    { enabled: Boolean(user) && !!currentCaseId, retry: false }
  );
  const caseStats = caseStatsQuery.data ?? null;
  const hasIntakeExecution = (intakeStatusQuery.data ?? []).some(
    (session) => session.session_type === "live" && session.execution_complete,
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Mobile top header */}
      <header className="sticky top-0 z-40 flex items-center justify-between h-12 px-4 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex items-center gap-2 min-w-0">
          <Scale className="h-4 w-4 text-primary shrink-0" />
          <span className="text-sm font-medium truncate">
            {activeMenuItem?.label ?? "Luminari"}
          </span>
        </div>
        {currentCase && (
          <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[40%]">
            {currentCase.name}
          </span>
        )}
        {!user && !loading && (
          <a href={getLoginUrl()} className="flex h-11 shrink-0 items-center px-2 text-sm font-medium text-primary underline-offset-4 hover:underline">Sign in</a>
        )}
      </header>

      {/* Guided Journey Resume Banner — Mobile */}
      {currentCaseId && caseStats && (
        <MobileJourneyBanner
          caseId={currentCaseId}
          docCount={caseStats.documents}
          findingCount={caseStats.findings}
          hasIntakeExecution={hasIntakeExecution}
          onNavigate={setLocation}
        />
      )}

      {/* Main content with bottom padding for nav bar */}
      <main className="flex-1 p-3 pb-20">
        {showContinuityPanel ? (
          <div className="mb-3">
            <CaseIntakeContinuityPanel
              caseId={currentCaseId}
              routePath={location}
              relatedSubject={related_subject_for_case_path(location)}
            />
          </div>
        ) : null}
        {children}
      </main>

    </div>
  );
}

/** Compact mobile journey banner */
function MobileJourneyBanner({
  caseId,
  docCount,
  findingCount,
  hasIntakeExecution,
  onNavigate,
}: {
  caseId: number;
  docCount: number;
  findingCount: number;
  hasIntakeExecution: boolean;
  onNavigate: (path: string) => void;
}) {
  let step = 0;
  let stepLabel = "Upload Documents";

  if (docCount > 0 && findingCount === 0) {
    step = 1;
    stepLabel = "Open Intake Spine";
  }
  if (hasIntakeExecution && findingCount === 0) {
    step = 2;
    stepLabel = "Review Spine Receipts";
  } else if (findingCount > 0 && !hasIntakeExecution) {
    step = 2;
    stepLabel = "Review Findings";
  } else if (findingCount > 0 && hasIntakeExecution) {
    step = 3;
    stepLabel = "Export & Act";
  }

  const steps = ["Upload", "Intake", "Review", "Act"];

  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 bg-primary/5 border-b border-primary/10 cursor-pointer active:bg-primary/10"
      onClick={() => onNavigate(`/guide/${caseId}`)}
    >
      <Heart className="h-3.5 w-3.5 text-primary shrink-0" />
      <div className="flex items-center gap-1.5 flex-1 min-w-0">
        <div className="flex items-center gap-0.5">
          {steps.map((s, i) => (
            <div
              key={s}
              className={`flex items-center gap-0.5 ${i <= step ? "text-primary" : "text-muted-foreground/40"}`}
            >
              {i <= step ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <div className="h-3 w-3 rounded-full border border-current" />
              )}
              <span className="text-[9px] font-medium hidden sm:inline">{s}</span>
              {i < steps.length - 1 && (
                <ArrowRight className="h-2.5 w-2.5 text-muted-foreground/30 mx-0.5" />
              )}
            </div>
          ))}
        </div>
      </div>
      <span className="text-[10px] text-primary font-medium shrink-0">
        {stepLabel} →
      </span>
    </div>
  );
}

/* ─── Collapsible Section Component ─── */

export function CollapsibleNavSection({
  section,
  isOpen,
  onToggle,
  location,
  setLocation,
  isCollapsed,
  intakeExecutionComplete,
}: {
  section: NavSection;
  isOpen: boolean;
  onToggle: () => void;
  location: string;
  setLocation: (path: string) => void;
  isCollapsed: boolean;
  intakeExecutionComplete: boolean;
}) {
  const hasActiveItem = section.items.some(
    item => location === item.path || location.startsWith(item.path + "/")
  );
  const itemCount = section.items.length;

  return (
    // shrink-0 is load-bearing: index.css globally forces `.flex { min-height: 0 }`,
    // which makes these lists shrinkable flex items of SidebarContent. Without
    // shrink-0 the column flexbox compresses each open section below its content
    // height and the items overflow on top of the following sections (the
    // sidebar pile-up). A section list must always take its full content height;
    // SidebarContent is the only thing allowed to scroll.
    <SidebarMenu className="px-2 py-0 shrink-0">
      {/* Section header — clickable toggle */}
      {!isCollapsed && (
        <button
          onClick={onToggle}
          className={`flex items-center gap-1.5 w-full px-2 pt-2.5 pb-1 mt-0.5 rounded-sm hover:bg-accent/30 transition-colors group text-left`}
        >
          <ChevronRight
            className={`h-3 w-3 shrink-0 transition-transform duration-200 ${
              isOpen ? "rotate-90" : ""
            } ${hasActiveItem ? "text-primary" : "text-muted-foreground/60"}`}
          />
          <span
            className={`text-[10px] font-semibold uppercase tracking-wider ${
              section.labelColor || (hasActiveItem ? "text-primary/80" : "text-muted-foreground/70")
            }`}
          >
            {section.label}
          </span>
          {!isOpen && (
            <span className="text-[9px] text-muted-foreground/40 ml-auto font-mono">
              {itemCount}
            </span>
          )}
          {!isOpen && hasActiveItem && (
            <div className="h-1.5 w-1.5 rounded-full bg-primary ml-1 shrink-0" />
          )}
        </button>
      )}

      {/* Section items — shown when open or sidebar collapsed (icon mode) */}
      {(isOpen || isCollapsed) && section.items.map((item) => {
        const isActive = location === item.path || location.startsWith(item.path + "/");
        const needsGovernedExecution = (item as any).requiresSealed;
        const isDisabled = needsGovernedExecution && !intakeExecutionComplete;

        if (isDisabled) {
          return (
            <SidebarMenuItem key={item.path}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <SidebarMenuButton
                    isActive={false}
                    tooltip={item.label}
                    className="min-h-8 h-auto transition-all font-normal text-[13px] leading-snug py-1.5 px-3 opacity-40 cursor-not-allowed"
                  >
                    <item.icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="whitespace-normal">{item.label}</span>
                    <Lock className="h-3 w-3 text-muted-foreground ml-auto" />
                  </SidebarMenuButton>
                </TooltipTrigger>
                <TooltipContent side="right">
                  <p className="text-xs">Available after a governed Intake Spine execution completes.</p>
                </TooltipContent>
              </Tooltip>
            </SidebarMenuItem>
          );
        }

        return (
          <SidebarMenuItem key={item.path}>
            <SidebarMenuButton
              isActive={isActive}
              onClick={() => open_nav_path(item.path, setLocation)}
              tooltip={item.label}
              className="min-h-8 h-auto transition-all font-normal text-[13px] leading-snug py-1.5 px-3"
            >
              <item.icon
                className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground"}`}
              />
              <span className="whitespace-normal">{item.label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

/* ─── Integrity Section (special — has badge) ─── */

export function IntegritySection({
  location,
  setLocation,
  isCollapsed,
  isOpen,
  onToggle,
  lifecycle,
}: {
  location: string;
  setLocation: (path: string) => void;
  isCollapsed: boolean;
  isOpen: boolean;
  onToggle: () => void;
  lifecycle: any;
}) {
  const blockingCount = lifecycle?.activeErrorBreakdown?.total ?? 0;
  const hasBlocking = blockingCount > 0;
  const integrityActive = location === "/integrity";
  const auditActive = location === "/audit";
  const extractionActive = location === "/extraction-failures";
  const hasActiveItem = integrityActive || auditActive || extractionActive;

  return (
    // shrink-0: see CollapsibleNavSection — section lists must never be
    // compressed by the SidebarContent flex column.
    <SidebarMenu className="px-2 py-0 shrink-0">
      {!isCollapsed && (
        <button
          onClick={onToggle}
          className="flex items-center gap-1.5 w-full px-2 pt-2.5 pb-1 mt-0.5 rounded-sm hover:bg-accent/30 transition-colors group text-left"
        >
          <ChevronRight
            className={`h-3 w-3 shrink-0 transition-transform duration-200 ${
              isOpen ? "rotate-90" : ""
            } ${hasActiveItem ? "text-primary" : "text-muted-foreground/60"}`}
          />
          <span className={`text-[10px] font-semibold uppercase tracking-wider ${hasActiveItem ? "text-primary/80" : "text-muted-foreground/70"}`}>
            Integrity
          </span>
          {hasBlocking && (
            <span className="ml-auto flex items-center justify-center h-4 min-w-4 px-1 rounded-full bg-red-500/20 text-red-400 text-[9px] font-bold">
              {blockingCount}
            </span>
          )}
          {!isOpen && hasActiveItem && !hasBlocking && (
            <div className="h-1.5 w-1.5 rounded-full bg-primary ml-auto shrink-0" />
          )}
        </button>
      )}

      {(isOpen || isCollapsed) && (
        <>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={integrityActive}
              onClick={() => setLocation("/integrity")}
              tooltip="Integrity & Resolutions"
              className="min-h-8 h-auto transition-all font-normal text-[13px] leading-snug py-1.5 px-3"
            >
              <ShieldAlert
                className={`h-3.5 w-3.5 shrink-0 ${
                  integrityActive ? "text-primary" : hasBlocking ? "text-red-400" : "text-muted-foreground"
                }`}
              />
              <span className="whitespace-normal flex-1">Integrity & Resolutions</span>
              {!isCollapsed && hasBlocking && (
                <span className="ml-auto flex items-center justify-center h-4 min-w-4 px-1 rounded-full bg-red-500/20 text-red-400 text-[9px] font-bold">
                  {blockingCount}
                </span>
              )}
            </SidebarMenuButton>
          </SidebarMenuItem>
          {/* /integrity is intentionally NOT in this filter: the hardcoded
              "Integrity & Resolutions" item above already renders that path.
              Including it here rendered /integrity twice in this section. */}
          {investigateItems.filter((item: NavItem) => ['/extraction-failures', '/audit'].includes(item.path)).map((item) => {
            const isActive = location === item.path;
            return (
              <SidebarMenuItem key={item.path}>
                <SidebarMenuButton
                  isActive={isActive}
                  onClick={() => setLocation(item.path)}
                  tooltip={item.label}
                  className="min-h-8 h-auto transition-all font-normal text-[13px] leading-snug py-1.5 px-3"
                >
                  <item.icon
                    className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground"}`}
                  />
                  <span className="whitespace-normal">{item.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </>
      )}
    </SidebarMenu>
  );
}

/* ─── Desktop Layout ─── */

function DesktopLayoutContent({
  children,
  setSidebarWidth,
}: {
  children: React.ReactNode;
  setSidebarWidth: React.Dispatch<React.SetStateAction<number>>;
}) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { currentCase, currentCaseId, setCurrentCaseId } = useCase();
  const { state, toggleSidebar } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);

  // User lens state
  const [activeLens, setActiveLens] = useState<UserLens>(getStoredLens);
  const visibleSections = getNavSectionsForLens(activeLens).filter(section => section.id !== "admin");
  const handleLensChange = useCallback((lens: UserLens) => {
    setActiveLens(lens);
    setStoredLens(lens);
  }, []);
  // Collapsible section state. `sectionState` holds the user's explicit
  // choices and is the ONLY section state ever written to localStorage (via
  // toggleSection). Sections auto-expanded because they contain the active
  // route live in `sessionSections` instead: they open for this session only
  // and are never persisted. (The previous implementation saved the
  // auto-expansion on every navigation, so the persisted layout kept growing
  // more open sections and sections the user had closed came back open on
  // the next visit.)
  const [sectionState, setSectionState] = useState<Record<string, boolean>>(loadSectionState);
  const [sessionSections, setSessionSections] = useState<Record<string, boolean>>({});

  const isSectionOpen = useCallback((section: NavSection) => {
    if (section.id in sessionSections) return sessionSections[section.id];
    return sectionState[section.id] ?? section.defaultOpen ?? false;
  }, [sectionState, sessionSections]);

  const toggleSection = useCallback((id: string) => {
    // Flip the *effective* open state (a session auto-expansion may be what
    // is currently open) and record the result as the user's persisted
    // choice; the session override for this section is consumed.
    const section = [...allNavSections, adminSection, luminari_platforms_section, admin_platforms_section].find(s => s.id === id);
    const current = (id in sessionSections)
      ? sessionSections[id]
      : (sectionState[id] ?? section?.defaultOpen ?? false);
    const next = { ...sectionState, [id]: !current };
    setSectionState(next);
    saveSectionState(next);
    setSessionSections(prev => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }, [sectionState, sessionSections]);

  // Auto-expand the section containing the active route — session only,
  // never persisted (see state comment above). The /integrity, /audit and
  // /extraction-failures routes are items of the Investigate section, so
  // this loop already covers them; the old special case wrote an
  // "integrity" key that no rendered component consumes.
  useEffect(() => {
    const allSections = [...allNavSections, adminSection];
    for (const section of allSections) {
      const hasActive = section.items.some(
        item => location === item.path || location.startsWith(item.path + "/")
      );
      if (hasActive) {
        if (!isSectionOpen(section)) {
          setSessionSections(prev => (prev[section.id] ? prev : { ...prev, [section.id]: true }));
        }
        break;
      }
    }
  }, [location]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live data queries
  const casesQuery = trpc.cases.list.useQuery(undefined, {
    enabled: Boolean(user),
    retry: false,
  });
  const cases = user ? casesQuery.data ?? [] : [];
  const caseStatsQuery2 = trpc.cases.stats.useQuery(
    { caseId: currentCaseId! },
    { enabled: Boolean(user) && !!currentCaseId }
  );
  const intakeStatusQuery2 = trpc.analyze.getIntakeSpineStatus.useQuery(
    { caseId: currentCaseId! },
    { enabled: Boolean(user) && !!currentCaseId, retry: false }
  );
  const caseStats = caseStatsQuery2.data ?? null;
  const hasIntakeExecution = (intakeStatusQuery2.data ?? []).some(
    (session) => session.session_type === "live" && session.execution_complete,
  );
  const showContinuityPanel = currentCaseId && !location.startsWith("/guide/");

  // Ctrl+K keyboard shortcut for jurisdiction search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        const searchInput = document.querySelector('[data-jurisdiction-search]') as HTMLInputElement;
        if (searchInput) {
          searchInput.focus();
          searchInput.select();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (isCollapsed) setIsResizing(false);
  }, [isCollapsed]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const sidebarLeft =
        sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH)
        setSidebarWidth(newWidth);
    };
    const handleMouseUp = () => setIsResizing(false);
    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);

  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-r-0"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-16 justify-center">
            <div className="flex items-center gap-3 px-2 transition-all w-full">
              <button
                onClick={toggleSidebar}
                className="h-8 w-8 flex items-center justify-center hover:bg-accent rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                aria-label="Toggle navigation"
              >
                <PanelLeft className="h-4 w-4 text-muted-foreground" />
              </button>
              {!isCollapsed ? (
                <div className="flex items-center gap-2 min-w-0">
                  <Scale className="h-4 w-4 text-primary shrink-0" />
                  <span className="font-semibold tracking-tight truncate text-sm">
                    Luminari
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded shrink-0">
                    v4.0
                  </span>
                </div>
              ) : null}
            </div>
          </SidebarHeader>

          {/* overscroll-contain: wheel/trackpad scrolling at the top/bottom
              of the nav must not chain through to the page behind. */}
          <SidebarContent className="gap-0 overflow-y-auto overscroll-contain">
            {/* Case Selector */}
            {!isCollapsed && (
              <div className="px-3 py-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent/50 transition-colors text-left">
                      <Briefcase className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span className="text-xs font-medium truncate flex-1">
                        {currentCase?.name || "Select Case"}
                      </span>
                      <ChevronDown className="h-3 w-3 text-muted-foreground shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    {cases && cases.length > 0 && cases.map((c) => (
                      <DropdownMenuItem
                        key={c.id}
                        onClick={() => {
                          setCurrentCaseId(c.id);
                          setLocation("/case-overview");
                        }}
                        className={`cursor-pointer ${c.id === currentCaseId ? "bg-accent" : ""}`}
                      >
                        <span className="text-xs truncate">{c.name}</span>
                      </DropdownMenuItem>
                    ))}
                    {(!cases || cases.length === 0) && (
                      <DropdownMenuItem disabled>
                        <span className="text-xs text-muted-foreground">No cases available</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={() => setLocation("/cases")}
                      className="cursor-pointer text-primary"
                    >
                      <span className="text-xs">Manage Cases...</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}

            {/* Control Room — top-level nav item */}
            <SidebarMenu className="shrink-0">
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => setLocation("/control-room")}
                  isActive={location === "/control-room"}
                  tooltip="Control Room"
                  className="font-medium"
                >
                  <Layers className="h-4 w-4" />
                  <span className="group-data-[collapsible=icon]:hidden">Control Room</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => setLocation("/case-overview")}
                  isActive={location === "/case-overview" || location === "/"}
                  tooltip="Case Overview"
                >
                  <LayoutDashboard className="h-4 w-4" />
                  <span className="group-data-[collapsible=icon]:hidden">Case Overview</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <div className="my-1" />
            {/* Workflow Stage Sections */}
            {visibleSections.map((section) => (
              <CollapsibleNavSection
                key={section.id}
                section={section}
                isOpen={isSectionOpen(section)}
                onToggle={() => toggleSection(section.id)}
                location={location}
                setLocation={setLocation}
                isCollapsed={isCollapsed}
                intakeExecutionComplete={hasIntakeExecution}
              />
            ))}

            {/* Admin Tools show for an admin account only (login plan step 5).
                They were left visible to every account while login was off for testing. */}
            {user?.role === "admin" && (
              <CollapsibleNavSection
                section={adminSection}
                isOpen={isSectionOpen(adminSection)}
                onToggle={() => toggleSection("admin")}
                location={location}
                setLocation={setLocation}
                isCollapsed={isCollapsed}
                intakeExecutionComplete={hasIntakeExecution}
              />
            )}

            {/* Prism and Atlas are admin-only platforms: their links show for an admin account only. */}
            {user?.role === "admin" && (
              <CollapsibleNavSection
                section={admin_platforms_section}
                isOpen={isSectionOpen(admin_platforms_section)}
                onToggle={() => toggleSection(admin_platforms_section.id)}
                location={location}
                setLocation={setLocation}
                isCollapsed={isCollapsed}
                intakeExecutionComplete={hasIntakeExecution}
              />
            )}
          </SidebarContent>

          <SidebarFooter className="p-2 space-y-2">
            {/* View controls — compact tab strip. Guided View, the lens
                selector and Plain Language used to be three full-width blocks
                (plus a separate bell row) that took roughly half the sidebar
                and squeezed the nav scroll area; they are now a single slim
                row of tabs — an icon-only stack when the sidebar is collapsed.
                Handlers are unchanged: Guided View still goes to /welcome,
                the lens menu still calls handleLensChange, and Plain Language
                still calls the same context toggle. */}
            {isCollapsed ? (
              <div className="flex flex-col items-center gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => { window.location.href = "/welcome"; }}
                      className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 border border-primary/20 text-primary hover:bg-primary/15 transition-colors"
                      aria-label="Guided View"
                    >
                      <Heart className="h-4 w-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    <p className="text-xs">Guided View</p>
                    <p className="text-[10px] text-muted-foreground">Step-by-step help</p>
                  </TooltipContent>
                </Tooltip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="flex h-8 w-8 items-center justify-center rounded-md bg-muted/40 border border-border/50 hover:bg-muted/60 transition-colors"
                      aria-label={`${activeLens.charAt(0).toUpperCase() + activeLens.slice(1)} Lens`}
                    >
                      <Eye className="h-4 w-4 text-muted-foreground" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-44">
                    {LENS_OPTIONS.map((lens) => (
                      <DropdownMenuItem
                        key={lens}
                        onClick={() => handleLensChange(lens)}
                        className={`cursor-pointer text-xs ${activeLens === lens ? 'bg-accent' : ''}`}
                      >
                        <span>{lens.charAt(0).toUpperCase() + lens.slice(1)}</span>
                        {activeLens === lens && <CheckCircle2 className="h-3 w-3 ml-auto text-primary" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <PlainLanguageToggle collapsed />
              </div>
            ) : (
              <div className="flex items-stretch gap-1" role="group" aria-label="View controls">
                <button
                  onClick={() => { window.location.href = "/welcome"; }}
                  className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 bg-primary/10 border border-primary/20 hover:bg-primary/15 transition-colors"
                  title="Guided View — step-by-step help"
                >
                  <Heart className="h-3.5 w-3.5 text-primary shrink-0" />
                  <span className="text-[11px] font-medium text-primary truncate">Guided View</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      className="flex flex-1 min-w-0 items-center justify-center gap-1.5 rounded-md px-1.5 py-1.5 bg-muted/40 border border-border/50 hover:bg-muted/60 transition-colors"
                      title="Change lens"
                    >
                      <Eye className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="text-[11px] text-muted-foreground truncate">
                        {activeLens.charAt(0).toUpperCase() + activeLens.slice(1)} Lens
                      </span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-44">
                    {LENS_OPTIONS.map((lens) => (
                      <DropdownMenuItem
                        key={lens}
                        onClick={() => handleLensChange(lens)}
                        className={`cursor-pointer text-xs ${activeLens === lens ? 'bg-accent' : ''}`}
                      >
                        <span>{lens.charAt(0).toUpperCase() + lens.slice(1)}</span>
                        {activeLens === lens && <CheckCircle2 className="h-3 w-3 ml-auto text-primary" />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <PlainLanguageToggle variant="tab" />
              </div>
            )}
            {/* User row — one compact row: profile menu with the notification
                bell beside it instead of on its own row. */}
            {user ? (
              <div className={`flex ${isCollapsed ? 'flex-col items-center gap-1' : 'items-center gap-1'}`}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="flex flex-1 min-w-0 items-center gap-2.5 rounded-md px-1 py-1 hover:bg-accent/50 transition-colors text-left group-data-[collapsible=icon]:justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Avatar className="h-8 w-8 border shrink-0">
                        <AvatarFallback className="text-xs font-medium bg-primary/10 text-primary">
                          {user?.name?.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                        <p className="text-[13px] font-medium truncate leading-none">
                          {user?.name || "-"}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                          {user?.email || "-"}
                        </p>
                      </div>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      onClick={() => { window.location.href = "/welcome"; }}
                      className="cursor-pointer"
                    >
                      <Heart className="mr-2 h-4 w-4" />
                      <span>Guided View</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => resetTour()}
                      className="cursor-pointer"
                    >
                      <Sparkles className="mr-2 h-4 w-4" />
                      <span>Replay Tour</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={logout}
                      className="cursor-pointer text-destructive focus:text-destructive"
                    >
                      <LogOut className="mr-2 h-4 w-4" />
                      <span>Sign out</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <NotificationBell />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => { window.location.href = getLoginUrl(); }}
                className="flex w-full items-center gap-2.5 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-1.5 text-left hover:bg-primary/10 transition-colors group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-2"
              >
                <Eye className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 group-data-[collapsible=icon]:hidden">
                  <span className="block text-xs font-medium text-foreground">Public browsing</span>
                  <span className="block truncate text-[10px] text-muted-foreground">Sign in to make changes</span>
                </span>
              </button>
            )}
          </SidebarFooter>
        </Sidebar>

        {/* Resize handle. This used to be `absolute … h-full` inside the
            relative wrapper div above — but that wrapper's only in-flow child
            is the sidebar's empty gap div (the visible sidebar container is
            position:fixed and contributes no height), so the handle's height
            depended on flex-stretch side effects from sibling content and in
            practice collapsed to ~0px: present in the DOM, impossible to
            grab. It is now fixed to the viewport, pinned to the sidebar's
            right edge via --sidebar-width, with an 8px full-height hit area
            (the visible line stays 1px). */}
        {!isCollapsed && (
          <div
            className="fixed inset-y-0 w-2 cursor-col-resize z-50 group"
            style={{ left: "calc(var(--sidebar-width) - 4px)" }}
            onMouseDown={() => setIsResizing(true)}
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            title="Drag to resize sidebar"
          >
            <div className="w-px h-full bg-border group-hover:bg-primary/50 transition-colors mx-auto" />
          </div>
        )}
      </div>

      <SidebarInset>
        {/* Guided Journey Resume Banner — Desktop */}
        {currentCaseId && caseStats && (
          <DesktopJourneyBanner
            caseId={currentCaseId}
            docCount={caseStats.documents}
            findingCount={caseStats.findings}
            hasIntakeExecution={hasIntakeExecution}
            onNavigate={setLocation}
          />
        )}
        {/* pb-20: bottom safe space so page footers and pagers can scroll
            clear of the fixed bottom-right helper cluster. */}
        <main className="flex-1 p-6 pb-20">
          {showContinuityPanel ? (
            <div className="mb-4">
              <CaseIntakeContinuityPanel
                caseId={currentCaseId}
                routePath={location}
                relatedSubject={related_subject_for_case_path(location)}
              />
            </div>
          ) : null}
          {children}
        </main>
      </SidebarInset>
    </>
  );
}

/** Desktop journey banner */
function DesktopJourneyBanner({
  caseId,
  docCount,
  findingCount,
  hasIntakeExecution,
  onNavigate,
}: {
  caseId: number;
  docCount: number;
  findingCount: number;
  hasIntakeExecution: boolean;
  onNavigate: (path: string) => void;
}) {
  let step = 0;
  let label = "Upload Documents";
  let desc = "Start by uploading your evidence documents";

  if (docCount > 0 && findingCount === 0) {
    step = 1;
    label = "Open Intake Spine";
    desc = "Run governed reconstruction against preserved evidence";
  }
  if (hasIntakeExecution && findingCount === 0) {
    step = 2;
    label = "Review Spine Receipts";
    desc = "Inspect sealed deterministic receipts and downstream projections";
  } else if (findingCount > 0 && !hasIntakeExecution) {
    step = 2;
    label = "Review Findings";
    desc = "Review receipt-bound verification records";
  } else if (findingCount > 0 && hasIntakeExecution) {
    step = 3;
    label = "Export & Act";
    desc = "Export reports and take action on your findings";
  }

  const steps = [
    { label: "Upload", icon: Upload },
    { label: "Intake", icon: Shield },
    { label: "Review", icon: Lightbulb },
    { label: "Act", icon: ArrowRight },
  ];

  return (
    <div
      className="flex items-center gap-4 px-6 py-2 bg-primary/5 border-b border-primary/10 cursor-pointer hover:bg-primary/8 transition-colors"
      onClick={() => onNavigate(`/guide/${caseId}`)}
    >
      <Heart className="h-4 w-4 text-primary shrink-0" />
      <div className="flex items-center gap-2">
        {steps.map((s, i) => (
          <div key={s.label} className="flex items-center gap-1">
            <div
              className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                i < step
                  ? "bg-primary/20 text-primary"
                  : i === step
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
              }`}
            >
              {i < step ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <s.icon className="h-3 w-3" />
              )}
              <span>{s.label}</span>
            </div>
            {i < steps.length - 1 && (
              <ArrowRight className="h-3 w-3 text-muted-foreground/30" />
            )}
          </div>
        ))}
      </div>
      <div className="flex-1 min-w-0">
        <span className="text-xs text-muted-foreground truncate">{desc}</span>
      </div>
      <span className="text-xs text-primary font-medium shrink-0">
        Continue →
      </span>
    </div>
  );
}
