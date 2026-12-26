import React, { useState } from 'react';
import { Send } from 'lucide-react';
import type { AgentState, ChatMessage } from '../types';

interface AssistantViewProps {
  history: ChatMessage[];
  lastState: AgentState | null;
  sending: boolean;
  onSendMessage: (query: string) => Promise<void>;
}

const QUICK_PROMPTS = [
  'Is it safe to take ibuprofen occasionally for knee pain?',
  'Why was Calcium Carbonate moved to midday?',
  'What foods should I keep consistent with Warfarin?',
  'I am flying to New York next week. How should I shift my doses?',
];

export const AssistantView: React.FC<AssistantViewProps> = ({
  history,
  lastState,
  sending,
  onSendMessage,
}) => {
  const [input, setInput] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = input.trim();
    if (!q || sending) return;
    setInput('');
    await onSendMessage(q);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Chat thread */}
      <div className="flex flex-col rounded-lg border border-slate-800 bg-[#0E1623] lg:col-span-7">
        <div className="border-b border-slate-800 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-100">
            Empathetic Care Assistant
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Every reply runs through RxNorm verification, chronotherapy checks, and Watchdog guardrails.
          </p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5" style={{ minHeight: 360, maxHeight: 520 }}>
          {history.length === 0 ? (
            <div className="space-y-4 py-6">
              <p className="text-sm text-slate-300">
                Ask a medication safety, food interaction, or travel scheduling question below.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {QUICK_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onSendMessage(p)}
                    className="rounded-md border border-slate-800 bg-[#070C14] p-3 text-left text-xs leading-relaxed text-slate-300 transition-colors hover:border-cyan-500/50 hover:text-cyan-200"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            history.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-lg border p-3.5 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'ml-10 border-cyan-500/30 bg-cyan-500/10 text-slate-100'
                    : 'mr-6 border-slate-800 bg-[#070C14] text-slate-200'
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span className="font-medium text-slate-300">
                    {msg.role === 'user' ? 'You' : 'PilloraCare Care Agent'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {msg.risk_band && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          msg.risk_band === 'critical' || msg.risk_band === 'high'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }
                      >
                        Risk: {msg.risk_band}
                      </span>
                    </>
                  )}
                  {msg.human_escalation_required && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-400">▲ Escalation flagged</span>
                    </>
                  )}
                  {msg.fallback_used && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-cyan-300">Deterministic fallback</span>
                    </>
                  )}
                </div>
                <div className="whitespace-pre-line">{msg.content}</div>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2.5 border-t border-slate-800 p-4">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about interactions, timing, missed doses, or diet…"
            className="flex-1 rounded-md border border-slate-700 bg-[#070C14] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Thinking…' : 'Send'}
          </button>
        </form>
      </div>

      {/* Live AgentState inspection panel */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-lg border border-slate-800 bg-[#0E1623] p-5">
          <h3 className="text-sm font-semibold text-slate-100">
            Questions for Your Clinician
          </h3>
          {lastState?.clinician_questions?.length ? (
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
              {lastState.clinician_questions.map((q, idx) => (
                <li key={idx} className="border-b border-slate-800/70 pb-2 last:border-b-0 last:pb-0">
                  {idx + 1}. {q}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Questions generated by the Care Agent will appear after an audit.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0E1623] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Live Agent State Snapshot</h3>
            {lastState && (
              <span className="font-mono-tabular text-[11px] text-slate-400">
                {lastState.trace_id}
              </span>
            )}
          </div>
          {lastState ? (
            <pre className="mt-3 max-h-[340px] overflow-auto rounded-md border border-slate-800 bg-[#070C14] p-3 font-mono text-[11px] leading-relaxed text-cyan-200/90">
              {JSON.stringify(
                {
                  intent: lastState.intent,
                  llm_provider: lastState.llm_provider,
                  risk_radar: lastState.risk_radar,
                  guardrail: {
                    approved: lastState.guardrail_verdict.approved,
                    dosage_bounds_passed: lastState.guardrail_verdict.dosage_bounds_passed,
                    human_escalation_required: lastState.guardrail_verdict.human_escalation_required,
                    checked_claims: lastState.guardrail_verdict.checked_claims,
                    flag_codes: lastState.guardrail_verdict.flags.map((f) => f.code),
                  },
                  trace_steps: lastState.trace_events.length,
                  errors: lastState.errors,
                },
                null,
                2,
              )}
            </pre>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Send a message or run a safety audit to inspect the live state graph.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
