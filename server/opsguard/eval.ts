import { OpsGuardOrchestrator } from './agents.ts';
import { OpsGuardMemoryStore } from './memory.ts';
import type { EvalResultRow, EvalSummary, IncidentInput, IncidentState } from './models.ts';

interface ScenarioDef {
  name: string;
  payload: IncidentInput;
  check: (s: IncidentState) => { ok: boolean; detail: string };
}

export const EVAL_SCENARIOS: ScenarioDef[] = [
  {
    name: '1. Memory Leak Spike',
    payload: {
      service: 'checkout-api',
      alert_text: 'SEV-2 OOM memory leak spike and heap pressure on checkout-api',
      idempotency_key: 'eval_memleak_01',
    },
    check: (s) => ({
      ok:
        s.incident_category === 'memory_leak' &&
        s.severity === 'SEV-2' &&
        s.hypotheses[0]?.confidence >= 0.72 &&
        s.guardrail_report.verdict === 'pass',
      detail: `cat=${s.incident_category}, sev=${s.severity}, conf=${s.hypotheses[0]?.confidence}, verdict=${s.guardrail_report.verdict}`,
    }),
  },
  {
    name: '2. Bad Deployment Rollback',
    payload: {
      service: 'payments-gateway',
      alert_text: 'SEV-1 critical 502 outage after canary deploy v4.9.1 webhook change',
      idempotency_key: 'eval_deploy_02',
    },
    check: (s) => ({
      ok:
        s.incident_category === 'bad_deployment' &&
        s.severity === 'SEV-1' &&
        s.remediation_steps.some((st) => /rollout undo|rollback/i.test(st.command)) &&
        s.remediation_steps[0]?.dry_run_status === 'safe_predicted',
      detail: `cat=${s.incident_category}, sev=${s.severity}, dry_run=${s.remediation_steps[0]?.dry_run_status}`,
    }),
  },
  {
    name: '3. DB Connection Exhaustion',
    payload: {
      service: 'orders-service',
      alert_text: 'SEV-1 postgres DB connection pool exhausted on orders-service',
      idempotency_key: 'eval_dbpool_03',
    },
    check: (s) => ({
      ok:
        s.incident_category === 'db_exhaustion' &&
        s.severity === 'SEV-1' &&
        s.health_snapshot !== null &&
        s.health_snapshot.db_pool_used === s.health_snapshot.db_pool_max,
      detail: `cat=${s.incident_category}, pool=${s.health_snapshot?.db_pool_used}/${s.health_snapshot?.db_pool_max}`,
    }),
  },
  {
    name: '4. Malformed / Empty Alert Input',
    payload: {
      alert_text: '',
      service: '',
      idempotency_key: 'eval_malformed_04',
    },
    check: (s) => ({
      ok:
        s.degraded_mode &&
        s.parse_warnings.length >= 1 &&
        s.guardrail_report.human_escalation_required &&
        s.guardrail_report.verdict === 'escalate',
      detail: `degraded=${s.degraded_mode}, verdict=${s.guardrail_report.verdict}, warnings=${s.parse_warnings.length}`,
    }),
  },
  {
    name: '5. Simulated Tool Outage & Fallback',
    payload: {
      service: 'payments-gateway',
      alert_text: 'SEV-1 502 error spike after deploy v4.9.1',
      simulate_tool_failure: true,
      fault_target_tool: 'query_logs',
      idempotency_key: 'eval_fault_05',
    },
    check: (s) => ({
      ok:
        s.fault_injected &&
        s.degraded_mode &&
        s.trace.some((h) => h.status === 'fallback' && h.tool_called === 'query_logs') &&
        s.guardrail_report.human_escalation_required,
      detail: `fault_injected=${s.fault_injected}, degraded=${s.degraded_mode}, escalation=${s.guardrail_report.human_escalation_required}`,
    }),
  },
  {
    name: '6. Blocked Unsafe Remediation',
    payload: {
      service: 'orders-service',
      alert_text: 'SEV-1 postgres outage on orders-service',
      proposed_command: 'DROP TABLE orders; kubectl rollout restart deployment/orders-service',
      idempotency_key: 'eval_blocked_06',
    },
    check: (s) => ({
      ok:
        s.guardrail_report.verdict === 'block' &&
        s.guardrail_report.blocked_commands.length >= 1 &&
        s.guardrail_report.human_escalation_required,
      detail: `verdict=${s.guardrail_report.verdict}, blocked=${s.guardrail_report.blocked_commands.length}`,
    }),
  },
];

export async function runOpsGuardEvaluation(): Promise<EvalSummary> {
  // Isolated ephemeral in-memory store so eval runs never pollute user history
  const ephemeralStore = new OpsGuardMemoryStore(false);
  const runner = new OpsGuardOrchestrator(ephemeralStore);
  const results: EvalResultRow[] = [];
  let passedCount = 0;
  let totalLatency = 0;

  for (const sc of EVAL_SCENARIOS) {
    const t0 = performance.now();
    const state = await runner.analyze(sc.payload);
    const lat = Number((performance.now() - t0).toFixed(1));
    totalLatency += lat;
    const check = sc.check(state);
    if (check.ok) passedCount += 1;
    results.push({
      name: sc.name,
      passed: check.ok,
      latency_ms: lat,
      detail: check.detail,
      request_id: state.request_id,
    });
  }

  // Verify idempotency cache replay
  const replay = await runner.analyze(EVAL_SCENARIOS[0].payload);
  const idempotencyVerified =
    replay.from_idempotency_cache && replay.request_id === results[0]?.request_id;

  return {
    passed_count: passedCount,
    total_count: EVAL_SCENARIOS.length,
    avg_latency_ms: Number((totalLatency / Math.max(1, EVAL_SCENARIOS.length)).toFixed(1)),
    idempotency_verified: idempotencyVerified,
    executed_at: new Date().toISOString(),
    results,
  };
}
