import { PhoneNumbers } from "@/components/PhoneNumbers";
import { useState, useMemo, useEffect, useRef } from "react";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useLocation, useSearch, Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { useCase } from "@/contexts/CaseContext";
import { resolve_benefits_case_id } from "@shared/benefits-cascade-reference";
import { tracked_benefit_program_ids } from "@shared/benefits-tracking-scope";
import { Benefits_case_actions, Benefits_cascade_navigator } from "@/components/benefits/BenefitsCascadeNavigator";
import { useAuth } from "@/core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowLeft, Search, Phone, ExternalLink, FileText,
  Heart, Shield, Home as HomeIcon, Utensils, Zap,
  Baby, Users, Star, AlertTriangle, CheckCircle2,
  ChevronDown, ChevronUp, Clock, MapPin, DollarSign,
  Loader2, Sparkles, Filter, X, Printer,
  HelpCircle, Stethoscope, Scale,
  HandHeart, Landmark, Globe, LifeBuoy, Brain,
  Plus, ClipboardList, ArrowRight, Send,
  Building2, Map, UploadCloud, Wrench, FolderOpen,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { FlagArea } from "@/components/CommitToCase";
import { NextStepBar } from "@/components/NextStepBar";
import { StationNav } from "@/components/station-nav";
import { Benefits_directory_categories, Benefits_resource_sections } from "@/components/benefits/BenefitsResourceSections";
import Benefits_registry_programs from "@/components/benefits/BenefitsRegistryPrograms";
import { Crisis_line, Crisis_numbers } from "@/components/benefits/CrisisNumbers";
import { StoryHelpCard } from "@/components/StoryHelpCard";
import { CRISIS_NUMBERS } from "@shared/crisis-numbers";
import { format_date } from "./FindHelp";
import { use_handed_words } from "@/lib/typed-words";

/* ─── Category Icons & Colors ─── */

const CATEGORY_META: Record<string, { icon: React.ElementType; color: string; label: string }> = {
  food: { icon: Utensils, label: "Food Assistance", color: "text-green-400" },
  healthcare: { icon: Stethoscope, label: "Healthcare", color: "text-blue-400" },
  housing: { icon: HomeIcon, label: "Housing", color: "text-amber-400" },
  utilities: { icon: Zap, label: "Utilities", color: "text-yellow-400" },
  cash_assistance: { icon: DollarSign, label: "Cash Assistance", color: "text-emerald-400" },
  burial_bereavement: { icon: Heart, label: "Burial & Bereavement", color: "text-purple-400" },
  elder_care: { icon: Users, label: "Elder Care", color: "text-teal-400" },
  domestic_violence: { icon: Shield, label: "Domestic Violence", color: "text-rose-400" },
  disability: { icon: HandHeart, label: "Disability", color: "text-indigo-400" },
  veterans: { icon: Star, label: "Veterans", color: "text-amber-500" },
  children_families: { icon: Baby, label: "Children & Families", color: "text-pink-400" },
  tribal_indigenous: { icon: Globe, label: "Tribal & Indigenous", color: "text-orange-400" },
  immigration: { icon: Landmark, label: "Immigration", color: "text-cyan-400" },
  legal_aid: { icon: Scale, label: "Legal Aid", color: "text-sky-400" },
  crisis_hotline: { icon: LifeBuoy, label: "Crisis Hotlines", color: "text-red-400" },
  mental_health: { icon: Brain, label: "Mental Health", color: "text-sky-400" },
};

const URGENCY_META: Record<string, { label: string; color: string; bgColor: string }> = {
  immediate: { label: "Call Now", color: "text-red-300", bgColor: "bg-red-500/15 border-red-500/30" },
  soon: { label: "Apply Soon", color: "text-amber-300", bgColor: "bg-amber-500/15 border-amber-500/30" },
  when_ready: { label: "When Ready", color: "text-blue-300", bgColor: "bg-blue-500/15 border-blue-500/30" },
};

/** The program registry says critical, high and medium for the same three steps. */
const REGISTRY_URGENCY: Record<string, string> = { critical: "immediate", high: "soon", medium: "when_ready" };
const urgency_of = (program: { urgency: string }) => REGISTRY_URGENCY[program.urgency] ?? program.urgency;

const CRISIS_CATEGORY = "crisis_hotline";

/* ─── Program Card Component ─── */

function ProgramCard({
  program,
  matchReasons,
  isLocalized,
  stateDetected,
  isExpanded,
  onToggle,
  onTrackApplication,
  isTracked,
}: {
  program: any;
  matchReasons?: string[];
  isLocalized?: boolean;
  stateDetected?: string | null;
  isExpanded: boolean;
  onToggle: () => void;
  onTrackApplication?: () => void;
  isTracked?: boolean;
}) {
  const catMeta = CATEGORY_META[program.category] || { icon: HelpCircle, label: program.category, color: "text-muted-foreground" };
  const urgMeta = URGENCY_META[urgency_of(program)] || URGENCY_META.when_ready;
  const CatIcon = catMeta.icon;

  return (
    <Card
      className={cn(
        "transition-all duration-200 cursor-pointer border",
        isExpanded
          ? "bg-card/80 border-primary/30 shadow-lg shadow-primary/5"
          : "bg-card/50 border-border/50 hover:border-border hover:bg-card/70",
      )}
      onClick={onToggle}
    >
      <CardContent className="p-0">
        {/* Header */}
        <div className="p-4 pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className={cn("mt-0.5 p-2 rounded-lg bg-muted/50", catMeta.color)}>
                <CatIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-foreground text-sm leading-tight">
                  {program.short_name || program.name}
                </h3>
                {isLocalized && stateDetected && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-primary/70 mt-0.5">
                    <MapPin className="w-2.5 h-2.5" />
                    {stateDetected} program
                  </span>
                )}
                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                  {program.what_it_does}
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0.5 border", urgMeta.bgColor, urgMeta.color)}>
                {urgMeta.label}
              </Badge>
              {isTracked && (
                <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 border bg-green-500/10 border-green-500/30 text-green-400">
                  Tracking
                </Badge>
              )}
            </div>
          </div>

          {/* Match reasons */}
          {matchReasons && matchReasons.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {matchReasons.slice(0, 3).map((reason, i) => (
                <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary/80">
                  {reason}
                </span>
              ))}
            </div>
          )}

          {/* Expand indicator */}
          <div className="flex items-center justify-center mt-2">
            {isExpanded ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </div>
        </div>

        {/* Expanded details */}
        {isExpanded && (
          <div className="border-t border-border/50 p-4 space-y-4" onClick={(e) => e.stopPropagation()}>
            {/* Who qualifies */}
            <div>
              <h4 className="text-xs font-semibold text-foreground/80 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />
                Who Qualifies
              </h4>
              <p className="text-sm text-muted-foreground leading-relaxed">{program.who_qualifies}</p>
              {program.income_threshold && (
                <p className="text-xs text-muted-foreground/70 mt-1">
                  Income limit: {program.income_threshold}
                </p>
              )}
            </div>

            {/* Max benefit */}
            {program.max_benefit && (
              <div>
                <h4 className="text-xs font-semibold text-foreground/80 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                  Benefit Amount
                </h4>
                <p className="text-sm text-muted-foreground">{program.max_benefit}</p>
              </div>
            )}

            {/* Where the rule and amount come from */}
            {program.rule_sources?.length > 0 && (
              <ul className="text-xs text-muted-foreground space-y-1">
                {program.rule_sources.map((source: { label: string; url: string; read_on: string }) => (
                  <li key={source.url}>
                    Source: <a href={source.url} target="_blank" rel="noopener noreferrer" className="underline">{source.label}</a>, read {format_date(source.read_on)}
                  </li>
                ))}
              </ul>
            )}

            {/* How to apply */}
            <div>
              <h4 className="text-xs font-semibold text-foreground/80 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-blue-400" />
                How to Apply
              </h4>
              <ol className="space-y-1.5">
                {program.how_to_apply.map((step: string, i: number) => (
                  <li key={i} className="text-sm text-muted-foreground flex gap-2">
                    <span className="text-primary/60 font-mono text-xs mt-0.5 shrink-0">{i + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Documents needed */}
            <div>
              <h4 className="text-xs font-semibold text-foreground/80 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-amber-400" />
                Documents You May Need
              </h4>
              <ul className="space-y-1">
                {program.documents_needed.map((doc: string, i: number) => (
                  <li key={i} className="text-sm text-muted-foreground flex items-start gap-2">
                    <span className="text-muted-foreground/40 mt-1.5 shrink-0">•</span>
                    <span>{doc}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Deadlines */}
            {program.deadlines && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                <h4 className="text-xs font-semibold text-amber-300 uppercase tracking-wider mb-1 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Important Deadline
                </h4>
                <p className="text-sm text-amber-200/80">{program.deadlines}</p>
              </div>
            )}

            {/* Contact info */}
            <div className="flex flex-wrap gap-2">
              {program.phone && !/\d/.test(program.phone) && (
                <p className="text-sm text-muted-foreground">{program.phone}</p>
              )}
              {program.phone && /\d/.test(program.phone) && (
                <PhoneNumbers
                  value={program.phone}
                  className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg bg-green-500/15 text-green-300 hover:bg-green-500/25 transition-colors border border-green-500/20"
                  icon={<Phone className="w-3.5 h-3.5" />}
                />
              )}
              {program.website && (
                <a
                  href={program.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 transition-colors border border-blue-500/20"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Visit Website
                </a>
              )}
            </div>

            {/* Track Application Button */}
            {onTrackApplication && !isTracked && (
              <Button
                variant="outline"
                size="sm"
                onClick={onTrackApplication}
                className="w-full text-xs border-primary/30 text-primary hover:bg-primary/10"
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" />
                Track This Program or Resource
              </Button>
            )}
            {isTracked && (
              <div className="p-2.5 rounded-lg bg-green-500/10 border border-green-500/20 text-center">
                <p className="text-xs text-green-400 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  You're tracking this application
                </p>
              </div>
            )}

            {/* Commit to Case */}
            <div className="flex items-center gap-2 pt-1">
              <FlagArea location="benefits_navigator" targetId={program.id} targetType="benefit" message={`Review benefit: ${program.short_name || program.name}`} />
            </div>

            {/* LumenSend Actions */}
            <div className="flex gap-2">
              <LumenSendButton
                label="Apply via LumenSend"
                type="application"
                program_id={program.id}
                state={stateDetected}
              />
              <LumenSendButton
                label="Appeal Denial"
                type="appeal"
                program_id={program.id}
                state={stateDetected}
                variant="ghost"
              />
            </div>

            {/* Note */}
            {program.note && (
              <p className="text-xs text-muted-foreground/60 italic border-l-2 border-muted pl-3">
                {program.note}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ─── LumenSend Button Helper ─── */

function LumenSendButton({
  label,
  type,
  program_id,
  state,
  variant = "outline",
}: {
  label: string;
  type: string;
  program_id?: string;
  state?: string | null;
  variant?: "outline" | "ghost";
}) {
  const [, navigateTo] = useLocation();
  return (
    <Button
      variant={variant}
      size="sm"
      className={cn(
        "text-xs flex-1",
        variant === "outline"
          ? "text-amber-400 border-amber-400/30 hover:bg-amber-500/10"
          : "text-muted-foreground hover:text-amber-400"
      )}
      onClick={(e) => {
        e.stopPropagation();
        const params = new URLSearchParams();
        params.set("type", type);
        if (program_id) params.set("programId", program_id);
        if (state) params.set("state", state);
        navigateTo(`/lumensend?${params.toString()}`);
      }}
    >
      <Send className="w-3 h-3 mr-1" />
      {label}
    </Button>
  );
}

/* ─── Document Checklist Component ─── */

function DocumentChecklist({ programIds }: { programIds: string[] }) {
  const { data: checklist, isLoading } = trpc.benefits.documentChecklist.useQuery(
    { programIds },
    { enabled: programIds.length > 0 },
  );

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span className="text-sm">Building your document checklist...</span>
      </div>
    );
  }

  if (!checklist || checklist.length === 0) return null;

  return (
    <Card className="bg-card/50 border-border/50">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <FileText className="w-4 h-4 text-amber-400" />
          Your Document Checklist
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Gather these documents to apply for your matched programs. Items needed by more programs are listed first.
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {checklist.map((item: any, i: number) => (
          <div key={i} className="flex items-start gap-3 p-2 rounded-lg hover:bg-muted/30 transition-colors">
            <div className="mt-0.5 w-5 h-5 rounded border border-border/60 flex items-center justify-center shrink-0">
              <span className="text-[10px] text-muted-foreground">{i + 1}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-foreground/90">{item.document}</p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Needed for: {item.programs.join(", ")}
              </p>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/* ─── Category Filter Chips ─── */

function CategoryFilters({
  categories,
  selected,
  onToggle,
}: {
  categories: { category: string; label: string; count: number }[];
  selected: Set<string>;
  onToggle: (cat: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {categories.map((cat) => {
        const meta = CATEGORY_META[cat.category];
        const CatIcon = meta?.icon || HelpCircle;
        const isActive = selected.has(cat.category);
        return (
          <button
            key={cat.category}
            onClick={() => onToggle(cat.category)}
            className={cn(
              "inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full border transition-all",
              isActive
                ? "bg-primary/15 border-primary/40 text-primary"
                : "bg-muted/30 border-border/50 text-muted-foreground hover:border-border hover:bg-muted/50",
            )}
          >
            <CatIcon className="w-3 h-3" />
            {cat.label}
            <span className="text-[10px] opacity-60">({cat.count})</span>
          </button>
        );
      })}
    </div>
  );
}

/* ─── State Selector Component ─── */

function StateSelector({
  selectedState,
  onStateChange,
  detectedState,
}: {
  selectedState: string | null;
  onStateChange: (state: string | null) => void;
  detectedState?: string | null;
}) {
  const { data: allStates } = trpc.benefits.statesWithOverlays.useQuery();

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <MapPin className="w-4 h-4 text-primary/60 shrink-0" />
        <span className="text-sm text-muted-foreground shrink-0">Your state:</span>
      </div>
      <Select
        value={selectedState || "all"}
        onValueChange={(v) => onStateChange(v === "all" ? null : v)}
      >
        <SelectTrigger className="w-[200px] h-8 text-sm bg-background/50 border-border/50">
          <SelectValue placeholder="All states (federal)" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All states (federal only)</SelectItem>
          {allStates && allStates.map((code: string) => (
            <SelectItem key={code} value={code}>
              {code} {code === detectedState ? "(detected)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {detectedState && !selectedState && (
        <button
          onClick={() => onStateChange(detectedState)}
          className="text-xs text-primary hover:text-primary/80 underline underline-offset-2 shrink-0"
        >
          Use detected: {detectedState}
        </button>
      )}
      {selectedState && (
        <button
          onClick={() => onStateChange(null)}
          className="text-xs text-muted-foreground hover:text-foreground shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}


/* ─── Main Benefits Navigator Page ─── */

export default function BenefitsNavigator() {
  const [, navigate] = useLocation();
  const searchString = useSearch();
  const params = new URLSearchParams(searchString);
  const { user } = useAuth();

  // Get context from URL params
  const initialText = use_handed_words("benefits", params.get("situation"));
  const pipelineCategory = params.get("category") || undefined;
  const pipelineId = params.get("pipeline") || undefined;
  const initialState = params.get("state") || null;
  const { currentCaseId: current_case_id, cases: available_cases, setCurrentCaseId: set_current_case_id } = useCase();
  const requested_case_id = params.get("case_id") ?? params.get("caseId");
  const case_id = resolve_benefits_case_id(requested_case_id, current_case_id, available_cases);
  useEffect(() => {
    if (case_id && case_id !== current_case_id) set_current_case_id(case_id);
  }, [case_id, current_case_id, set_current_case_id]);

  // State
  const [situationText, setSituationText] = useState(initialText);
  // What was last searched for. Typing changes the box, and the button sends it.
  const [submitted_text, set_submitted_text] = useState(initialText);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const [showChecklist, setShowChecklist] = useState(false);
  const [hasSearched, setHasSearched] = useState(!!initialText);
  const [selectedState, setSelectedState] = useState<string | null>(initialState);
  const [detectedState, setDetectedState] = useState<string | null>(null);
  const [browseCategoryKeyword, setBrowseCategoryKeyword] = useState<string | null>(null);

  // The category a tile opened. Its programs arrive with its count, so opening it searches for nothing.
  const [opened_category, set_opened_category] = useState<string | null>(params.get("open"));
  const opened_heading = useRef<HTMLHeadingElement>(null);

  // Queries
  const { data: categories, isError: categories_failed, isPlaceholderData: changing_place, refetch: refetch_categories } = trpc.benefits.categories.useQuery(
    selectedState ? { state_code: selectedState } : undefined,
    { placeholderData: keepPreviousData },
  );

  const { data: matchResults, isLoading: isMatching, isError: match_failed, refetch: refetchMatches } = trpc.benefits.match.useQuery(
    {
      situation_text: submitted_text || undefined,
      pipeline_category: pipelineCategory,
      pipeline_id: pipelineId,
      state_code: selectedState || undefined,
    },
    { enabled: hasSearched && submitted_text.length > 0 },
  );

  // Reads the same words for the Find Help problem they fit.
  const { data: story_help } = trpc.lighthouseFindHelp.for_story.useQuery(
    { story: submitted_text.trim() },
    { enabled: hasSearched && submitted_text.trim().length > 0 },
  );
  // A state the person picked stands before one read from their words.
  const help_match = story_help && { ...story_help, state_code: selectedState ?? story_help.state_code };

  // Track existing applications
  const { data: existingApps } = trpc.benefitApps.list.useQuery(
    case_id ? { caseId: case_id } : undefined,
    { enabled: !!user },
  );
  const query_client = useQueryClient();
  // Derive badges from each record's case, including while the next query loads.
  const tracked_program_ids = useMemo(
    () => tracked_benefit_program_ids(user ? existingApps : undefined, case_id),
    [existingApps, case_id, user],
  );

  const createApp = trpc.benefitApps.create.useMutation({
    onSuccess: (app, submitted) => {
      // Mutation variables belong to this submission, even if the selected case changed.
      const submitted_case_id = submitted.caseId ?? null;
      void query_client.invalidateQueries({
        queryKey: getQueryKey(trpc.benefitApps.list, submitted_case_id ? { caseId: submitted_case_id } : undefined, "query"),
        exact: true,
      });
      toast.success("Application tracking started", {
        description: `You're now tracking your ${app.programName} application.`,
      });
    },
    onError: () => {
      toast.error("Failed to start tracking");
    },
  });

  // Detect state from match results
  useEffect(() => {
    if (matchResults && matchResults.length > 0) {
      const firstWithState = matchResults.find((m: any) => m.state_detected);
      if (firstWithState) {
        setDetectedState((firstWithState as any).state_detected);
      }
    }
  }, [matchResults]);

  // Auto-search if we have initial text from URL
  useEffect(() => {
    if (initialText && !hasSearched) {
      setHasSearched(true);
    }
  }, [initialText]);

  // Filter and sort results
  const filteredResults = useMemo(() => {
    if (!matchResults) return [];
    let results = [...matchResults];

    if (selectedCategories.size > 0) {
      results = results.filter((m: any) => selectedCategories.has(m.program.category));
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      results = results.filter((m: any) =>
        (m.program.name ?? "").toLowerCase().includes(q) ||
        (m.program.short_name ?? "").toLowerCase().includes(q) ||
        (m.program.description ?? "").toLowerCase().includes(q) ||
        (m.program.what_it_does ?? "").toLowerCase().includes(q)
      );
    }

    return results;
  }, [matchResults, selectedCategories, searchQuery]);

  // The filter counts what the search found, not what the registry holds.
  const found_categories = useMemo(() => (categories ?? [])
    .map(cat => ({ ...cat, count: (matchResults ?? []).filter((m: any) => m.program.category === cat.category).length }))
    .filter(cat => cat.count > 0 || selectedCategories.has(cat.category)), [categories, matchResults, selectedCategories]);

  // The crisis tile counts and opens the numbers kept in the page, so it is there before, and without, the server.
  const tiles = [
    { category: CRISIS_CATEGORY, label: CATEGORY_META[CRISIS_CATEGORY].label, count: CRISIS_NUMBERS.length },
    ...(categories ?? []).filter(cat => cat.category !== CRISIS_CATEGORY),
  ];
  const opened_tile = tiles.find(tile => tile.category === opened_category);
  // While another state loads, `categories` is still the last state's. Its programs must
  // not be shown, counted or tracked under the new one.
  const opened_programs = changing_place ? [] : categories?.find(cat => cat.category === opened_category)?.programs ?? [];

  const open_category = (category: string) => {
    set_opened_category(category);
    // Already open: go back to it.
    opened_heading.current?.focus();
  };
  useEffect(() => { if (opened_category) opened_heading.current?.focus(); }, [opened_category]);

  const matchedProgramIds = useMemo(() => {
    if (!filteredResults) return [];
    return filteredResults.map((m: any) => m.program.id);
  }, [filteredResults]);

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const toggleCard = (id: string) => {
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSearch = () => {
    if (!situationText.trim()) {
      toast.error("Please describe your situation first");
      return;
    }
    set_opened_category(null);
    setHasSearched(true);
    // New words are a new lookup. The same words again are asked again.
    if (situationText === submitted_text) refetchMatches();
    else set_submitted_text(situationText);
  };

  const handleTrackApplication = (program: any) => {
    if (!user) {
      toast.error("Please sign in to track applications");
      return;
    }
    if (requested_case_id !== null && !case_id) {
      toast.error("Choose a case you own before linking this application");
      return;
    }
    createApp.mutate({
      programId: program.id,
      programName: program.short_name || program.name,
      caseId: case_id ?? undefined,
      stateCode: selectedState || detectedState || undefined,
      applicationUrl: program.website || undefined,
      documentsNeeded: program.documents_needed || [],
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const immediateCount = filteredResults.filter((m: any) => urgency_of(m.program) === "immediate").length;
  const localizedCount = filteredResults.filter((m: any) => m.is_localized).length;

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-border/50 bg-card/30">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center gap-3 mb-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/welcome")}
              className="text-muted-foreground hover:text-foreground -ml-2"
            >
              <ArrowLeft className="w-4 h-4 mr-1" />
              Back
            </Button>
            {user && (existingApps?.length ?? 0) > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate("/my-applications")}
                className="text-xs ml-auto"
              >
                <ClipboardList className="w-3.5 h-3.5 mr-1" />
                My Applications ({existingApps?.length})
              </Button>
            )}
          </div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-primary" />
                Benefits Navigator
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                Find government programs and resources you may be eligible for inside the larger Luminari case-building workshop.
                Tell us what's going on, and we'll show available help while preserving proven resource data.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrint}
              className="shrink-0 text-xs print:hidden"
            >
              <Printer className="w-3.5 h-3.5 mr-1" />
              Print
            </Button>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <StationNav />
        <Crisis_line on_show_all={() => open_category(CRISIS_CATEGORY)} />
        {opened_tile && (
          <section aria-labelledby="opened-category" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="opened-category" ref={opened_heading} tabIndex={-1} className="scroll-mt-20 text-base font-semibold text-foreground outline-none">
                {opened_tile.label}
              </h2>
              <Button variant="outline" size="sm" onClick={() => set_opened_category(null)}>
                <X className="mr-1 h-3.5 w-3.5" />
                Close this list
              </Button>
            </div>
            {opened_category === CRISIS_CATEGORY ? <Crisis_numbers /> : opened_programs.map((program: any) => (
              <ProgramCard
                key={program.id}
                program={program}
                isExpanded={expandedCards.has(program.id)}
                onToggle={() => toggleCard(program.id)}
                onTrackApplication={user ? () => handleTrackApplication(program) : undefined}
                isTracked={tracked_program_ids.has(program.id)}
              />
            ))}
            {opened_category !== CRISIS_CATEGORY && changing_place && (
              <p role="status" className="text-sm text-muted-foreground">
                Loading the programs{selectedState ? ` for ${selectedState}` : ""}…
              </p>
            )}
            {opened_category !== CRISIS_CATEGORY && !changing_place && opened_programs.length === 0 && (
              <p className="text-sm text-muted-foreground">
                We don't have a guided program for this yet{selectedState ? ` in ${selectedState}` : ""}. Look through the registry references below, or <a href="tel:211" className="underline underline-offset-2">call 2-1-1</a> and ask what's near you.
              </p>
            )}
          </section>
        )}
        <Benefits_case_actions case_id={case_id} state_code={selectedState} />
        <Benefits_cascade_navigator case_id={case_id} state_code={selectedState} initial_scenario_id={params.get("cascade")} on_benefit_search={(query, resource_query) => {
          setSituationText(query);
          set_submitted_text(query);
          setSearchQuery("");
          set_opened_category(null);
          setBrowseCategoryKeyword(resource_query);
          setSelectedCategories(new Set());
          setHasSearched(true);
        }} />

        {/* Search / Situation Input */}
        <Card className="bg-card/50 border-border/50">
          <CardContent className="p-4 space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground/80 mb-2 block">
                Tell us what's happening in your life right now
                <Badge variant="outline" className="ml-2 text-[10px] align-middle bg-blue-500/10 border-blue-500/30 text-blue-200">guided search / prototype</Badge>
              </label>
              <p className="text-xs text-muted-foreground mb-3">
                Use your own words. You can mention things like losing a job, needing food, dealing with a death in the family,
                housing problems, health issues, or anything else. We'll find programs that can help.
              </p>
              <Textarea
                aria-label="Your situation, in your own words"
                value={situationText}
                onChange={(e) => setSituationText(e.target.value)}
                placeholder="Example: My grandfather just passed away and we can't afford the funeral. I also lost my job last month and I have two kids to feed..."
                className="min-h-[100px] bg-background/50 border-border/50 text-sm resize-none"
              />
            </div>

            {/* State Selector */}
            <div className="p-3 rounded-lg bg-muted/20 border border-border/30">
              <StateSelector
                selectedState={selectedState}
                onStateChange={(state) => {
                  setSelectedState(state);
                  if (hasSearched) {
                    // Re-trigger search with new state
                    setTimeout(() => refetchMatches(), 100);
                  }
                }}
                detectedState={detectedState}
              />
              <p className="text-[10px] text-muted-foreground mt-2 ml-6">
                Selecting your state shows local program names, phone numbers, and state-specific benefits you may qualify for.
              </p>
            </div>

            <div className="flex items-center justify-between">
              <p className="text-[10px] text-muted-foreground">
                Your information stays private and is never shared.
              </p>
              <Button
                onClick={handleSearch}
                disabled={!situationText.trim() || isMatching}
                className="px-6"
                size="sm"
              >
                {isMatching ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    Finding programs...
                  </>
                ) : (
                  <>
                    <Search className="w-4 h-4 mr-1.5" />
                    Find Help
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Search existing programs, independently of guided matching. */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            aria-label="Search programs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search programs..."
            className="pl-9 bg-background/50 border-border/50 text-sm h-9"
          />
          {searchQuery && (
            <button
              aria-label="Clear program search"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <Benefits_registry_programs
          search_query={searchQuery}
          browse_category_keyword={opened_tile?.label ?? browseCategoryKeyword}
          state_code={selectedState}
        />

        {hasSearched && match_failed && (
          <div role="alert" className="space-y-3">
            <p className="text-sm">The search didn't finish, so we can't say which programs fit. Your words are still in the box.</p>
            <Button variant="outline" size="sm" onClick={() => refetchMatches()}>Search again</Button>
            <StoryHelpCard match={help_match} default_state={selectedState} in_intake={false} />
          </div>
        )}

        {/* Results */}
        {hasSearched && matchResults?.length === 0 && (
          <div className="space-y-4">
            <div role="status" className="space-y-1">
              <h2 className="text-base font-semibold">We don't have a program that clearly fits what you wrote</h2>
              <p className="text-sm text-muted-foreground">
                That doesn't mean there is no help. Lighthouse holds only a few programs so far, and we'd rather say so than send you to the wrong one.
              </p>
            </div>
            <StoryHelpCard match={help_match} default_state={selectedState} in_intake={false} />
          </div>
        )}
        {hasSearched && matchResults && matchResults.length > 0 && (
          <>
            {/* State Detection Banner */}
            {(detectedState || selectedState) && localizedCount > 0 && (
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 flex items-start gap-3">
                <MapPin className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm text-foreground/90">
                    Showing <strong>{localizedCount}</strong> {selectedState || detectedState} program{localizedCount !== 1 ? "s" : ""} with local names, phone numbers, and application links.
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    State-specific programs are marked with a location badge.
                  </p>
                </div>
              </div>
            )}

            {/* Immediate Help Alert */}
            {immediateCount > 0 && (
              <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/20 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-400 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-red-300">
                    {immediateCount} program{immediateCount > 1 ? "s" : ""} for immediate help
                  </h3>
                  <p className="text-xs text-red-300/70 mt-0.5">
                    These programs can help right now. Look for the "Call Now" badge below.
                  </p>
                </div>
              </div>
            )}

            {/* Results Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  {filteredResults.length} guided program match{filteredResults.length !== 1 ? "es" : ""}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Guided matches for your situation and selected category filters
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant={showChecklist ? "default" : "outline"}
                  size="sm"
                  onClick={() => setShowChecklist(!showChecklist)}
                  className="text-xs"
                >
                  <FileText className="w-3.5 h-3.5 mr-1" />
                  Document Checklist
                </Button>
              </div>
            </div>

            {/* Category Filters */}
            {found_categories.length > 0 && (
              <div>
                <h3 className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Filter className="w-3 h-3" />
                  Filter by category
                </h3>
                <CategoryFilters
                  categories={found_categories}
                  selected={selectedCategories}
                  onToggle={toggleCategory}
                />
                {selectedCategories.size > 0 && (
                  <button
                    onClick={() => setSelectedCategories(new Set())}
                    className="text-xs text-primary hover:text-primary/80 mt-1.5"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}

            {/* Document Checklist */}
            {showChecklist && matchedProgramIds.length > 0 && (
              <DocumentChecklist programIds={matchedProgramIds} />
            )}

            {/* Program Cards */}
            <div className="space-y-3">
              {filteredResults.map((match: any) => (
                <ProgramCard
                  key={match.program.id}
                  program={match.program}
                  matchReasons={match.match_reasons}
                  isLocalized={match.is_localized}
                  stateDetected={match.state_detected}
                  isExpanded={expandedCards.has(match.program.id)}
                  onToggle={() => toggleCard(match.program.id)}
                  onTrackApplication={user ? () => handleTrackApplication(match.program) : undefined}
                  isTracked={tracked_program_ids.has(match.program.id)}
                />
              ))}
            </div>

            {filteredResults.length === 0 && (
              <p className="text-sm text-muted-foreground py-4">
                No guided programs match your current filters. Search the registry above by program or organization name, or change your guided filters.
              </p>
            )}

            {help_match?.problem && <StoryHelpCard match={help_match} default_state={selectedState} in_intake={false} />}

            {/* Bottom Help */}
            <Card className="bg-muted/20 border-border/30">
              <CardContent className="p-4 text-center">
                <p className="text-sm text-muted-foreground">
                  Not finding what you need?
                </p>
                <p className="text-xs text-muted-foreground/70 mt-1 mb-3">
                  Check whether <strong className="text-foreground">2-1-1</strong> serves your location and what hours your local service is available.
                </p>
                <div className="flex items-center justify-center gap-3">
                  <a
                    href="tel:211"
                    className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-lg bg-green-500/15 text-green-300 hover:bg-green-500/25 transition-colors border border-green-500/20"
                  >
                    <Phone className="w-4 h-4" />
                    Call 2-1-1
                  </a>
                  <a
                    href="https://www.211.org"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm px-4 py-2 rounded-lg bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 transition-colors border border-blue-500/20"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Visit 211.org
                  </a>
                </div>
              </CardContent>
            </Card>
          </>
        )}

        {/* Browse All Categories (when no search) */}
        {!hasSearched && (
          <div>
            <h2 className="text-sm font-semibold text-foreground mb-1">
              Guided benefit starting points
            </h2>
            <p className="text-xs text-muted-foreground mb-3">These are the navigator's curated guidance programs. Source-directory records and their reviewed categories are shown separately below.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {tiles.map(cat => {
                const meta = CATEGORY_META[cat.category];
                const CatIcon = meta?.icon || HelpCircle;
                return (
                  <button
                    key={cat.category}
                    onClick={() => open_category(cat.category)}
                    className="p-4 rounded-lg bg-card/50 border border-border/50 hover:border-border hover:bg-card/70 transition-all text-left group"
                  >
                    <div className="flex items-center gap-3">
                      <div className={cn("p-2 rounded-lg bg-muted/50 group-hover:bg-muted/80 transition-colors", meta?.color)}>
                        <CatIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-medium text-foreground">{cat.label}</h3>
                        <p className="text-xs text-muted-foreground">
                          {changing_place && cat.category !== CRISIS_CATEGORY
                            ? "Loading…"
                            : `${cat.count} ${cat.category === CRISIS_CATEGORY ? "number" : "program"}${cat.count !== 1 ? "s" : ""}`}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {categories_failed && !categories && (
              <p className="mt-3 text-sm text-muted-foreground">
                The other categories didn't load.{" "}
                <button type="button" onClick={() => refetch_categories()} className="min-h-11 underline underline-offset-2">Try again</button>
              </p>
            )}
          </div>
        )}
        <Benefits_directory_categories state_code={selectedState} />
        <Benefits_resource_sections />
      </div>
      <NextStepBar
        context="Review the available programs and resources. You can track an application or continue building your case."
        steps={[
          { label: "Control Room", href: "/control-room", icon: "map", variant: "primary", description: "Review your full committed case state" },
          { label: "Procedural Paths", href: "/enforcement-pathway", icon: "scale", description: "Choose your enforcement route" },
          { label: "FOIA Tracker", href: "/foia-tracking", icon: "file", description: "Track information requests" },
        ]}
      />
    </div>
  );
}
