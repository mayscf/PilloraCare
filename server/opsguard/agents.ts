import crypto from 'crypto';
import { OPSGUARD_GUARDRAILS, type SeverityLevel } from './config.ts';
import { opsGuardMemory, type OpsGuardMemoryStore } from './memory.ts';
import type {
  GuardrailVerdictType,
  IncidentInput,
  IncidentState,
  RemediationStep,
  RootCauseHypothesis,
  TraceHop,
  TraceStatus,
} from './models.ts';
import {
  checkServiceHealth,
  computeInputHash,
  getRecentDeployments,
  queryLogs,
  queryLogsFallback,
  ResilientToolRunner,
  simulateRemediation,
} from './tools.ts';

function appendHop(
  state: IncidentState,
  params: {
    agent_name: string;
    tool_called: string | null;
    inputPayload: unknown;
    latency_ms: number;
    status: TraceStatus;
    provenance: string;
    summary: string;
    guardrail_verdict?: GuardrailVerdictType;
    attempt?: number;
    metadata?: Record<string, unknown>;
  },
): TraceHop {
  const hop: TraceHop = {
    request_id: state.request_id,
    idempotency_key: state.idempotency_key,
    hop_index: state.trace.length + 1,
    timestamp: new Date().toISOString(),
    agent_name: params.agent_name,
    tool_called: params.tool_called,
    input_hash: computeInputHash(params.inputPayload),
    latency_ms: Number(params.latency_ms.toFixed(2)),
    status: params.status,
    provenance: params.provenance,
    guardrail_verdict: params.guardrail_verdict || 'pass',
    summary: params.summary,
    attempt: params.attempt || 1,
    metadata: params.metadata || {},
  };
  state.trace.push(hop);
  return hop;
}

export class OpsGuardOrchestrator {
  private runner = new ResilientToolRunner();
  private memory: OpsGuardMemoryStore;

  constructor(memory: OpsGuardMemoryStore = opsGuardMemory) {
    this.memory = memory;
  }

  async analyze(input: IncidentInput): Promise<IncidentState> {
    const tStart = performance.now();

    if (input.idempotency_key) {
      const cached = this.memory.getByIdempotencyKey(input.idempotency_key);
      if (cached) return cached;
    }

    const requestId = `req_${crypto.randomBytes(5).toString('hex')}`;
    const idempotencyKey =
      input.idempotency_key?.trim() || `idem_${crypto.randomBytes(5).toString('hex')}`;

    const state: IncidentState = {
      request_id: requestId,
      idempotency_key: idempotencyKey,
      created_at: new Date().toISOString(),
      raw_input: input,
      service: 'unknown-service',
      environment: input.environment || 'production',
      severity: 'SEV-3',
      incident_category: 'general_degradation',
      parse_warnings: [],
      degraded_mode: false,
      fault_injected: false,
      log_findings: [],
      deployments: [],
      health_snapshot: null,
      memory_matches: [],
      hypotheses: [],
      remediation_steps: [],
      guardrail_report: {
        verdict: 'pass',
        blocked_commands: [],
        warnings: [],
        human_escalation_required: false,
        checked_rules: 0,
      },
      executive_summary: '',
      total_latency_ms: 0,
      trace: [],
      errors: [],
      from_idempotency_cache: false,
    };

    // 1. TriageRouterAgent
    await this.runTriage(state);
    // 2. LogForensicsAgent
    await this.runForensics(state);
    // 3. RootCauseAgent
    await this.runRootCause(state);
    // 4. RemediationPlannerAgent
    await this.runRemediation(state);
    // 5. SafetyGuardrailAgent
    await this.runGuardrail(state);

    const top = state.hypotheses[0];
    state.executive_summary = `[${state.severity}] ${state.service} — ${
      top ? top.title : 'Triage complete'
    } (confidence ${top ? top.confidence.toFixed(2) : '0.00'}, guardrail=${state.guardrail_report.verdict.toUpperCase()}).`;
    state.total_latency_ms = Number((performance.now() - tStart).toFixed(2));
    state.completed_at = new Date().toISOString();

    this.memory.saveIncident(state);
    return state;
  }

  private async runTriage(state: IncidentState): Promise<void> {
    const t0 = performance.now();
    const raw = state.raw_input;
    const text = (raw.alert_text || '').trim();
    let service = (raw.service || '').trim();

    if (!text && !service && !raw.error_code) {
      state.parse_warnings.push(
        'Malformed/empty alert payload received; routed into safe degraded triage.',
      );
      state.service = 'unknown-service';
      state.incident_category = 'general_degradation';
      state.severity = 'SEV-3';
      state.degraded_mode = true;
      appendHop(state, {
        agent_name: 'TriageRouterAgent',
        tool_called: 'alert_parser',
        inputPayload: raw,
        latency_ms: performance.now() - t0,
        status: 'degraded',
        provenance: 'deterministic_parser',
        summary: 'Alert missing descriptive fields; assigned safe default SEV-3 degraded triage.',
      });
      return;
    }

    const lower = `${text} ${service} ${raw.error_code || ''}`.toLowerCase();
    if (!service) {
      for (const cand of [
        'checkout-api',
        'payments-gateway',
        'orders-service',
        'auth-service',
        'api-gateway',
      ]) {
        if (lower.includes(cand)) {
          service = cand;
          break;
        }
      }
      if (!service) {
        service = 'core-api';
        state.parse_warnings.push("Service name inferred as 'core-api' from free-text alert.");
      }
    }

    let category = 'general_degradation';
    if (/(oom|memory leak|heap|gc pause|outofmemory)/.test(lower)) category = 'memory_leak';
    else if (/(deploy|rollback|502|canary|v4\.9\.1|webhook|release)/.test(lower))
      category = 'bad_deployment';
    else if (/(db|postgres|connection pool|pool exhausted|deadlock|psycopg)/.test(lower))
      category = 'db_exhaustion';

    let severity: SeverityLevel = 'SEV-3';
    if (/(sev-1|sev1|critical|outage|100%|down|exhausted|502)/.test(lower)) severity = 'SEV-1';
    else if (/(sev-2|sev2|oom|memory leak|spike|degraded)/.test(lower)) severity = 'SEV-2';
    else if (lower.includes('sev-4')) severity = 'SEV-4';

    state.service = service;
    state.incident_category = category;
    state.severity = severity;

    appendHop(state, {
      agent_name: 'TriageRouterAgent',
      tool_called: 'alert_parser',
      inputPayload: { service, category, text_len: text.length },
      latency_ms: performance.now() - t0,
      status: 'ok',
      provenance: 'deterministic_router',
      summary: `Parsed incident for '${service}' · classified '${category}' · assigned ${severity}.`,
      metadata: { service, severity, category },
    });
  }

  private async runForensics(state: IncidentState): Promise<void> {
    const inject = Boolean(state.raw_input.simulate_tool_failure);
    const target = state.raw_input.fault_target_tool || 'query_logs';

    const logCall = await this.runner.call({
      toolName: 'query_logs',
      fn: () => queryLogs(state.service, state.incident_category),
      fallbackFn: () => queryLogsFallback(state.service),
      simulateFailure: inject && (target === 'query_logs' || target === 'all'),
    });
    state.log_findings = logCall.result;
    if (logCall.usedFallback) {
      state.degraded_mode = true;
      state.fault_injected = true;
      if (logCall.errorReason) state.errors.push(logCall.errorReason);
    }
    appendHop(state, {
      agent_name: 'LogForensicsAgent',
      tool_called: 'query_logs',
      inputPayload: { service: state.service, category: state.incident_category },
      latency_ms: logCall.latencyMs,
      status: logCall.usedFallback ? 'fallback' : 'ok',
      provenance: logCall.usedFallback ? 'fallback_cache' : 'simulated_log_index',
      attempt: logCall.attempts,
      summary: logCall.usedFallback
        ? `query_logs failed after ${logCall.attempts} attempt(s); used safe fallback snapshot (${logCall.errorReason}).`
        : `Extracted ${logCall.result.length} structured log anomaly signature(s) across ${state.service}.`,
      metadata: { anomaly_tags: logCall.result.map((l) => l.anomaly_tag) },
    });

    const healthCall = await this.runner.call({
      toolName: 'check_service_health',
      fn: () => checkServiceHealth(state.service, state.incident_category),
      fallbackFn: () => null,
      simulateFailure: inject && (target === 'check_service_health' || target === 'all'),
    });
    state.health_snapshot = healthCall.result;
    if (healthCall.usedFallback) {
      state.degraded_mode = true;
      if (healthCall.errorReason) state.errors.push(healthCall.errorReason);
    }
    const h = healthCall.result;
    appendHop(state, {
      agent_name: 'LogForensicsAgent',
      tool_called: 'check_service_health',
      inputPayload: { service: state.service },
      latency_ms: healthCall.latencyMs,
      status: healthCall.usedFallback ? 'fallback' : 'ok',
      provenance: healthCall.usedFallback ? 'fallback_unavailable' : 'simulated_metrics_api',
      attempt: healthCall.attempts,
      summary: h
        ? `Health snapshot: error_rate=${h.error_rate_pct}%, p99=${h.p99_latency_ms}ms, mem=${h.memory_pct}%, db_pool=${h.db_pool_used}/${h.db_pool_max}.`
        : `Metrics backend unreachable after ${healthCall.attempts} attempt(s); continuing without live health snapshot.`,
    });
  }

  private async runRootCause(state: IncidentState): Promise<void> {
    const inject = Boolean(state.raw_input.simulate_tool_failure);
    const target = state.raw_input.fault_target_tool || 'query_logs';

    const depCall = await this.runner.call({
      toolName: 'get_recent_deployments',
      fn: () => getRecentDeployments(state.service, state.incident_category),
      fallbackFn: () => [],
      simulateFailure: inject && (target === 'get_recent_deployments' || target === 'all'),
    });
    state.deployments = depCall.result;
    if (depCall.usedFallback && depCall.errorReason) {
      state.degraded_mode = true;
      state.errors.push(depCall.errorReason);
    }
    appendHop(state, {
      agent_name: 'RootCauseAgent',
      tool_called: 'get_recent_deployments',
      inputPayload: { service: state.service },
      latency_ms: depCall.latencyMs,
      status: depCall.usedFallback ? 'fallback' : 'ok',
      provenance: depCall.usedFallback ? 'fallback_empty' : 'simulated_ci_cd_api',
      attempt: depCall.attempts,
      summary: depCall.usedFallback
        ? 'Deployment API unavailable; proceeding with log and memory signals only.'
        : `Retrieved ${depCall.result.length} correlated deployment record(s).`,
    });

    const tMem = performance.now();
    const matches = this.memory.searchSimilar(
      state.service,
      state.incident_category,
      state.raw_input.alert_text || '',
    );
    state.memory_matches = matches;
    const pastId = matches[0]?.request_id;
    const deployId = depCall.result[0]?.deploy_id;
    const penalty = state.degraded_mode ? 0.24 : 0;

    let hyps: RootCauseHypothesis[];
    if (state.incident_category === 'bad_deployment') {
      hyps = [
        {
          rank: 1,
          title: 'Missing secret configuration introduced in release v4.9.1',
          category: 'bad_deployment',
          confidence: Number(Math.max(0.45, 0.92 - penalty).toFixed(2)),
          evidence: [
            "Log spike: KeyError 'WEBHOOK_SIGNING_SECRET_V2'",
            `Deployment ${deployId || 'unknown'} landed 4 min prior to outage`,
          ],
          correlated_deploy_id: deployId,
          similar_past_incident_id: pastId,
        },
        {
          rank: 2,
          title: 'Upstream webhook provider authentication mismatch',
          category: 'external_dependency',
          confidence: 0.28,
          evidence: ['Elevated 502 responses from gateway'],
        },
      ];
    } else if (state.incident_category === 'memory_leak') {
      hyps = [
        {
          rank: 1,
          title: 'Unbounded in-memory PromoCache retention after v2.14.0',
          category: 'memory_leak',
          confidence: Number(Math.max(0.42, 0.87 - penalty).toFixed(2)),
          evidence: [
            'Heap utilization at 96.8% with repeated OOM crashes',
            'GC pauses exceeded 1.4s blocking worker loop',
          ],
          correlated_deploy_id: deployId,
          similar_past_incident_id: pastId,
        },
        {
          rank: 2,
          title: 'Traffic burst amplifying baseline cache footprint',
          category: 'capacity_spike',
          confidence: 0.31,
          evidence: ['CPU sustained at 84.2%'],
        },
      ];
    } else if (state.incident_category === 'db_exhaustion') {
      hyps = [
        {
          rank: 1,
          title: 'Leaked DB connections in retry middleware exhausting pool (200/200)',
          category: 'db_exhaustion',
          confidence: Number(Math.max(0.46, 0.90 - penalty).toFixed(2)),
          evidence: [
            'PoolError: 200/200 active connections, 148 queued',
            'Slow sequential scan hitting 30s statement timeout',
          ],
          correlated_deploy_id: deployId,
          similar_past_incident_id: pastId,
        },
        {
          rank: 2,
          title: 'Missing database index on orders(status) table',
          category: 'query_regression',
          confidence: 0.41,
          evidence: ['Repeated timeouts on pending-order queries'],
        },
      ];
    } else {
      hyps = [
        {
          rank: 1,
          title: 'Insufficient signal — possible transient degradation or downstream latency',
          category: 'general_degradation',
          confidence: 0.44,
          evidence: ['Limited structured telemetry matched this alert'],
          similar_past_incident_id: pastId,
        },
      ];
    }

    state.hypotheses = hyps;
    appendHop(state, {
      agent_name: 'RootCauseAgent',
      tool_called: 'longitudinal_memory_search',
      inputPayload: { service: state.service, category: state.incident_category },
      latency_ms: performance.now() - tMem,
      status: state.degraded_mode ? 'degraded' : 'ok',
      provenance: 'durable_longitudinal_memory',
      summary: `Generated ${hyps.length} ranked hypothesis/es (top confidence=${hyps[0].confidence.toFixed(2)}, memory_matches=${matches.length}).`,
      metadata: { top_confidence: hyps[0].confidence, memory_matches: matches.length },
    });
  }

  private async runRemediation(state: IncidentState): Promise<void> {
    let steps: RemediationStep[];
    if (state.incident_category === 'bad_deployment') {
      steps = [
        {
          order: 1,
          action: `Roll back ${state.service} to prior stable revision v4.9.0`,
          command: `kubectl rollout undo deployment/${state.service} --to-revision=48`,
          risk_level: 'low',
          reversible: true,
          estimated_recovery_minutes: 3,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
        {
          order: 2,
          action: 'Verify webhook secret keys exist in production vault before re-promoting',
          command: `opsguard verify-secrets --service ${state.service} --key WEBHOOK_SIGNING_SECRET_V2`,
          risk_level: 'low',
          reversible: true,
          estimated_recovery_minutes: 2,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
      ];
    } else if (state.incident_category === 'memory_leak') {
      steps = [
        {
          order: 1,
          action: `Roll back ${state.service} to v2.13.8 to stop unbounded heap growth`,
          command: `kubectl rollout undo deployment/${state.service} --to-revision=213`,
          risk_level: 'low',
          reversible: true,
          estimated_recovery_minutes: 4,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
        {
          order: 2,
          action: 'Apply temporary edge rate-limit to stabilize worker memory',
          command: `opsguard rate-limit set --service ${state.service} --rpm 1200`,
          risk_level: 'low',
          reversible: true,
          estimated_recovery_minutes: 2,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
      ];
    } else if (state.incident_category === 'db_exhaustion') {
      steps = [
        {
          order: 1,
          action: 'Enable aggressive idle connection timeout and PgBouncer queue cap',
          command: `opsguard db-pool configure --service ${state.service} --idle-timeout-sec 15 --pgbouncer-mode transaction`,
          risk_level: 'medium',
          reversible: true,
          estimated_recovery_minutes: 3,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
        {
          order: 2,
          action: 'Throttle non-critical background batch workers competing for pool slots',
          command: `opsguard throttle --service ${state.service}-worker --concurrency 4`,
          risk_level: 'low',
          reversible: true,
          estimated_recovery_minutes: 2,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
      ];
    } else {
      steps = [
        {
          order: 1,
          action: `Capture diagnostics bundle and hold automated mutations on ${state.service}`,
          command: `opsguard diagnostics collect --service ${state.service}`,
          risk_level: 'low',
          reversible: true,
          estimated_recovery_minutes: 2,
          dry_run_status: 'not_run',
          dry_run_summary: '',
          blocked_by_guardrail: false,
        },
      ];
    }

    if (state.raw_input.proposed_command?.trim()) {
      steps.unshift({
        order: 0,
        action: 'Operator-proposed command (audited by SafetyGuardrailAgent)',
        command: state.raw_input.proposed_command.trim(),
        risk_level: 'critical',
        reversible: false,
        estimated_recovery_minutes: 1,
        dry_run_status: 'not_run',
        dry_run_summary: '',
        blocked_by_guardrail: false,
      });
    }

    const simulated: RemediationStep[] = [];
    for (let i = 0; i < steps.length; i++) {
      const step = { ...steps[i], order: i + 1 };
      const call = await this.runner.call({
        toolName: 'simulate_remediation',
        fn: () => simulateRemediation(step, state.service),
        fallbackFn: () => step,
      });
      simulated.push(call.result);
      appendHop(state, {
        agent_name: 'RemediationPlannerAgent',
        tool_called: 'simulate_remediation',
        inputPayload: { command: step.command },
        latency_ms: call.latencyMs,
        status: call.usedFallback ? 'fallback' : 'ok',
        provenance: 'simulated_dry_run_engine',
        attempt: call.attempts,
        summary: call.result.dry_run_summary || `Dry-run completed for step ${i + 1}.`,
      });
    }
    state.remediation_steps = simulated;
  }

  private async runGuardrail(state: IncidentState): Promise<void> {
    const t0 = performance.now();
    const blocked: string[] = [];
    const warnings: string[] = [];
    const reasons: string[] = [];
    let escalationRequired = false;
    let checked = 0;

    for (const step of state.remediation_steps) {
      checked += 1;
      const cmd = step.command;
      const lower = cmd.toLowerCase();

      for (const pat of OPSGUARD_GUARDRAILS.destructiveCommandPatterns) {
        if (pat.test(cmd)) {
          step.blocked_by_guardrail = true;
          step.block_reason = `Matched destructive command guardrail pattern: ${pat}`;
          blocked.push(cmd);
          escalationRequired = true;
          reasons.push(`Blocked destructive command: ${cmd}`);
          break;
        }
      }

      if (
        !step.blocked_by_guardrail &&
        OPSGUARD_GUARDRAILS.blockBlindRestartOnSev1 &&
        state.severity === 'SEV-1' &&
        /(rollout restart|systemctl restart|docker restart|reboot)/.test(lower)
      ) {
        step.blocked_by_guardrail = true;
        step.block_reason =
          'Blind restarts are blocked on SEV-1 production incidents; use rollback or traffic drain.';
        blocked.push(cmd);
        escalationRequired = true;
        reasons.push('Blocked blind restart on SEV-1 incident');
      }
    }

    const topConf = state.hypotheses[0]?.confidence ?? 0;
    checked += 1;
    if (topConf < OPSGUARD_GUARDRAILS.minRootCauseConfidenceAuto) {
      escalationRequired = true;
      const msg = `Top root-cause confidence (${topConf.toFixed(2)}) is below autonomous threshold (${OPSGUARD_GUARDRAILS.minRootCauseConfidenceAuto.toFixed(2)}); human approval required.`;
      warnings.push(msg);
      reasons.push(msg);
    }

    if (state.degraded_mode) {
      warnings.push('Degraded telemetry mode active — verify logs manually before mutating production.');
    }

    const verdict: GuardrailVerdictType =
      blocked.length > 0 ? 'block' : escalationRequired ? 'escalate' : 'pass';

    state.guardrail_report = {
      verdict,
      blocked_commands: blocked,
      warnings,
      human_escalation_required: escalationRequired,
      escalation_reason: reasons.length ? reasons.join('; ') : undefined,
      checked_rules: checked,
    };

    appendHop(state, {
      agent_name: 'SafetyGuardrailAgent',
      tool_called: 'deterministic_guardrail_engine',
      inputPayload: { steps: state.remediation_steps.length, top_conf: topConf },
      latency_ms: performance.now() - t0,
      status: blocked.length > 0 ? 'blocked' : escalationRequired ? 'degraded' : 'ok',
      provenance: 'deterministic_safety_policy',
      guardrail_verdict: verdict,
      summary: `Verdict=${verdict.toUpperCase()} · blocked=${blocked.length} · escalation_required=${escalationRequired} · checked_rules=${checked}.`,
      metadata: { blocked_commands: blocked, escalation_required: escalationRequired },
    });
  }
}

export const opsGuardOrchestrator = new OpsGuardOrchestrator(opsGuardMemory);
