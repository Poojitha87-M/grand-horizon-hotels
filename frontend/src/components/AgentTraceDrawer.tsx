import { X, Wrench, GitBranch, Clock } from "lucide-react";
import type { AgentStatus, ToolTraceEvent } from "../types";
import { StatusBadge } from "./StatusBadge";

interface AgentTraceDrawerProps {
  open: boolean;
  onClose: () => void;
  agentStatus: AgentStatus | null;
  latestRoute: string;
  latestNodes: string[];
  allToolCalls: ToolTraceEvent[];
}

export function AgentTraceDrawer({
  open,
  onClose,
  agentStatus,
  latestRoute,
  latestNodes,
  allToolCalls,
}: AgentTraceDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/35">
      <div
        className="h-full w-full max-w-[460px] overflow-y-auto border-l border-hairline bg-cream-soft shadow-xl flex flex-col"
        role="dialog"
        aria-label="LangGraph agent execution trace"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-hairline bg-cream-soft px-6 py-4">
          <div>
            <p className="font-serif text-[20px] text-ink">Agent trace</p>
            <p className="text-[12px] text-ink-muted">
              Live LangGraph routing and SQLite tool calls
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-hairline text-ink-secondary hover:text-ink"
            aria-label="Close trace panel"
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Provider Status */}
          <section className="rounded-[12px] border border-hairline bg-cream p-4">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-medium text-ink">Active model configuration</p>
              <StatusBadge status={agentStatus?.provider_configured ? "ok" : "pending_review"} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
              <div>
                <dt className="text-ink-muted">Provider</dt>
                <dd className="mt-0.5 font-mono text-ink">{agentStatus?.llm_provider || "groq"}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Model</dt>
                <dd className="mt-0.5 font-mono text-ink truncate">
                  {agentStatus?.llm_model || "—"}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-ink-muted">Latest route</dt>
                <dd className="mt-0.5 font-mono text-forest">{latestRoute || "idle"}</dd>
              </div>
            </dl>
          </section>

          {/* Nodes visited */}
          <section>
            <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
              <GitBranch size={15} strokeWidth={1.5} className="text-ink-muted" />
              <span>Graph nodes visited (last turn)</span>
            </div>
            {latestNodes.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-muted">
                Send a message or speak to inspect the LangGraph execution path.
              </p>
            ) : (
              <ol className="mt-3 space-y-1.5">
                {latestNodes.map((node, i) => (
                  <li
                    key={`${node}-${i}`}
                    className="flex items-center gap-2.5 rounded-[8px] border border-hairline bg-cream px-3 py-2 text-[12px] font-mono text-ink"
                  >
                    <span className="text-ink-muted tabular-nums w-4">{i + 1}.</span>
                    <span>{node}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Tool calls */}
          <section>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
                <Wrench size={15} strokeWidth={1.5} className="text-ink-muted" />
                <span>Backend tool executions</span>
              </div>
              <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                {allToolCalls.length}
              </span>
            </div>
            {allToolCalls.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-muted">
                No backend tools have executed in this session yet.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {allToolCalls.map((tc, idx) => (
                  <div
                    key={`${tc.tool_name}-${idx}`}
                    className="rounded-[12px] border border-hairline bg-cream p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] font-medium text-forest truncate">
                        {tc.tool_name}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-muted tabular-nums">
                          <Clock size={11} strokeWidth={1.5} />
                          {tc.duration_ms}ms
                        </span>
                        <StatusBadge status={tc.status} />
                      </div>
                    </div>
                    <p className="text-[12px] text-ink-secondary">{tc.result_summary}</p>
                    <pre className="overflow-x-auto rounded-[8px] border border-hairline bg-cream-soft p-2.5 font-mono text-[11px] text-ink-secondary">
                      {JSON.stringify(tc.arguments, null, 2)}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Registered tool catalog */}
          <section className="border-t border-hairline pt-5">
            <p className="text-[13px] font-medium text-ink">Registered LangChain tools</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(agentStatus?.available_tools || []).map((tool) => (
                <span
                  key={tool}
                  className="rounded-[6px] border border-hairline bg-cream px-2 py-1 font-mono text-[11px] text-ink-secondary"
                >
                  {tool}()
                </span>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
