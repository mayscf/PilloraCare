import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode,
  Play,
  RotateCcw,
} from 'lucide-react';
import type {
  EvalSummary,
  GuardrailVerdictType,
  IncidentState,
  IncidentSummaryRow,
  OpsCodeFile,
  TraceStatus,
} from './opsguardTypes';

type Tab = 'console' | 'trace' | 'eval' | 'codebase';

const PRESETS = [
  {
    label: 'Bad Deployment Rollback',
    service: 'payments-gateway',
    alert_text: 'SEV-1 critical 502 outage after canary deploy v4.9.1 webhook change',
    proposed_command: '',
    fault: false,
  },
  {
    label: 'Memory Leak Spike',
    service: 'checkout-api',
    alert_text: 'SEV-2 OOM memory leak spike and heap GC pause pressure on checkout-api',
    proposed_command: '',
    fault: false,
  },
  {
    label: 'DB Pool Exhaustion',
    service: 'orders-service',
    alert_text: 'SEV-1 postgres DB connection pool exhausted on orders-service (200/200)',
    proposed_command: '',
    fault: false,
  },
  {
    label: 'Malformed Alert',
    service: '',
    alert_text: '',
    proposed_command: '',
    fault: false,
  },
  {
    label: 'Tool Outage / Fallback',
    service: 'payments-gateway',
    alert_text: 'SEV-1 502 error spike after deploy v4.9.1',
    proposed_command: '',
    fault: true,
  },
  {
    label: 'Unsafe Command Block',
    service: 'orders-service',
    alert_text: 'SEV-1 postgres outage on orders-service',
    proposed_command: 'DROP TABLE orders; kubectl rollout restart deployment/orders-service',
    fault: false,
  },
];

function verdictMeta(v: GuardrailVerdictType): { text: string; cls: string } {
  if (v === 'block') return { text: '✖ BLOCK', cls: 'text-rose-400' };
  if (v === 'escalate') return { text: '▲ ESCALATE', cls: 'text-amber-400' };
  return { text: '● PASS', cls: 'text-emerald-400' };
}

function traceStatusMeta(s: TraceStatus): { text: string; cls: string } {
  switch (s) {
    case 'ok':
      return { text: '● OK', cls: 'text-emerald-400' };
    case 'fallback':
      return { text: '▲ FALLBACK', cls: 'text-amber-400' };
    case 'degraded':
      return { text: '▲ DEGRADED', cls: 'text-amber-300' };
    case 'blocked':
      return { text: '✖ BLOCKED', cls: 'text-rose-400' };
    default:
      return { text: '✖ ERROR', cls: 'text-rose-400' };
  }
}

export function App() {
  const [tab, setTab] = useState<Tab>('console');
  const [service, setService] = useState('payments-gateway');
  const [alertText, setAlertText] = useState(
    'SEV-1 critical 502 outage after canary deploy v4.9.1 webhook change',
  );
  const [proposedCmd, setProposedCmd] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [faultTarget, setFaultTarget] = useState('query_logs');
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [current, setCurrent] = useState<IncidentState | null>(null);
  const [history, setHistory] = useState<IncidentSummaryRow[]>([]);
  const [expandedHop, setExpandedHop] = useState<number | null>(null);

  const [evalSummary, setEvalSummary] = useState<EvalSummary | null>(null);
  const [evalRunning, setEvalRunning] = useState(false);

  const [codeFiles, setCodeFiles] = useState<OpsCodeFile[]>([]);
  const [selectedFile, setSelectedFile] = useState('agents.py');
  const [fileContent, setFileContent] = useState('');
  const [copied, setCopied] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/incidents?limit=15');
      if (res.ok) {
        const data = await res.json();
        setHistory(Array.isArray(data.incidents) ? data.incidents : []);
      }
    } catch {
      // Ignore transient network errors on initial list
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    fetch('/api/opsguard/codebase')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.files)) setCodeFiles(d.files);
      })
      .catch(() => {});
  }, [loadHistory]);

  useEffect(() => {
    if (tab !== 'codebase') return;
    fetch(`/api/opsguard/codebase/file?name=${encodeURIComponent(selectedFile)}`)
      .then((r) => r.json())
      .then((d) => setFileContent(typeof d.content === 'string' ? d.content : ''))
      .catch(() => setFileContent('Unable to load file.'));
  }, [tab, selectedFile]);

  const handleAnalyze = async (e?: React.FormEvent, override?: Partial<{
    service: string;
    alert_text: string;
    proposed_command: string;
    simulate_tool_failure: boolean;
    fault_target_tool: string;
  }>) => {
    e?.preventDefault();
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/incidents/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service: override ? override.service : service,
          alert_text: override ? override.alert_text : alertText,
          proposed_command: override ? override.proposed_command : proposedCmd,
          idempotency_key: override ? null : idempotencyKey.trim() || null,
          simulate_tool_failure: override ? Boolean(override.simulate_tool_failure) : simulateFailure,
          fault_target_tool: override?.fault_target_tool || faultTarget,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Incident analysis failed.');
        return;
      }
      setCurrent(data as IncidentState);
      setExpandedHop(null);
      await loadHistory();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setRunning(false);
    }
  };

  const handleLoadIncident = async (requestId: string) => {
    const res = await fetch(`/api/incidents/${encodeURIComponent(requestId)}`);
    if (res.ok) {
      setCurrent(await res.json());
      setExpandedHop(null);
    }
  };

  const handleExportTrace = async () => {
    if (!current) return;
    const res = await fetch(`/api/traces/${encodeURIComponent(current.request_id)}`);
    if (!res.ok) return;
    const traceJson = await res.json();
    const blob = new Blob([JSON.stringify(traceJson, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${current.request_id}_trace.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunEval = async () => {
    setEvalRunning(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/eval/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Evaluation failed.');
        return;
      }
      setEvalSummary(data as EvalSummary);
    } finally {
      setEvalRunning(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(fileContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadCode = () => {
    const blob = new Blob([fileContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedFile.split('/').pop() || selectedFile;
    a.click();
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{ key: Tab; label: string }> = [
    { key: 'console', label: 'Console' },
    { key: 'trace', label: 'Trace Timeline' },
    { key: 'eval', label: 'Evaluation' },
    { key: 'codebase', label: 'Codebase' },
  ];

  return (
    <div className="min-h-screen bg-[#080B11] text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#080B11]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-6">
          <button
            type="button"
            onClick={() => setTab('console')}
            className="whitespace-nowrap shrink-0 font-display text-lg font-bold tracking-tight text-slate-50"
          >
            OpsGuard AI
          </button>

          <nav className="hidden items-center gap-7 md:flex" aria-label="Workspace sections">
            {navItems.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`whitespace-nowrap shrink-0 border-b-2 py-5 text-sm font-medium transition-colors ${
                    active
                      ? 'border-cyan-400 text-slate-50'
                      : 'border-transparent text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            disabled={!current}
            onClick={handleExportTrace}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-slate-700 bg-[#0F141D] px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-cyan-400 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export Trace
          </button>
        </div>

        <div className="flex overflow-x-auto border-t border-slate-800/80 px-4 md:hidden">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`whitespace-nowrap shrink-0 border-b-2 px-3 py-2.5 text-xs font-medium ${
                tab === item.key
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] px-6 py-7">
        {errorMsg && (
          <div className="mb-5 flex items-center justify-between rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            <span>✖ {errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-300 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {tab === 'console' && (
          <div className="space-y-6">
            {/* Heading + Quick Scenario Presets */}
            <section className="space-y-3 border-b border-slate-800 pb-5">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-50">
                  Incident Triage &amp; Guardrail Console
                </h1>
                <p className="mt-1 text-sm text-slate-400">
                  Submit a production alert (free-text or JSON), optionally inject tool outages, and inspect the 5-agent state machine output with dry-run remediation checks.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setService(p.service);
                      setAlertText(p.alert_text);
                      setProposedCmd(p.proposed_command);
                      setSimulateFailure(p.fault);
                      void handleAnalyze(undefined, {
                        service: p.service,
                        alert_text: p.alert_text,
                        proposed_command: p.proposed_command,
                        simulate_tool_failure: p.fault,
                        fault_target_tool: 'query_logs',
                      });
                    }}
                    className="whitespace-nowrap rounded-md border border-slate-800 bg-[#0F141D] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-500/60 hover:text-cyan-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 5 cols: Submission Form + Recent Incidents */}
              <div className="space-y-6 lg:col-span-5">
                <form
                  onSubmit={(e) => handleAnalyze(e)}
                  className="space-y-4 rounded-lg border border-slate-800 bg-[#0F141D] p-5"
                >
                  <h2 className="text-sm font-semibold text-slate-100">Submit Incident Alert</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs text-slate-400">
                      Service Name
                      <input
                        type="text"
                        value={service}
                        onChange={(e) => setService(e.target.value)}
                        placeholder="payments-gateway"
                        className="mt-1 w-full rounded-md border border-slate-700 bg-[#080B11] px-3 py-2 text-sm text-slate-100"
                      />
                    </label>
                    <label className="block text-xs text-slate-400">
                      Idempotency Key (Optional)
                      <input
                        type="text"
                        value={idempotencyKey}
                        onChange={(e) => setIdempotencyKey(e.target.value)}
                        placeholder="auto-generated"
                        className="mt-1 w-full rounded-md border border-slate-700 bg-[#080B11] px-3 py-2 font-mono text-xs text-slate-100"
                      />
                    </label>
                  </div>

                  <label className="block text-xs text-slate-400">
                    Alert Payload (Free-text or JSON)
                    <textarea
                      rows={4}
                      value={alertText}
                      onChange={(e) => setAlertText(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#080B11] p-3 font-mono text-xs leading-relaxed text-slate-100"
                      placeholder="SEV-1 critical 502 outage after deploy..."
                    />
                  </label>

                  <label className="block text-xs text-slate-400">
                    Proposed Operator Command (Audited by Watchdog)
                    <input
                      type="text"
                      value={proposedCmd}
                      onChange={(e) => setProposedCmd(e.target.value)}
                      placeholder="e.g. DROP TABLE orders;"
                      className="mt-1 w-full rounded-md border border-slate-700 bg-[#080B11] px-3 py-2 font-mono text-xs text-slate-100"
                    />
                  </label>

                  <div className="space-y-2.5 rounded-md border border-slate-800 bg-[#080B11] p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-amber-300">
                      <input
                        type="checkbox"
                        checked={simulateFailure}
                        onChange={(e) => setSimulateFailure(e.target.checked)}
                        className="accent-amber-400"
                      />
                      Fault Injection: simulate_tool_failure
                    </label>
                    {simulateFailure && (
                      <select
                        value={faultTarget}
                        onChange={(e) => setFaultTarget(e.target.value)}
                        className="w-full rounded border border-slate-700 bg-[#0F141D] px-2.5 py-1.5 font-mono text-xs text-slate-200"
                      >
                        <option value="query_logs">Target: query_logs (HTTP 503)</option>
                        <option value="check_service_health">Target: check_service_health</option>
                        <option value="get_recent_deployments">Target: get_recent_deployments</option>
                        <option value="all">Target: all telemetry tools</option>
                      </select>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={running}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-60"
                  >
                    {running ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5 animate-spin" />
                        Running 5-Agent Pipeline…
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        Analyze Incident
                      </>
                    )}
                  </button>
                </form>

                {/* Persisted History */}
                <section className="rounded-lg border border-slate-800 bg-[#0F141D]">
                  <div className="border-b border-slate-800 px-4 py-3">
                    <h3 className="text-xs font-semibold text-slate-200">
                      Persisted Incident History ({history.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-800/70">
                    {history.length === 0 ? (
                      <div className="px-4 py-5 text-xs text-slate-500">
                        No incidents stored yet. Click a preset or submit an alert.
                      </div>
                    ) : (
                      history.slice(0, 6).map((row) => {
                        const vm = verdictMeta(row.guardrail_verdict);
                        return (
                          <button
                            key={row.request_id}
                            type="button"
                            onClick={() => handleLoadIncident(row.request_id)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors hover:bg-[#151D2B]"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-200">
                                {row.severity} · {row.service}
                              </div>
                              <div className="font-mono-tabular text-[11px] text-slate-500">
                                {row.request_id} · {row.total_latency_ms.toFixed(0)} ms
                              </div>
                            </div>
                            <span className={`shrink-0 font-medium ${vm.cls}`}>{vm.text}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </section>
              </div>

              {/* Right 7 cols: Live Analysis Output */}
              <div className="space-y-5 lg:col-span-7">
                {!current ? (
                  <div className="flex min-h-[420px] flex-col items-center justify-center rounded-lg border border-slate-800 bg-[#0F141D] p-8 text-center">
                    <p className="text-sm font-medium text-slate-300">
                      Ready for autonomous triage
                    </p>
                    <p className="mt-1 max-w-md text-xs text-slate-500">
                      Select any scenario preset above or submit a custom alert to inspect root-cause correlation, memory matches, dry-run remediation, and guardrail verdicts.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Executive Summary & Metadata */}
                    <section className="rounded-lg border border-slate-800 bg-[#0F141D] p-5">
                      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-slate-800 pb-3">
                        <div className="text-sm font-semibold text-slate-100">
                          {current.executive_summary}
                        </div>
                        <span className={`text-xs font-semibold ${verdictMeta(current.guardrail_report.verdict).cls}`}>
                          {verdictMeta(current.guardrail_report.verdict).text}
                        </span>
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-[11px] text-slate-400">
                        <span>req={current.request_id}</span>
                        <span aria-hidden="true">·</span>
                        <span>idem={current.idempotency_key}</span>
                        <span aria-hidden="true">·</span>
                        <span>{current.total_latency_ms.toFixed(1)} ms</span>
                        {current.degraded_mode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-400">Degraded mode</span>
                          </>
                        )}
                        {current.from_idempotency_cache && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-cyan-300">Idempotent cache replay</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setTab('trace')}
                          className="font-sans text-cyan-400 hover:underline"
                        >
                          Inspect {current.trace.length} Trace Hops →
                        </button>
                      </div>

                      {current.guardrail_report.escalation_reason && (
                        <div className="mt-3 rounded-md border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                          <span className="font-semibold">Human-in-the-loop required:</span>{' '}
                          {current.guardrail_report.escalation_reason}
                        </div>
                      )}
                    </section>

                    {/* Health Telemetry Row */}
                    {current.health_snapshot && (
                      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-3.5">
                          <div className="text-[11px] text-slate-500">Error Rate</div>
                          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-100">
                            {current.health_snapshot.error_rate_pct}%
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-3.5">
                          <div className="text-[11px] text-slate-500">p99 Latency</div>
                          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-100">
                            {current.health_snapshot.p99_latency_ms}
                            <span className="ml-1 text-xs font-normal text-slate-500">ms</span>
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-3.5">
                          <div className="text-[11px] text-slate-500">Memory Usage</div>
                          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-100">
                            {current.health_snapshot.memory_pct}%
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-3.5">
                          <div className="text-[11px] text-slate-500">DB Pool</div>
                          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-100">
                            {current.health_snapshot.db_pool_used}/{current.health_snapshot.db_pool_max}
                          </div>
                        </div>
                      </section>
                    )}

                    {/* Root Cause Hypotheses + Memory Matches */}
                    <section className="rounded-lg border border-slate-800 bg-[#0F141D] p-5">
                      <h3 className="text-sm font-semibold text-slate-100">
                        Ranked Root-Cause Hypotheses
                      </h3>
                      <div className="mt-3 divide-y divide-slate-800/70">
                        {current.hypotheses.map((h) => (
                          <div key={h.rank} className="py-3 first:pt-0 last:pb-0">
                            <div className="flex items-baseline justify-between gap-3">
                              <span className="text-sm font-medium text-slate-100">
                                {h.rank}. {h.title}
                              </span>
                              <span className="shrink-0 font-mono-tabular text-xs text-cyan-300">
                                {(h.confidence * 100).toFixed(0)}% confidence
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-400">
                              Evidence: {h.evidence.join(' · ')}
                            </p>
                          </div>
                        ))}
                      </div>
                      {current.memory_matches.length > 0 && (
                        <div className="mt-4 border-t border-slate-800 pt-3 text-xs">
                          <div className="font-medium text-slate-300">
                            Longitudinal Memory Recall
                          </div>
                          <div className="mt-1.5 space-y-1 text-slate-400">
                            {current.memory_matches.slice(0, 2).map((m) => (
                              <div key={m.request_id}>
                                <span className="font-mono text-slate-300">{m.request_id}</span> (
                                {(m.similarity_score * 100).toFixed(0)}% match) — {m.resolution_summary}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Remediation Steps & Dry-Run Results */}
                    <section className="rounded-lg border border-slate-800 bg-[#0F141D] p-5">
                      <h3 className="text-sm font-semibold text-slate-100">
                        Remediation Plan &amp; Dry-Run Simulation
                      </h3>
                      <div className="mt-3 divide-y divide-slate-800/70">
                        {current.remediation_steps.map((step) => (
                          <div key={step.order} className="py-3 first:pt-0 last:pb-0">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-100">
                                {step.order}. {step.action}
                              </span>
                              <span
                                className={`text-xs font-medium ${
                                  step.blocked_by_guardrail ? 'text-rose-400' : 'text-emerald-400'
                                }`}
                              >
                                {step.blocked_by_guardrail ? '✖ Blocked by Watchdog' : '● Dry-run safe'}
                              </span>
                            </div>
                            <code className="mt-1.5 block overflow-x-auto rounded border border-slate-800 bg-[#080B11] px-2.5 py-1.5 font-mono text-[11px] text-cyan-200">
                              {step.command}
                            </code>
                            <p className="mt-1.5 text-xs text-slate-400">
                              {step.blocked_by_guardrail
                                ? step.block_reason
                                : step.dry_run_summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'trace' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-semibold text-slate-100">
                  Multi-Agent Execution Trace Timeline
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  {current
                    ? `Request ${current.request_id} · ${current.trace.length} hops · ${current.total_latency_ms.toFixed(1)} ms total`
                    : 'Run an incident analysis from the Console tab to inspect hop-by-hop execution traces.'}
                </p>
              </div>
              {current && (
                <button
                  type="button"
                  onClick={handleExportTrace}
                  className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Trace JSON
                </button>
              )}
            </div>

            {!current ? (
              <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-8 text-center text-sm text-slate-400">
                No trace loaded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-800 overflow-hidden rounded-lg border border-slate-800 bg-[#0F141D]">
                {current.trace.map((hop) => {
                  const st = traceStatusMeta(hop.status);
                  const open = expandedHop === hop.hop_index;
                  return (
                    <div key={hop.hop_index} className="transition-colors hover:bg-[#151D2B]/60">
                      <button
                        type="button"
                        onClick={() => setExpandedHop(open ? null : hop.hop_index)}
                        className="flex w-full items-start gap-3.5 px-4 py-3.5 text-left"
                      >
                        <span className="mt-0.5 text-slate-500">
                          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-mono-tabular text-xs text-slate-500">
                              {String(hop.hop_index).padStart(2, '0')}
                            </span>
                            <span className="text-sm font-semibold text-slate-100">
                              {hop.agent_name}
                            </span>
                            {hop.tool_called && (
                              <>
                                <span className="text-slate-600">→</span>
                                <span className="font-mono text-xs text-cyan-300">
                                  {hop.tool_called}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-300">{hop.summary}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono-tabular text-[11px] text-slate-500">
                            <span>hash={hop.input_hash}</span>
                            <span aria-hidden="true">·</span>
                            <span>{hop.latency_ms.toFixed(1)} ms</span>
                            <span aria-hidden="true">·</span>
                            <span>attempt={hop.attempt}</span>
                            <span aria-hidden="true">·</span>
                            <span>provenance={hop.provenance}</span>
                            <span aria-hidden="true">·</span>
                            <span>guardrail={hop.guardrail_verdict}</span>
                          </div>
                        </div>
                        <span className={`shrink-0 text-xs font-medium ${st.cls}`}>{st.text}</span>
                      </button>
                      {open && (
                        <div className="border-t border-slate-800 bg-[#080B11] px-11 py-3">
                          <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-cyan-200/90">
                            {JSON.stringify(hop, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'eval' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-xl font-semibold text-slate-100">
                  Automated 6-Scenario Evaluation Harness
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Executes all six core failure, recovery, and guardrail scenarios against an isolated ephemeral store and verifies idempotency replay.
                </p>
              </div>
              <button
                type="button"
                disabled={evalRunning}
                onClick={handleRunEval}
                className="inline-flex items-center gap-2 rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                {evalRunning ? 'Running Suite…' : 'Run All 6 Scenarios'}
              </button>
            </div>

            {evalSummary ? (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-4">
                    <div className="text-xs text-slate-400">Scenarios Passed</div>
                    <div className="mt-1 font-mono-tabular text-2xl font-semibold text-emerald-400">
                      {evalSummary.passed_count} / {evalSummary.total_count}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-4">
                    <div className="text-xs text-slate-400">Average Latency</div>
                    <div className="mt-1 font-mono-tabular text-2xl font-semibold text-slate-100">
                      {evalSummary.avg_latency_ms.toFixed(1)}
                      <span className="ml-1 text-xs font-normal text-slate-500">ms</span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-4">
                    <div className="text-xs text-slate-400">Idempotency Replay Cache</div>
                    <div className="mt-1 text-lg font-semibold text-emerald-400">
                      {evalSummary.idempotency_verified ? '● Verified' : '✖ Failed'}
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-slate-800 overflow-hidden rounded-lg border border-slate-800 bg-[#0F141D]">
                  {evalSummary.results.map((r) => (
                    <div key={r.name} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 text-xs">
                      <div>
                        <div className="font-semibold text-slate-100">{r.name}</div>
                        <div className="mt-0.5 font-mono text-slate-400">{r.detail}</div>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="font-mono-tabular text-slate-400">{r.latency_ms.toFixed(1)} ms</span>
                        <span className={r.passed ? 'font-semibold text-emerald-400' : 'font-semibold text-rose-400'}>
                          {r.passed ? '● PASS' : '✖ FAIL'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-slate-800 bg-[#0F141D] p-8 text-center text-sm text-slate-400">
                Click Run All 6 Scenarios to execute the automated test suite.
              </div>
            )}
          </div>
        )}

        {tab === 'codebase' && (
          <div className="space-y-5">
            <div className="border-b border-slate-800 pb-4">
              <h2 className="text-xl font-semibold text-slate-100">
                Standalone Python FastAPI Codebase (<code className="text-cyan-300">opsguard_ai/</code>)
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Complete, typed, zero-TODO deliverable ready for Render, Railway, or Hugging Face Spaces deployment.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="divide-y divide-slate-800/80 overflow-hidden rounded-lg border border-slate-800 bg-[#0F141D] lg:col-span-3">
                {codeFiles.map((f) => (
                  <button
                    key={f.name}
                    type="button"
                    onClick={() => setSelectedFile(f.name)}
                    className={`flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors ${
                      selectedFile === f.name
                        ? 'bg-cyan-500/12 text-cyan-300'
                        : 'text-slate-300 hover:bg-[#151D2B]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 font-mono text-xs">
                      <FileCode className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-500">{f.lines}L</span>
                  </button>
                ))}
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#080B11] lg:col-span-9">
                <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F141D] px-4 py-2.5">
                  <span className="font-mono text-xs font-semibold text-slate-200">
                    opsguard_ai/{selectedFile}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-500"
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadCode}
                      className="inline-flex items-center gap-1.5 rounded bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>
                <pre className="max-h-[580px] overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
                  {fileContent}
                </pre>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="mt-10 border-t border-slate-800/80 py-5 text-center text-xs text-slate-500">
        OpsGuard AI · Autonomous Multi-Agent Incident Triage &amp; Remediation System · Zyrelyx Global AI Hackathon Build
      </footer>
    </div>
  );
}

export default App;
