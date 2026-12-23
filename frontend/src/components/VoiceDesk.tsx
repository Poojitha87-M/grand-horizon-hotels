import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Mic,
  MicOff,
  Square,
  Volume2,
  VolumeX,
  PhoneOff,
  Send,
  GitBranch,
  AlertCircle,
  CalendarCheck2,
  Utensils,
  Bell,
  UserRound,
  RotateCcw,
} from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { createConversationId, formatCurrency, formatTime, pluralize } from "../lib/format";
import { useVoiceReceptionist } from "../hooks/useVoiceReceptionist";
import type { AgentStatus, PendingActionSummary, ToolTraceEvent, TranscriptMessage } from "../types";
import { StatusBadge } from "./StatusBadge";
import { AgentTraceDrawer } from "./AgentTraceDrawer";

interface VoiceDeskProps {
  agentStatus: AgentStatus | null;
  onOpenReservationModal: () => void;
  onOpenServiceModal: () => void;
}

const STARTER_PROMPTS = [
  "What suites are available this weekend for two guests?",
  "What are the dining timings at The Marlowe?",
  "Tell me about your spa and infinity pool hours.",
  "I need to speak with a human receptionist.",
];

export function VoiceDesk({
  agentStatus,
  onOpenReservationModal,
  onOpenServiceModal,
}: VoiceDeskProps) {
  const [conversationId, setConversationId] = useState(() => createConversationId());
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [textInput, setTextInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [latestRoute, setLatestRoute] = useState("");
  const [latestNodes, setLatestNodes] = useState<string[]>([]);
  const [allToolCalls, setAllToolCalls] = useState<ToolTraceEvent[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingActionSummary | null>(null);
  const [followups, setFollowups] = useState<string[]>(STARTER_PROMPTS);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sendTurnRef = useRef<(content: string, mode: "voice" | "text") => Promise<void>>(
    async () => undefined
  );

  const voice = useVoiceReceptionist({
    autoSpeak,
    onFinalTranscript: useCallback((transcript: string) => {
      if (transcript.trim()) {
        void sendTurnRef.current(transcript.trim(), "voice");
      }
    }, []),
  });

  const sendTurn = useCallback(
    async (rawContent: string, inputMode: "voice" | "text") => {
      const content = rawContent.trim();
      if (!content || isSending) return;

      setSessionEnded(false);
      voice.stopSpeaking();

      const userMsg: TranscriptMessage = {
        id: `u-${Date.now()}`,
        role: "guest",
        content,
        inputMode,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setTextInput("");
      setIsSending(true);

      try {
        const res = await api.sendChat({
          message: content,
          conversation_id: conversationId,
          input_mode: inputMode,
        });

        const assistantMsg: TranscriptMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.reply,
          inputMode,
          timestamp: res.timestamp,
          route: res.route,
          status: res.status,
          toolCalls: res.tool_calls,
          nodesVisited: res.nodes_visited,
          pendingAction: res.pending_action,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        setLatestRoute(res.route);
        setLatestNodes(res.nodes_visited || []);
        setPendingAction(res.pending_action || null);
        if (res.tool_calls?.length) {
          setAllToolCalls((prev) => [...res.tool_calls, ...prev]);
        }
        if (res.suggested_followups?.length) {
          setFollowups(res.suggested_followups);
        }

        if (autoSpeak && res.spoken_reply) {
          voice.speak(res.spoken_reply);
        }
      } catch (err) {
        const isApi = err instanceof ApiClientError;
        const message = isApi
          ? err.message
          : "Unable to complete your request. Please try again or contact the front desk.";
        const assistantErr: TranscriptMessage = {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: message,
          inputMode,
          timestamp: new Date().toISOString(),
          status: "error",
          errorCode: isApi ? err.code : "unknown_error",
        };
        setMessages((prev) => [...prev, assistantErr]);
      } finally {
        setIsSending(false);
      }
    },
    [autoSpeak, conversationId, isSending, voice]
  );

  useEffect(() => {
    sendTurnRef.current = sendTurn;
  }, [sendTurn]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, voice.interimTranscript, isSending]);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendTurn(textInput, "text");
  };

  const handleEndConversation = () => {
    voice.endSession();
    setSessionEnded(true);
  };

  const handleNewConversation = () => {
    voice.endSession();
    setConversationId(createConversationId());
    setMessages([]);
    setPendingAction(null);
    setLatestRoute("");
    setLatestNodes([]);
    setAllToolCalls([]);
    setFollowups(STARTER_PROMPTS);
    setSessionEnded(false);
  };

  const receptionistStatusLabel = (() => {
    if (sessionEnded) return "Session ended";
    if (isSending) return "Checking availability";
    if (voice.voiceMode === "listening") return "Listening";
    if (voice.voiceMode === "speaking") return "Speaking";
    if (pendingAction) return "Awaiting confirmation";
    if (agentStatus && !agentStatus.provider_configured) return "Configuration required";
    return "Ready at desk";
  })();

  const statusToneClass = (() => {
    if (voice.voiceMode === "listening") return "bg-forest";
    if (voice.voiceMode === "speaking" || isSending || pendingAction) return "bg-brass";
    if (agentStatus && !agentStatus.provider_configured) return "bg-brass";
    return "bg-forest";
  })();

  // Real amplitude bar weights driven by AudioContext AnalyserNode (GPU scaleY only)
  const levelBars = [0.42, 0.72, 1.0, 0.84, 0.62, 0.88, 0.48];

  return (
    <section
      id="voice-desk"
      className="mx-auto max-w-[1360px] scroll-mt-24 px-6"
      aria-label="Grand Horizon voice receptionist"
    >
      <div className="grid gap-6 lg:grid-cols-[336px_1fr]">
        {/* Left column — Alex identity & live voice control rail */}
        <aside className="flex flex-col justify-between gap-6 rounded-[16px] border border-hairline bg-cream-soft p-6">
          <div className="space-y-6">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[12px] border border-hairline bg-cream-deep">
                <img
                  src="/images/alex-portrait.jpg"
                  alt="Alex, head receptionist at Grand Horizon Hotels & Resorts"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <p className="font-serif text-[24px] leading-tight text-ink">Alex</p>
                <p className="text-[13px] text-ink-secondary">Head Receptionist</p>
                <p className="mt-1 inline-flex items-center gap-2 text-[12px] text-ink-muted">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${statusToneClass}`} />
                  {receptionistStatusLabel}
                </p>
              </div>
            </div>

            <div className="h-px w-full brass-rule" />

            {/* Real microphone amplitude meter */}
            <div className="rounded-[12px] border border-hairline bg-cream p-4">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="text-ink-secondary">
                  {voice.voiceMode === "listening"
                    ? "Live microphone"
                    : voice.voiceMode === "speaking"
                    ? "Audio playback"
                    : "Voice standby"}
                </span>
                <span className="font-mono text-[12px] text-ink-muted">
                  {voice.sttSupported ? "Web Speech" : "Text only"}
                </span>
              </div>

              <div
                className="mt-4 flex h-8 items-end justify-center gap-2"
                aria-hidden="true"
              >
                {levelBars.map((scale, i) => {
                  const scaleY =
                    voice.voiceMode === "listening"
                      ? Math.max(0.16, Math.min(1, voice.micLevel * scale + 0.14))
                      : voice.voiceMode === "speaking"
                      ? 0.48
                      : 0.16;
                  return (
                    <span
                      key={i}
                      className={`h-8 w-1 origin-bottom rounded-full transition-[transform,background-color] duration-150 ease-hotel ${
                        voice.voiceMode === "listening"
                          ? "bg-forest"
                          : voice.voiceMode === "speaking"
                          ? "bg-brass"
                          : "bg-brass/40"
                      }`}
                      style={{ transform: `scaleY(${scaleY})` }}
                    />
                  );
                })}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                {voice.voiceMode === "listening" ? (
                  <button
                    type="button"
                    onClick={() => voice.stopListening(true)}
                    className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark"
                  >
                    <Square size={16} strokeWidth={1.5} />
                    Stop and send
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSending || !voice.sttSupported}
                    onClick={() => void voice.startListening()}
                    className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {voice.sttSupported ? (
                      <Mic size={16} strokeWidth={1.5} />
                    ) : (
                      <MicOff size={16} strokeWidth={1.5} />
                    )}
                    {voice.voiceMode === "speaking" ? "Interrupt and speak" : "Speak with Alex"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (voice.voiceMode === "speaking") {
                      voice.stopSpeaking();
                    } else {
                      setAutoSpeak((prev) => !prev);
                    }
                  }}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border border-hairline-strong bg-cream-soft px-3 text-[12px] font-medium text-ink transition-colors duration-150 hover:bg-cream-deep"
                >
                  {voice.voiceMode === "speaking" ? (
                    <>
                      <VolumeX size={16} strokeWidth={1.5} />
                      Stop audio
                    </>
                  ) : autoSpeak ? (
                    <>
                      <Volume2 size={16} strokeWidth={1.5} />
                      Voice on
                    </>
                  ) : (
                    <>
                      <VolumeX size={16} strokeWidth={1.5} />
                      Muted
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleEndConversation}
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border border-hairline-strong bg-cream-soft px-3 text-[12px] font-medium text-ink transition-colors duration-150 hover:bg-cream-deep"
                >
                  <PhoneOff size={16} strokeWidth={1.5} />
                  End call
                </button>
              </div>

              {voice.ttsSupported ? (
                <div className="mt-4 flex items-center justify-between border-t border-hairline pt-3">
                  <button
                    type="button"
                    onClick={() => setShowVoiceSettings((v) => !v)}
                    className="text-[12px] text-ink-muted transition-colors duration-150 hover:text-ink"
                  >
                    {showVoiceSettings ? "Hide voice settings" : "Voice settings"}
                  </button>
                  <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                    {voice.speechRate.toFixed(2)}x
                  </span>
                </div>
              ) : null}

              {showVoiceSettings && voice.ttsSupported ? (
                <div className="mt-3 space-y-3 text-[12px]">
                  <div>
                    <label className="block text-ink-muted">Browser speech voice</label>
                    <select
                      value={voice.selectedVoiceName}
                      onChange={(e) => voice.setSelectedVoiceName(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-hairline-strong bg-cream-soft px-2 text-[12px] text-ink"
                    >
                      {voice.availableVoices.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-ink-muted">Speaking pace</label>
                    <input
                      type="range"
                      min={0.8}
                      max={1.2}
                      step={0.05}
                      value={voice.speechRate}
                      onChange={(e) => voice.setSpeechRate(Number(e.target.value))}
                      className="mt-1 w-full accent-[#1d3629]"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {/* Direct desk actions — uniform icon column & row height */}
            <div className="space-y-2">
              <p className="text-[12px] font-medium text-ink-muted">Direct actions</p>
              <button
                type="button"
                onClick={onOpenReservationModal}
                className="flex h-10 w-full items-center gap-3 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink transition-colors duration-150 hover:border-hairline-strong"
              >
                <span className="flex w-4 shrink-0 justify-center text-ink-muted">
                  <CalendarCheck2 size={16} strokeWidth={1.5} />
                </span>
                Request a reservation
              </button>
              <button
                type="button"
                onClick={onOpenServiceModal}
                className="flex h-10 w-full items-center gap-3 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink transition-colors duration-150 hover:border-hairline-strong"
              >
                <span className="flex w-4 shrink-0 justify-center text-ink-muted">
                  <Bell size={16} strokeWidth={1.5} />
                </span>
                Log room or guest service
              </button>
              <button
                type="button"
                onClick={() => void sendTurn("I would like to see restaurant timings please.", "text")}
                className="flex h-10 w-full items-center gap-3 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink transition-colors duration-150 hover:border-hairline-strong"
              >
                <span className="flex w-4 shrink-0 justify-center text-ink-muted">
                  <Utensils size={16} strokeWidth={1.5} />
                </span>
                Check dining hours
              </button>
              <button
                type="button"
                onClick={() => void sendTurn("I would like to speak with a human receptionist.", "text")}
                className="flex h-10 w-full items-center gap-3 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink transition-colors duration-150 hover:border-hairline-strong"
              >
                <span className="flex w-4 shrink-0 justify-center text-ink-muted">
                  <UserRound size={16} strokeWidth={1.5} />
                </span>
                Escalate to human desk
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-hairline pt-4">
            <button
              type="button"
              onClick={() => setTraceOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-[8px] border border-hairline-strong bg-cream px-3 text-[12px] font-medium text-ink transition-colors duration-150 hover:bg-cream-deep"
            >
              <GitBranch size={16} strokeWidth={1.5} className="text-ink-muted" />
              Agent trace
              {allToolCalls.length > 0 ? (
                <span className="font-mono text-[12px] text-forest tabular-nums">
                  {allToolCalls.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={handleNewConversation}
              className="inline-flex h-9 items-center gap-2 text-[12px] text-ink-muted transition-colors duration-150 hover:text-ink"
            >
              <RotateCcw size={16} strokeWidth={1.5} />
              New session
            </button>
          </div>
        </aside>

        {/* Right column — Live transcript, folio confirmation gate & text fallback */}
        <div className="flex min-h-[580px] flex-col overflow-hidden rounded-[16px] border border-hairline bg-cream-soft">
          {/* Desk header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-6 py-4">
            <div>
              <p className="text-[14px] font-medium text-ink">Conversation ledger</p>
              <p className="font-mono text-[12px] text-ink-muted">
                Session {conversationId}
                {agentStatus?.llm_provider
                  ? ` · ${agentStatus.llm_provider} (${agentStatus.llm_model || "unknown"})`
                  : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTraceOpen(true)}
              className="text-[13px] font-medium text-forest transition-colors duration-150 hover:underline"
            >
              Inspect LangGraph tools
            </button>
          </div>

          {/* Honest unconfigured provider notice */}
          {agentStatus?.llm_provider && !agentStatus.provider_configured ? (
            <div className="flex items-start gap-3 border-b border-hairline border-l-2 border-l-brass bg-cream px-6 py-3 text-[13px] text-ink">
              <AlertCircle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-brass-dark" />
              <div>
                <p className="font-medium text-brass-dark">
                  {agentStatus.llm_provider.toUpperCase()} API key not configured
                </p>
                <p className="mt-1 text-ink-secondary">
                  Configure{" "}
                  <code className="font-mono text-[12px]">
                    {agentStatus.llm_provider.toUpperCase()}_API_KEY
                  </code>{" "}
                  on the backend service to activate live AI responses.
                </p>
              </div>
            </div>
          ) : null}

          {/* Voice error banner */}
          {voice.voiceError ? (
            <div className="flex items-center justify-between gap-3 border-b border-danger/20 bg-danger-soft px-6 py-3 text-[13px] text-danger">
              <span>{voice.voiceError}</span>
              <button
                type="button"
                onClick={() => voice.setVoiceError(null)}
                className="shrink-0 text-[12px] font-medium underline"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {/* Transcript scroll area */}
          <div ref={scrollRef} className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
            {messages.length === 0 && !voice.interimTranscript ? (
              <div className="mx-auto max-w-lg py-10 text-center">
                <p className="font-serif text-[28px] leading-snug text-ink">
                  How may I assist your stay
                </p>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary">
                  Speak with your microphone or choose a request below. Availability, nightly rates,
                  dining schedules, and service tickets are checked against current hotel records.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendTurn(prompt, "text")}
                      className="rounded-[8px] border border-hairline-strong bg-cream px-4 py-2 text-left text-[13px] text-ink transition-colors duration-150 hover:bg-cream-deep"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "guest" ? "items-end" : "items-start"}`}
              >
                <div className="mb-1 flex items-center gap-2 text-[12px] text-ink-muted">
                  <span>{msg.role === "guest" ? "Guest" : "Alex"}</span>
                  <span className="font-mono tabular-nums">{formatTime(msg.timestamp)}</span>
                  <span className="font-mono">{msg.inputMode}</span>
                  {msg.status && msg.status !== "completed" ? (
                    <StatusBadge status={msg.status} />
                  ) : null}
                </div>

                <div
                  className={`max-w-[82%] rounded-[12px] px-4 py-3 text-[14px] leading-relaxed ${
                    msg.role === "guest"
                      ? "bg-forest text-cream-soft"
                      : msg.status === "error"
                      ? "border border-danger/25 bg-danger-soft text-danger"
                      : "border border-hairline border-l-2 border-l-brass bg-cream text-ink"
                  }`}
                >
                  {msg.content}
                </div>

                {msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setTraceOpen(true)}
                    className="mt-2 inline-flex items-center gap-2 font-mono text-[12px] text-ink-muted transition-colors duration-150 hover:text-forest"
                  >
                    <GitBranch size={14} strokeWidth={1.5} />
                    {msg.toolCalls.map((t) => t.tool_name).join(", ")}
                  </button>
                ) : null}
              </div>
            ))}

            {/* Live interim transcription */}
            {voice.interimTranscript ? (
              <div className="flex flex-col items-end">
                <span className="mb-1 text-[12px] font-medium text-forest">
                  Live transcript
                </span>
                <div className="max-w-[82%] rounded-[12px] border border-forest/30 bg-forest-tint px-4 py-3 text-[14px] text-ink">
                  {voice.interimTranscript}
                </div>
              </div>
            ) : null}

            {/* Pending Confirmation Gate — hotel folio slip with brass left rule */}
            {pendingAction ? (
              <div className="rounded-[12px] border border-hairline-strong border-l-2 border-l-brass bg-cream p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[12px] font-medium text-brass-dark">
                      Confirmation required before submitting
                    </p>
                    <p className="mt-1 font-serif text-[24px] leading-tight text-ink">
                      {pendingAction.room_name}
                    </p>
                  </div>
                  <p className="font-mono text-[18px] font-medium text-ink tabular-nums">
                    {formatCurrency(pendingAction.estimated_total_inr)}
                  </p>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-4 border-y border-hairline py-3 text-[13px] sm:grid-cols-4">
                  <div>
                    <dt className="text-[12px] text-ink-muted">Check-in</dt>
                    <dd className="font-mono text-ink tabular-nums">{pendingAction.check_in}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-ink-muted">Check-out</dt>
                    <dd className="font-mono text-ink tabular-nums">{pendingAction.check_out}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-ink-muted">Stay</dt>
                    <dd className="font-mono text-ink tabular-nums">
                      {pendingAction.nights} {pluralize(pendingAction.nights, "night")} ·{" "}
                      {pendingAction.num_guests} {pluralize(pendingAction.num_guests, "guest")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-ink-muted">Primary guest</dt>
                    <dd className="truncate text-ink">{pendingAction.guest_name}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendTurn("Yes, please confirm this reservation request.", "text")}
                    className="h-9 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark disabled:opacity-60"
                  >
                    Confirm reservation request
                  </button>
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendTurn("No, please cancel this request.", "text")}
                    className="h-9 rounded-[8px] border border-hairline-strong bg-cream-soft px-4 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-cream-deep disabled:opacity-60"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ) : null}

            {isSending ? (
              <div className="flex items-center gap-2 text-[13px] text-ink-muted">
                <span className="h-2 w-2 rounded-full bg-brass" />
                <span>Checking live availability</span>
              </div>
            ) : null}
          </div>

          {/* Follow-up suggestions bar */}
          {messages.length > 0 && followups.length > 0 && !pendingAction ? (
            <div className="flex flex-wrap gap-2 border-t border-hairline bg-cream px-6 py-3">
              {followups.slice(0, 3).map((item) => (
                <button
                  key={item}
                  type="button"
                  disabled={isSending}
                  onClick={() => void sendTurn(item, "text")}
                  className="rounded-[6px] border border-hairline bg-cream-soft px-3 py-1 text-[12px] text-ink-secondary transition-colors duration-150 hover:border-hairline-strong hover:text-ink"
                >
                  {item}
                </button>
              ))}
            </div>
          ) : null}

          {/* Text-chat fallback input bar */}
          <form
            onSubmit={handleFormSubmit}
            className="flex items-center gap-3 border-t border-hairline bg-cream-soft px-4 py-3"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              disabled={isSending}
              placeholder="Ask about rooms, rates, or dining"
              className="h-10 flex-1 rounded-[8px] border border-hairline-strong bg-cream px-4 text-[14px] text-ink placeholder:text-ink-muted"
            />
            <button
              type="submit"
              disabled={isSending || !textInput.trim()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft transition-colors duration-150 hover:bg-forest-dark disabled:opacity-45"
              aria-label="Send message"
            >
              <Send size={16} strokeWidth={1.5} />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      </div>

      <AgentTraceDrawer
        open={traceOpen}
        onClose={() => setTraceOpen(false)}
        agentStatus={agentStatus}
        latestRoute={latestRoute}
        latestNodes={latestNodes}
        allToolCalls={allToolCalls}
      />
    </section>
  );
}
