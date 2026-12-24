import { useState, useRef, useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import { caseWorkspacePath } from "@/lib/caseNavigation";
import { useAuth } from "@/core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { QuietCrisisLine } from "@/components/benefits/QuietCrisisLine";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Scale, Send, Loader2, ArrowLeft, CheckCircle2,
  FileText, Upload, ArrowRight, Heart, Sparkles,
  Volume2, VolumeX,
} from "lucide-react";
import { Streamdown } from "streamdown";
import { toast } from "sonner";
import { getLoginUrl } from "@/const";
import {
  clear_case_intake_origin_context,
  read_case_intake_origin_context,
} from "@/lib/caseIntakeContinuity";
import { Switch } from "@/components/ui/switch";
import { ActByDateField, use_act_by_date } from "@/components/ActByDateField";
import { SpeakButton } from "@/components/SpeakButton";
import { intake_opening } from "@/lib/intake-openings";
import { StoryHelpCard } from "@/components/StoryHelpCard";
import type { StoryFindHelp } from "@shared/find-help";
import { ALL_PLACES } from "@shared/jurisdiction-substrate";
import { use_handed_words } from "@/lib/typed-words";
import { server_refusal, type NoAnswerReason } from "@/lib/server-refusal";
import { INTAKE_STATEMENT_LIMIT } from "@shared/declared-intake-context";
import { WordsKeptNotice } from "@/components/WordsKeptNotice";

type IntakeMessage = {
  role: "assistant" | "user";
  content: string;
};

type IntakePlan = {
  caseName: string;
  caseDescription: string;
  domain: string;
  pipelineType: string;
  selectionBasis: "explicit_pipeline" | "deterministic_rules" | "general_fallback";
  documentChecklist: { label: string; description: string; priority: "essential" | "helpful" | "optional" }[];
  nextSteps: string[];
  ready: boolean;
};

type IntakeAssistance = {
  mode: "language_model" | "deterministic";
  scope: "wording_only";
  user_content_shared_with_model: false;
  reason?: string;
};

type ConversationIntakeDraft = {
  messages: IntakeMessage[];
  input: string;
  plan: IntakePlan | null;
  caseName: string;
  caseNameEdited: boolean;
  conversationalWording: boolean;
  actByDate?: string | null;
  story_help?: StoryFindHelp | null;
  picked_state?: string | null;
};

function readConversationDraft(key: string): ConversationIntakeDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(key);
    return value ? JSON.parse(value) as ConversationIntakeDraft : null;
  } catch {
    sessionStorage.removeItem(key);
    return null;
  }
}

export default function Intake() {
  const [, setLocation] = useLocation();
  const searchString = useSearch();
  const params = useMemo(() => new URLSearchParams(searchString), [searchString]);
  const situation = params.get("situation") || "other";
  // A topic code. An older saved link may carry a sentence instead.
  const is_topic_code = /^[\w-]+$/.test(situation);
  const situationId = is_topic_code ? situation : "other";
  const existingCaseId = Number(params.get("caseId") || 0);
  const isAddingContext = params.get("mode") === "add_context"
    && Number.isSafeInteger(existingCaseId)
    && existingCaseId > 0;
  const draftKey = `luminari-conversation-intake-draft:v1:${isAddingContext ? existingCaseId : "new"}:${situationId}`;
  const { user } = useAuth();
  const [restoredDraft] = useState(() => readConversationDraft(draftKey));

  const [messages, setMessages] = useState<IntakeMessage[]>(
    restoredDraft?.messages ?? [{
      role: "assistant",
      content: isAddingContext
        ? "Add the context you want preserved with this case. I will keep your words as a declared intake source and link them back to where you started."
        : intake_opening(situationId).opener,
    }],
  );
  const handed_story = use_handed_words("intake", is_topic_code ? undefined : "");
  const [input, setInput] = useState(handed_story || (restoredDraft?.input ?? ""));
  const [isThinking, setIsThinking] = useState(false);
  const [refusal, set_refusal] = useState<NoAnswerReason | null>(null);
  const [plan, setPlan] = useState<IntakePlan | null>(restoredDraft?.plan ?? null);
  const [story_help, set_story_help] = useState(restoredDraft?.story_help ?? null);
  const [caseName, setCaseName] = useState(
    restoredDraft?.caseName ?? restoredDraft?.plan?.caseName ?? "",
  );
  const [caseNameEdited, setCaseNameEdited] = useState(
    restoredDraft?.caseNameEdited ?? false,
  );
  const caseNameEditedRef = useRef(restoredDraft?.caseNameEdited ?? false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSavingContext, setIsSavingContext] = useState(false);
  const [conversationalWording, setConversationalWording] = useState(
    restoredDraft?.conversationalWording ?? false,
  );
  const [assistance, setAssistance] = useState<IntakeAssistance | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [autoReadEnabled, setAutoReadEnabled] = useState(false);
  const lastAutoReadIndexRef = useRef<number>(-1);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const story_help_ref = useRef<HTMLDivElement>(null);

  const intakeConverse = trpc.intake.converse.useMutation();
  const createCase = trpc.intake.createCase.useMutation();
  const addContext = trpc.intake.addContext.useMutation();
  const logEvent = trpc.analytics.logEvent.useMutation();

  const act_by = use_act_by_date(
    messages.filter(message => message.role === "user").map(message => message.content).join("\n"),
    restoredDraft?.actByDate ?? null,
  );
  const [picked_state, set_picked_state] = useState<string | null>(restoredDraft?.picked_state ?? null);
  const state_code = picked_state ?? story_help?.state_code ?? "";
  const [showJurisdictionStep, setShowJurisdictionStep] = useState(false);

  useEffect(() => {
    sessionStorage.setItem(draftKey, JSON.stringify({
      messages,
      input,
      plan,
      caseName,
      caseNameEdited,
      conversationalWording,
      actByDate: act_by.edited,
      story_help,
      picked_state,
    } satisfies ConversationIntakeDraft));
  }, [draftKey, messages, input, plan, caseName, caseNameEdited, conversationalWording, act_by.edited, story_help, picked_state]);

  // Auto-scroll to bottom
  useEffect(() => {
    // The hotline is at the top of the help card, so don't scroll past it.
    if (story_help?.partner_danger && !isThinking) {
      story_help_ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    // Until the person has written something, the page stays at its top.
    if (messages.some(message => message.role === "user")) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isThinking, story_help]);

  // Auto-read new advocate messages when accessibility mode is enabled
  useEffect(() => {
    if (!autoReadEnabled) return;
    const assistantMessages = messages.filter((m) => m.role === "assistant");
    const latestIndex = assistantMessages.length - 1;
    if (latestIndex < 0 || latestIndex <= lastAutoReadIndexRef.current) return;
    lastAutoReadIndexRef.current = latestIndex;
    const latestMsg = assistantMessages[latestIndex];
    if (!latestMsg?.content?.trim()) return;
    // Small delay to let the message render
    const timer = setTimeout(() => {
      if (window.speechSynthesis.speaking) window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(latestMsg.content);
      utterance.rate = 0.88;
      utterance.pitch = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find(
        (v) => v.lang.startsWith("en") && (v.name.includes("Natural") || v.name.includes("Samantha") || v.name.includes("Google"))
      );
      if (preferred) utterance.voice = preferred;
      utterance.onend = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    }, 400);
    return () => clearTimeout(timer);
  }, [messages, autoReadEnabled]);

  // Focus textarea on load
  useEffect(() => {
    setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 300);
  }, []);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || isThinking) return;

    const userMsg: IntakeMessage = { role: "user", content: text };
    // Only the person's own messages are read, so only those are sent, and only those count.
    const said = [...messages, userMsg].filter(message => message.role === "user");
    if (said.length > INTAKE_STATEMENT_LIMIT) {
      set_refusal("conversation_full");
      return;
    }
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    set_refusal(null);
    setIsThinking(true);

    try {
      const result = await intakeConverse.mutateAsync({
        situationType: situationId,
        conversationalWording,
        messages: said.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      });

      setMessages((prev) => [...prev, { role: "assistant", content: result.reply }]);
      setAssistance(result.assistance);
      set_story_help(result.find_help);

      if (result.plan) {
        setPlan(result.plan);
        if (!caseNameEditedRef.current) {
          setCaseName(result.plan.caseName);
        }
      }
    } catch (err) {
      // Nothing was answered, so the words go back in the box instead of standing in the conversation as sent.
      setMessages(messages);
      setInput(text);
      set_refusal(server_refusal(err) ?? "own_error");
    } finally {
      setIsThinking(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleCreateCase = async () => {
    if (!plan || isCreating) return;
    const normalizedCaseName = caseName.trim();
    if (!normalizedCaseName) {
      toast.error("Please give this case a name before continuing.");
      return;
    }
    // Show jurisdiction selector if not already shown
    if (!showJurisdictionStep) {
      setShowJurisdictionStep(true);
      return;
    }
    if (!state_code) {
      toast.error("Please pick your state or territory.");
      return;
    }
    if (!user) {
      window.location.assign(
        getLoginUrl(window.location.pathname + window.location.search),
      );
      return;
    }
    set_refusal(null);
    setIsCreating(true);
    try {
      // Map situation to category
      const categoryMap: Record<string, string> = {
        housing: "housing",
        employment: "employment",
        benefits: "benefits",
        healthcare: "healthcare",
        disability: "disability",
      };
      const category = categoryMap[situationId] || "other";
      
      const userMessages = messages
        .filter((message) => message.role === "user")
        .map((message) => message.content);
      const statements = userMessages.map((text, index) => ({
        prompt_id: `conversation_statement_${index + 1}`,
        text,
      }));
      const result = await createCase.mutateAsync({
        name: normalizedCaseName,
        description: userMessages.join("\n\n") || plan.caseDescription,
        domain: plan.domain || category,
        pipelineType: plan.pipelineType,
        declaration: {
          entry_surface: "conversation_intake",
          selection_basis: plan.selectionBasis,
          selected_pipeline: plan.pipelineType,
          statements,
          state_code,
          ...act_by.declaration,
          language_assistance: {
            requested: conversationalWording,
            scope: "wording_only",
            user_content_shared_with_model: false,
          },
        },
      });
      
      logEvent.mutate({ pipelineType: plan.pipelineType, eventType: "intake_complete" });
      sessionStorage.removeItem(draftKey);
      toast.success("Your case has been created. Let's look at your options.");
      setLocation(caseWorkspacePath(result.id));
    } catch (err: any) {
      const reason = server_refusal(err);
      if (reason) set_refusal(reason);
      else toast.error(err.message || "Could not create the case. Please try again.");
      setIsCreating(false);
    }
  };

  const handleSaveContext = async () => {
    const userMessages = messages
      .filter((message) => message.role === "user")
      .map((message) => message.content.trim())
      .filter(Boolean);
    if (!isAddingContext || userMessages.length === 0 || isSavingContext) return;
    const originContext = read_case_intake_origin_context(existingCaseId);
    if (!originContext) {
      toast.error("The case link for this context expired. Return to the case and choose Add Context again.");
      return;
    }
    if (!user) {
      window.location.assign(
        getLoginUrl(window.location.pathname + window.location.search),
      );
      return;
    }

    set_refusal(null);
    setIsSavingContext(true);
    try {
      await addContext.mutateAsync({
        caseId: existingCaseId,
        declaration: {
          entry_surface: "conversation_intake",
          selection_basis: "existing_case_context",
          selected_pipeline: situationId === "general_investigation" ? "other" : situationId,
          statements: userMessages.map((text, index) => ({
            prompt_id: `context_statement_${index + 1}`,
            text,
          })),
          origin_context: originContext,
          ...act_by.declaration,
          language_assistance: {
            requested: conversationalWording,
            scope: "wording_only",
            user_content_shared_with_model: false,
          },
        },
      });
      sessionStorage.removeItem(draftKey);
      clear_case_intake_origin_context(existingCaseId);
      toast.success("Context preserved with this case.");
      setLocation(originContext.from_route || caseWorkspacePath(existingCaseId));
    } catch (error: any) {
      const reason = server_refusal(error);
      if (reason) set_refusal(reason);
      else toast.error(error?.message || "Could not preserve the context. Please try again.");
      setIsSavingContext(false);
    }
  };

  const toggleSpeech = (text: string) => {
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    } else {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;
      utterance.onend = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
      setIsSpeaking(true);
    }
  };

  const conversationProgress = Math.min(
    ((messages.filter((m) => m.role === "user").length) / 4) * 100,
    plan ? 100 : 90
  );
  const userStatementCount = messages.filter(message => message.role === "user").length;

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Top bar */}
      <header className="border-b border-border/50 px-4 sm:px-6 py-3 flex items-center justify-between shrink-0">
        <h1 className="sr-only">Tell us what happened</h1>
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground"
            onClick={() => setLocation("/welcome")}
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Back</span>
          </Button>
          <div className="h-4 w-px bg-border" />
          <Badge variant="outline" className="text-xs font-normal">
            {isAddingContext
              ? "Adding case context"
              : intake_opening(situationId).label}
          </Badge>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            Understanding your situation
          </div>
          {/* Accessibility: Auto-read toggle */}
          <button
            onClick={() => {
              const next = !autoReadEnabled;
              setAutoReadEnabled(next);
              if (!next && window.speechSynthesis.speaking) {
                window.speechSynthesis.cancel();
                setIsSpeaking(false);
              }
            }}
            title={autoReadEnabled ? "Turn off auto-read (accessibility mode)" : "Turn on auto-read (accessibility mode — reads each message aloud automatically)"}
            aria-label={autoReadEnabled ? "Auto-read on. Click to turn off." : "Auto-read off. Click to enable accessibility mode."}
            aria-pressed={autoReadEnabled}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs border transition-colors ${
              autoReadEnabled
                ? "bg-primary/10 border-primary/30 text-primary"
                : "bg-transparent border-border/40 text-muted-foreground hover:text-foreground hover:border-border"
            }`}
          >
            {autoReadEnabled ? (
              <><Volume2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Auto-read on</span></>
            ) : (
              <><VolumeX className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Auto-read</span></>
            )}
          </button>
        </div>
      </header>
      <QuietCrisisLine />

      {/* Progress bar */}
      <div className="px-4 sm:px-6 pt-3">
        <Progress value={conversationProgress} className="h-1" />
        <p className="text-[10px] text-muted-foreground mt-1.5">
          {isAddingContext
            ? "Your words will be preserved as declared case context"
            : plan
              ? "Ready to set up your case"
              : "Tell me more so I can help you best"}
        </p>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 ${
                msg.role === "user"
                  ? "bg-primary text-primary-foreground rounded-br-md"
                  : "bg-card border border-border rounded-bl-md"
              }`}
            >
              {msg.role === "assistant" ? (
                <div className="space-y-2">
                  <div className="text-sm leading-relaxed">
                    <Streamdown>{msg.content}</Streamdown>
                  </div>
                  <button
                    onClick={() => toggleSpeech(msg.content)}
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors mt-1"
                  >
                    {isSpeaking ? (
                      <><VolumeX className="h-3 w-3" /> Stop reading</>
                    ) : (
                      <><Volume2 className="h-3 w-3" /> Read aloud</>
                    )}
                  </button>
                </div>
              ) : (
                <p className="text-sm leading-relaxed">{msg.content}</p>
              )}
            </div>
          </div>
        ))}

        {isThinking && (
          <div className="flex justify-start">
            <div className="bg-card border border-border rounded-2xl rounded-bl-md px-4 py-3">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Thinking about how to help...
              </div>
            </div>
          </div>
        )}

        {/* Case plan card — appears when deterministic intake has enough context */}
        {plan && !isAddingContext && (
          <div className="flex justify-start">
            <Card className="max-w-[85%] sm:max-w-[75%] border-primary/30 bg-primary/5">
              <CardContent className="p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">
                    Here's what I've put together for you
                  </h3>
                </div>

                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="intake-case-name"
                      className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 block"
                    >
                      Case Name
                    </label>
                    <Input
                      id="intake-case-name"
                      value={caseName}
                      onChange={(event) => {
                        setCaseName(event.target.value);
                        setCaseNameEdited(true);
                        caseNameEditedRef.current = true;
                      }}
                      maxLength={240}
                      aria-describedby="intake-case-name-help"
                      className="h-9 bg-background/70 text-sm font-medium"
                    />
                    <p id="intake-case-name-help" className="text-[10px] text-muted-foreground mt-1.5 leading-relaxed">
                      This is editable workspace metadata. Changing it does not alter your intake statements or uploaded source files.
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">What We'll Look For</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">{plan.caseDescription}</p>
                  </div>
                </div>

                {/* Document checklist */}
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
                    Documents We'll Need
                  </p>
                  <div className="space-y-2">
                    {plan.documentChecklist.map((doc, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2.5 p-2 rounded-md bg-background/50"
                      >
                        <FileText className={`h-3.5 w-3.5 mt-0.5 shrink-0 ${
                          doc.priority === "essential" ? "text-primary" :
                          doc.priority === "helpful" ? "text-amber-400" : "text-muted-foreground"
                        }`} />
                        <div>
                          <p className="text-xs font-medium text-foreground">{doc.label}</p>
                          <p className="text-[10px] text-muted-foreground">{doc.description}</p>
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[9px] shrink-0 ml-auto ${
                            doc.priority === "essential" ? "border-primary/40 text-primary" :
                            doc.priority === "helpful" ? "border-amber-400/40 text-amber-400" :
                            "border-border text-muted-foreground"
                          }`}
                        >
                          {doc.priority}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Next steps */}
                {plan.nextSteps.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
                      What Happens Next
                    </p>
                    <div className="space-y-1.5">
                      {plan.nextSteps.map((step, i) => (
                        <div key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                          <span className="text-primary font-mono text-[10px] mt-0.5">{i + 1}.</span>
                          <span>{step}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <ActByDateField act_by={act_by} />

                <Button
                  onClick={handleCreateCase}
                  disabled={isCreating || !caseName.trim()}
                  className="w-full gap-2 mt-2"
                  size="lg"
                >
                  {isCreating ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> {showJurisdictionStep ? "Creating your case..." : "Setting things up..."}</>
                  ) : (
                    <><ArrowRight className="h-4 w-4" /> {showJurisdictionStep ? "Create my case" : "Let's get started"}</>
                  )}
                </Button>

                {/* Jurisdiction selector step */}
                {showJurisdictionStep && (
                  <div className="mt-4 pt-4 border-t border-border space-y-3">
                    <div>
                      <label htmlFor="intake-state" className="text-sm font-medium block mb-2">Where did this happen?</label>
                      <select
                        id="intake-state"
                        value={state_code}
                        onChange={(e) => set_picked_state(e.target.value)}
                        className="w-full px-3 py-2 border border-border rounded-md bg-background text-foreground text-sm"
                      >
                        <option value="">Select your state or territory...</option>
                        {ALL_PLACES.map(place => (
                          <option key={place.code} value={place.code}>
                            {place.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      We'll save this with your case, so Find Help opens on that place.
                    </p>
                  </div>
                )}

                <p className="text-[10px] text-center text-muted-foreground/60">
                  You can always come back and add more details later
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        {!isAddingContext && story_help && (
          <div ref={story_help_ref} className="max-w-2xl scroll-mt-32">
            <StoryHelpCard match={story_help} situation={situationId} />
          </div>
        )}

        {isAddingContext && userStatementCount > 0 && (
          <div className="flex justify-start">
            <Card className="max-w-[85%] sm:max-w-[75%] border-primary/30 bg-primary/5">
              <CardContent className="p-4 space-y-3">
                <p className="text-sm font-medium">Ready to preserve this context?</p>
                <p className="text-xs text-muted-foreground">
                  It will be stored with the case as your statement and linked to the screen where you chose Add Context. It will not be treated as a verified fact.
                </p>
                <ActByDateField act_by={act_by} />
                <Button
                  onClick={handleSaveContext}
                  disabled={isSavingContext}
                  className="w-full gap-2"
                >
                  {isSavingContext ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Preserving context…</>
                  ) : (
                    <><CheckCircle2 className="h-4 w-4" /> Preserve this context</>
                  )}
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="border-t border-border/50 px-4 sm:px-6 py-3 bg-background shrink-0">
        {refusal && (
          <div className="max-w-2xl mx-auto mb-3">
            <WordsKeptNotice key={refusal} reason={refusal} />
          </div>
        )}
        <div className="max-w-2xl mx-auto mb-2 flex items-start justify-between gap-3 rounded-md border border-border/40 bg-card/30 px-3 py-2">
          <div>
            <p className="text-xs font-medium text-foreground">Conversational wording</p>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Optional language assistance may soften approved follow-up wording. Your statement is not sent to the model; routing and case creation remain rule-based.
              {assistance?.mode === "language_model" ? " Wording assistance was used for the latest reply." : ""}
            </p>
          </div>
          <Switch
            checked={conversationalWording}
            onCheckedChange={setConversationalWording}
            aria-label="Use conversational wording assistance"
          />
        </div>
        <div className="max-w-2xl mx-auto flex gap-2">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Your message"
            placeholder={plan ? "Ask me anything else, or click 'Let's get started' above..." : "Tell me what's happening..."}
            maxLength={20_000}
            className="min-h-[44px] max-h-[120px] resize-none text-sm"
            rows={1}
            disabled={isThinking}
          />
          <Button
            onClick={handleSend}
            aria-label={isThinking ? "Sending" : "Send"}
            disabled={!input.trim() || isThinking}
            size="icon"
            className="shrink-0 h-[44px] w-[44px]"
          >
            {isThinking ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </Button>
        </div>
        <div className="mx-auto mt-2 max-w-2xl">
          <SpeakButton key={userStatementCount} value={input} on_change={setInput} max_length={20_000} disabled={isThinking} />
        </div>
        <p className="text-[10px] text-center text-muted-foreground/50 mt-2">
          Press Enter to send, Shift+Enter for a new line
        </p>
      </div>
    </div>
  );
}
