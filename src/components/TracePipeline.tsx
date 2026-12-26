import React, { useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import type { AgentTraceEvent, TraceStatus } from '../types';

interface TracePipelineProps {
  events: AgentTraceEvent[];
  streaming: boolean;
  onRunAudit: (scenarioQuery?: string, rxText?: string) => void;
}

const SWARM_STAGES = [
  { id: 'Orchestrator', label: 'Orchestrator' },
  { id: 'OpticalRxParser', label: 'OCR Parser' },
  { id: 'ClinicalInteractionAgent', label: 'Clinical Safety' },
  { id: 'ChronoScheduleAgent', label: 'Chrono-Scheduler' },
  { id: 'EmpatheticCareAgent', label: 'Care Agent' },
  { id: 'WatchdogGuardrailAgent', label: 'Watchdog' },
];

function statusText(status: TraceStatus): { label: string; cls: string } {
  switch (status) {
    case 'completed':
      return { label: '● Completed', cls: 'text-emerald-400' };
    case 'flagged':
      return { label: '▲ Flagged', cls: 'text-amber-400' };
    case 'fallback':
      return { label: '▲ Fallback', cls: 'text-cyan-300' };
    case 'failed':
      return { label: '✖ Failed', cls: 'text-rose-400' };
    case 'running':
      return { label: '● Running', cls: 'text-cyan-400' };
    default:
      return { label: '○ Pending', cls: 'text-slate-500' };
  }
}

export const TracePipeline: React.FC<TracePipelineProps> = ({
  events,
  streaming,
  onRunAudit,
}) => {
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const [filterAgent, setFilterAgent] = useState<string>('all');

  const latestByAgent = new Map<string, AgentTraceEvent>();
  for (const ev of events) {
    latestByAgent.set(ev.agent, ev);
  }

  const visibleEvents =
    filterAgent === 'all' ? events : events.filter((e) => e.agent === filterAgent);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">
            Multi-Agent Execution Trace
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Real-time SSE orchestration stream across routing, clinical tool checks, chronotherapy scheduling, care synthesis, and Watchdog verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={streaming}
            onClick={() =>
              onRunAudit(
                'Check safety if ibuprofen 400mg twice daily is added to current list.',
                'Ibuprofen 400mg twice daily for joint pain\nClarithromycin 500mg twice daily for 7 days',
              )
            }
            className="whitespace-nowrap rounded-md border border-slate-700 bg-[#131D2D] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/60 hover:text-amber-300 disabled:opacity-50"
          >
            Simulate High-Risk Rx
          </button>
          <button
            type="button"
            disabled={streaming}
            onClick={() => onRunAudit()}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${streaming ? 'animate-spin' : ''}`} />
            {streaming ? 'Streaming Swarm…' : 'Replay Live Trace'}
          </button>
        </div>
      </div>

      {/* Horizontal swarm node strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {SWARM_STAGES.map((stage, idx) => {
          const ev = latestByAgent.get(stage.id);
          const st = ev ? statusText(ev.status) : statusText(streaming ? 'pending' : 'pending');
          const active = filterAgent === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => setFilterAgent(active ? 'all' : stage.id)}
              className={`rounded-lg border p-3 text-left transition-colors ${
                active
                  ? 'border-cyan-400 bg-cyan-500/10'
                  : 'border-slate-800 bg-[#0E1623] hover:border-slate-700'
              }`}
            >
              <div className="font-mono-tabular text-[11px] text-slate-500">
                0{idx + 1} · Agent
              </div>
              <div className="mt-1 truncate text-xs font-semibold text-slate-100">
                {stage.label}
              </div>
              <div className={`mt-2 flex items-center justify-between text-[11px] font-medium ${st.cls}`}>
                <span>{ev ? st.label : stage.id === 'OpticalRxParser' ? '— Optional' : '○ Idle'}</span>
                {ev && (
                  <span className="font-mono-tabular text-slate-400">
                    {ev.duration_ms.toFixed(0)}ms
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <span>Showing {visibleEvents.length} event(s)</span>
          {filterAgent !== 'all' && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setFilterAgent('all')}
                className="text-cyan-400 hover:underline"
              >
                Clear agent filter
              </button>
            </>
          )}
        </div>
        {streaming && (
          <span className="inline-flex items-center gap-1.5 font-medium text-cyan-300">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-pulse" />
            SSE stream active
          </span>
        )}
      </div>

      {/* Structured trace log table */}
      {visibleEvents.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-[#0E1623] p-8 text-center">
          <p className="text-sm text-slate-300">No execution events recorded yet.</p>
          <p className="mt-1 text-xs text-slate-500">
            Click Replay Live Trace or Run Safety Audit to stream the multi-agent pipeline step by step.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/80 overflow-hidden rounded-lg border border-slate-800 bg-[#0E1623]">
          {visibleEvents.map((ev) => {
            const st = statusText(ev.status);
            const isOpen = expandedStep === ev.step_index;
            const timeStr = new Date(ev.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
            return (
              <div key={`${ev.trace_id}-${ev.step_index}`} className="transition-colors hover:bg-[#131D2D]/60">
                <button
                  type="button"
                  onClick={() => setExpandedStep(isOpen ? null : ev.step_index)}
                  className="flex w-full items-start gap-4 px-4 py-3.5 text-left"
                >
                  <span className="mt-0.5 text-slate-500">
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono-tabular text-xs text-slate-500">
                        {String(ev.step_index).padStart(2, '0')}
                      </span>
                      <span className="text-sm font-semibold text-slate-100">{ev.agent}</span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-xs text-slate-400">{ev.action}</span>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-slate-300">{ev.summary}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono-tabular">{timeStr}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{ev.duration_ms.toFixed(1)} ms</span>
                      <span aria-hidden="true">·</span>
                      <span>Attempt {ev.attempt}</span>
                      {ev.tools_invoked.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-400">
                            Tools: {ev.tools_invoked.join(', ')}
                          </span>
                        </>
                      )}
                      {ev.fallback_used && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-cyan-300">Fallback path executed</span>
                        </>
                      )}
                    </div>
                  </div>

                  <span className={`shrink-0 whitespace-nowrap text-xs font-medium ${st.cls}`}>
                    {st.label}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-slate-800/80 bg-[#070C14] px-11 py-3">
                    <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                      Structured Event Payload ({ev.trace_id})
                    </div>
                    <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-cyan-200/90">
                      {JSON.stringify(ev.payload, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
