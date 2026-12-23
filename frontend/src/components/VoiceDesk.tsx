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
import { createConversationId, formatCurrency, formatTime } from "../lib/format";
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
    if (isSending) return "Checking ledger";
    if (voice.voiceMode === "listening") return "Listening";
    if (voice.voiceMode === "speaking") return "Speaking";
    if (pendingAction) return "Awaiting confirmation";
    if (!agentStatus?.provider_configured) return "LLM key needed";
    return "Ready at desk";
  })();

  const statusToneClass = (() => {
    if (voice.voiceMode === "listening") return "bg-forest";
    if (voice.voiceMode === "speaking") return "bg-brass";
    if (isSending || pendingAction) return "bg-brass";
    if (!agentStatus?.provider_configured) return "bg-brass";
    return "bg-forest";
  })();

  // Real amplitude bars driven by AudioContext AnalyserNode
  const levelBars = [0.45, 0.72, 1.0, 0.85, 0.62, 0.9, 0.52];

  return (
    <section
      id="voice-desk"
      className="mx-auto max-w-[1360px] px-6"
      aria-label="Grand Horizon AI Voice Receptionist"
    >
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        {/* Left column — Alex identity & live voice control rail */}
        <aside className="rounded-[16px] border border-hairline bg-cream-soft p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-[12px] border border-hairline bg-cream-deep">
                <img
                  src="/images/alex-portrait.jpg"
                  alt="Alex, head concierge at Grand Horizon Hotels & Resorts"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <p className="font-serif text-[22px] leading-tight text-ink">Alex</p>
                <p className="text-[13px] text-ink-secondary">Head Receptionist</p>
                <p className="mt-1 inline-flex items-center gap-1.5 text-[12px] text-ink-muted">
                  <span className={`h-2 w-2 rounded-full ${statusToneClass}`} />
                  {receptionistStatusLabel}
                </p>
              </div>
            </div>

            <div className="h-px w-full brass-rule" />

            {/* Real microphone amplitude meter */}
            <div className="rounded-[12px] border border-hairline bg-cream p-4">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink-secondary">
                  {voice.voiceMode === "listening"
                    ? "Live microphone input"
                    : voice.voiceMode === "speaking"
                    ? "Alex audio playback"
                    : "Voice channel standby"}
                </span>
                <span className="font-mono text-[11px] text-ink-muted">
                  {voice.sttSupported ? "Web Speech" : "Text only"}
                </span>
              </div>

              <div
                className="mt-3 flex h-8 items-end justify-center gap-1.5"
                aria-hidden="true"
              >
                {levelBars.map((scale, i) => {
                  const pct =
                    voice.voiceMode === "listening"
                      ? Math.max(14, Math.min(100, Math.round(voice.micLevel * 100 * scale + 10)))
                      : voice.voiceMode === "speaking"
                      ? 38
                      : 14;
                  return (
                    <span
                      key={i}
                      className={`w-1.5 rounded-full transition-[height,background-color] duration-100 ${
                        voice.voiceMode === "listening"
                          ? "bg-forest"
                          : voice.voiceMode === "speaking"
                          ? "bg-brass"
                          : "bg-ink/15"
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                {voice.voiceMode === "listening" ? (
                  <button
                    type="button"
                    onClick={() => voice.stopListening(true)}
                    className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft hover:bg-forest-dark transition-colors"
                  >
                    <Square size={14} strokeWidth={1.5} />
                    Stop &amp; send
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isSending || !voice.sttSupported}
                    onClick={() => void voice.startListening()}
                    className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {voice.sttSupported ? (
                      <Mic size={16} strokeWidth={1.5} />
                    ) : (
                      <MicOff size={16} strokeWidth={1.5} />
                    )}
                    {voice.voiceMode === "speaking" ? "Interrupt & speak" : "Speak with Alex"}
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
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[8px] border border-hairline-strong bg-cream-soft px-3 text-[12px] font-medium text-ink hover:bg-cream-deep transition-colors"
                >
                  {voice.voiceMode === "speaking" ? (
                    <>
                      <VolumeX size={14} strokeWidth={1.5} />
                      Stop audio
                    </>
                  ) : autoSpeak ? (
                    <>
                      <Volume2 size={14} strokeWidth={1.5} />
                      Voice on
                    </>
                  ) : (
                    <>
                      <VolumeX size={14} strokeWidth={1.5} />
                      Muted
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleEndConversation}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[8px] border border-hairline-strong bg-cream-soft px-3 text-[12px] font-medium text-ink hover:bg-cream-deep transition-colors"
                >
                  <PhoneOff size={14} strokeWidth={1.5} />
                  End call
                </button>
              </div>

              {voice.ttsSupported ? (
                <div className="mt-3 pt-2.5 border-t border-hairline flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowVoiceSettings((v) => !v)}
                    className="text-[12px] text-ink-muted hover:text-ink transition-colors"
                  >
                    {showVoiceSettings ? "Hide voice settings" : "Voice settings"}
                  </button>
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    {voice.speechRate.toFixed(2)}x
                  </span>
                </div>
              ) : null}

              {showVoiceSettings && voice.ttsSupported ? (
                <div className="mt-3 space-y-2.5 text-[12px]">
                  <div>
                    <label className="block text-ink-muted">Browser speech voice</label>
                    <select
                      value={voice.selectedVoiceName}
                      onChange={(e) => voice.setSelectedVoiceName(e.target.value)}
                      className="mt-1 h-8 w-full rounded-[6px] border border-hairline-strong bg-cream-soft px-2 text-[12px] text-ink"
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

            {/* Direct Desk Actions */}
            <div className="space-y-2">
              <p className="text-[12px] font-medium text-ink-muted">Direct actions</p>
              <button
                type="button"
                onClick={onOpenReservationModal}
                className="flex h-10 w-full items-center gap-2.5 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink hover:border-hairline-strong transition-colors"
              >
                <CalendarCheck2 size={15} strokeWidth={1.5} className="text-ink-muted" />
                Request a reservation
              </button>
              <button
                type="button"
                onClick={onOpenServiceModal}
                className="flex h-10 w-full items-center gap-2.5 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink hover:border-hairline-strong transition-colors"
              >
                <Bell size={15} strokeWidth={1.5} className="text-ink-muted" />
                Log room or guest service
              </button>
              <button
                type="button"
                onClick={() => void sendTurn("I would like to see restaurant timings please.", "text")}
                className="flex h-10 w-full items-center gap-2.5 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink hover:border-hairline-strong transition-colors"
              >
                <Utensils size={15} strokeWidth={1.5} className="text-ink-muted" />
                Check dining hours
              </button>
              <button
                type="button"
                onClick={() => void sendTurn("I would like to speak with a human receptionist.", "text")}
                className="flex h-10 w-full items-center gap-2.5 rounded-[8px] border border-hairline bg-cream px-3 text-left text-[13px] text-ink hover:border-hairline-strong transition-colors"
              >
                <UserRound size={15} strokeWidth={1.5} className="text-ink-muted" />
                Escalate to human desk
              </button>
            </div>
          </div>

          <div className="border-t border-hairline pt-4 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setTraceOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-hairline-strong bg-cream px-2.5 text-[12px] font-medium text-ink hover:bg-cream-deep transition-colors"
            >
              <GitBranch size={13} strokeWidth={1.5} />
              Agent trace
              {allToolCalls.length > 0 ? (
                <span className="font-mono text-[11px] text-forest tabular-nums">
                  ({allToolCalls.length})
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={handleNewConversation}
              className="inline-flex h-8 items-center gap-1.5 text-[12px] text-ink-muted hover:text-ink transition-colors"
            >
              <RotateCcw size={13} strokeWidth={1.5} />
              New session
            </button>
          </div>
        </aside>

        {/* Right column — Live transcript, confirmation card & text fallback */}
        <div className="rounded-[16px] border border-hairline bg-cream-soft flex flex-col min-h-[600px] overflow-hidden">
          {/* Desk header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-6 py-4">
            <div>
              <p className="text-[14px] font-medium text-ink">Conversation ledger</p>
              <p className="font-mono text-[11px] text-ink-muted">
                Session {conversationId}
                {agentStatus ? ` · ${agentStatus.llm_provider} (${agentStatus.llm_model})` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTraceOpen(true)}
              className="text-[12px] text-forest hover:underline"
            >
              Inspect LangGraph tools
            </button>
          </div>

          {/* Unconfigured provider notice (honest, never fake!) */}
          {agentStatus && !agentStatus.provider_configured ? (
            <div className="border-b border-brass/30 bg-brass-soft px-6 py-3 flex items-start gap-2.5 text-[13px] text-ink">
              <AlertCircle size={16} strokeWidth={1.5} className="text-brass-dark shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-brass-dark">
                  {agentStatus.llm_provider.toUpperCase()} API key not configured
                </p>
                <p className="mt-0.5 text-ink-secondary">
                  Add <code className="font-mono text-[12px]">{agentStatus.llm_provider.toUpperCase()}_API_KEY</code>{" "}
                  in <code className="font-mono text-[12px]">backend/.env</code> and restart the
                  backend to activate live AI tool-calling responses. Room browsing, direct booking,
                  guest service forms, and the Admin Dashboard work immediately.
                </p>
              </div>
            </div>
          ) : null}

          {/* Voice error banner */}
          {voice.voiceError ? (
            <div className="border-b border-[#842d24]/20 bg-[#f4e4e2] px-6 py-2.5 flex items-center justify-between gap-3 text-[13px] text-[#842d24]">
              <span>{voice.voiceError}</span>
              <button
                type="button"
                onClick={() => voice.setVoiceError(null)}
                className="text-[12px] underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {/* Transcript scroll area */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6 space-y-5">
            {messages.length === 0 && !voice.interimTranscript ? (
              <div className="py-10 text-center max-w-lg mx-auto">
                <p className="font-serif text-[26px] text-ink">
                  Good day — how may I assist your stay?
                </p>
                <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary">
                  Speak using your microphone or select a common inquiry below. Availability, rates,
                  dining schedules, reservations, and service requests are read directly from the
                  hotel database.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendTurn(prompt, "text")}
                      className="rounded-[8px] border border-hairline-strong bg-cream px-3.5 py-2 text-[13px] text-ink hover:bg-cream-deep transition-colors text-left"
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
                <div className="mb-1 flex items-center gap-2 text-[11px] text-ink-muted">
                  <span>{msg.role === "guest" ? "Guest" : "Alex"}</span>
                  <span className="font-mono">{formatTime(msg.timestamp)}</span>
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
                      ? "border border-[#842d24]/25 bg-[#f4e4e2] text-[#842d24]"
                      : "border border-hairline bg-cream text-ink"
                  }`}
                >
                  {msg.content}
                </div>

                {/* Compact tool trace footnote under assistant messages */}
                {msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setTraceOpen(true)}
                    className="mt-1.5 inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-muted hover:text-forest transition-colors"
                  >
                    <GitBranch size={12} strokeWidth={1.5} />
                    {msg.toolCalls.map((t) => t.tool_name).join(", ")}
                  </button>
                ) : null}
              </div>
            ))}

            {/* Live interim transcription */}
            {voice.interimTranscript ? (
              <div className="flex flex-col items-end">
                <span className="mb-1 text-[11px] text-forest font-medium">
                  Listening live transcript
                </span>
                <div className="max-w-[82%] rounded-[12px] border border-forest/30 bg-forest-tint px-4 py-3 text-[14px] text-ink">
                  {voice.interimTranscript}
                </div>
              </div>
            ) : null}

            {/* Pending Confirmation Gate Card */}
            {pendingAction ? (
              <div className="rounded-[12px] border border-brass/40 bg-brass-soft/60 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-medium text-brass-dark">
                      Confirmation required before submitting
                    </p>
                    <p className="mt-1 font-serif text-[22px] text-ink">
                      {pendingAction.room_name}
                    </p>
                  </div>
                  <p className="font-mono text-[18px] font-medium text-ink tabular-nums">
                    {formatCurrency(pendingAction.estimated_total_usd)}
                  </p>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4 border-y border-brass/25 py-3">
                  <div>
                    <dt className="text-ink-muted text-[12px]">Check-in</dt>
                    <dd className="font-mono text-ink tabular-nums">{pendingAction.check_in}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted text-[12px]">Check-out</dt>
                    <dd className="font-mono text-ink tabular-nums">{pendingAction.check_out}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted text-[12px]">Guests</dt>
                    <dd className="font-mono text-ink tabular-nums">{pendingAction.num_guests}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted text-[12px]">Primary guest</dt>
                    <dd className="text-ink truncate">{pendingAction.guest_name}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendTurn("Yes, please confirm this reservation request.", "text")}
                    className="h-9 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-60"
                  >
                    Confirm reservation request
                  </button>
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => void sendTurn("No, please cancel this request.", "text")}
                    className="h-9 rounded-[8px] border border-hairline-strong bg-cream-soft px-4 text-[13px] font-medium text-ink hover:bg-cream-deep disabled:opacity-60"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ) : null}

            {isSending ? (
              <div className="flex items-center gap-2 text-[13px] text-ink-muted">
                <span className="h-2 w-2 rounded-full bg-brass" />
                <span>Alex is checking the hotel ledger...</span>
              </div>
            ) : null}
          </div>

          {/* Follow-up suggestions bar */}
          {messages.length > 0 && followups.length > 0 && !pendingAction ? (
            <div className="border-t border-hairline bg-cream/60 px-6 py-2.5 flex flex-wrap gap-2">
              {followups.slice(0, 3).map((item) => (
                <button
                  key={item}
                  type="button"
                  disabled={isSending}
                  onClick={() => void sendTurn(item, "text")}
                  className="rounded-[6px] border border-hairline bg-cream-soft px-2.5 py-1 text-[12px] text-ink-secondary hover:text-ink hover:border-hairline-strong transition-colors"
                >
                  {item}
                </button>
              ))}
            </div>
          ) : null}

          {/* Text-chat fallback input bar */}
          <form
            onSubmit={handleFormSubmit}
            className="border-t border-hairline bg-cream-soft px-4 py-3 flex items-center gap-2.5"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              disabled={isSending}
              placeholder={
                voice.sttSupported
                  ? "Type a message or use Speak with Alex..."
                  : "Type your message to Alex..."
              }
              className="h-10 flex-1 rounded-[8px] border border-hairline-strong bg-cream px-3.5 text-[14px] text-ink placeholder:text-ink-muted"
            />
            <button
              type="submit"
              disabled={isSending || !textInput.trim()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-[8px] bg-forest px-4 text-[13px] font-medium text-cream-soft hover:bg-forest-dark disabled:opacity-45 transition-colors"
              aria-label="Send message"
            >
              <Send size={15} strokeWidth={1.5} />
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
