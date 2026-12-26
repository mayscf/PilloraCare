export type SeverityLevel = 'SEV-1' | 'SEV-2' | 'SEV-3' | 'SEV-4';
export type TraceStatus = 'ok' | 'degraded' | 'fallback' | 'blocked' | 'error';
export type GuardrailVerdictType = 'pass' | 'escalate' | 'block';

export interface LogFinding {
  timestamp: string;
  level: string;
  service: string;
  message: string;
  anomaly_tag: string;
  count: number;
}

export interface DeploymentRecord {
  deploy_id: string;
  service: string;
  version: string;
  commit_sha: string;
  author: string;
  deployed_at: string;
  minutes_before_incident: number;
  diff_summary: string;
}

export interface ServiceHealthSnapshot {
  service: string;
  status: string;
  cpu_pct: number;
  memory_pct: number;
  error_rate_pct: number;
  p99_latency_ms: number;
  db_pool_used: number;
  db_pool_max: number;
  dependencies: string[];
}

export interface RootCauseHypothesis {
  rank: number;
  title: string;
  category: string;
  confidence: number;
  evidence: string[];
  correlated_deploy_id?: string;
  similar_past_incident_id?: string;
}

export interface RemediationStep {
  order: number;
  action: string;
  command: string;
  risk_level: string;
  reversible: boolean;
  estimated_recovery_minutes: number;
  dry_run_status: string;
  dry_run_summary: string;
  blocked_by_guardrail: boolean;
  block_reason?: string;
}

export interface TraceHop {
  request_id: string;
  idempotency_key: string;
  hop_index: number;
  timestamp: string;
  agent_name: string;
  tool_called: string | null;
  input_hash: string;
  latency_ms: number;
  status: TraceStatus;
  provenance: string;
  guardrail_verdict: GuardrailVerdictType;
  summary: string;
  attempt: number;
  metadata: Record<string, unknown>;
}

export interface GuardrailReport {
  verdict: GuardrailVerdictType;
  blocked_commands: string[];
  warnings: string[];
  human_escalation_required: boolean;
  escalation_reason?: string;
  checked_rules: number;
}

export interface MemoryMatch {
  request_id: string;
  service: string;
  severity: string;
  root_cause_summary: string;
  resolution_summary: string;
  similarity_score: number;
}

export interface IncidentState {
  request_id: string;
  idempotency_key: string;
  created_at: string;
  completed_at?: string;
  service: string;
  environment: string;
  severity: SeverityLevel;
  incident_category: string;
  parse_warnings: string[];
  degraded_mode: boolean;
  fault_injected: boolean;
  log_findings: LogFinding[];
  deployments: DeploymentRecord[];
  health_snapshot: ServiceHealthSnapshot | null;
  memory_matches: MemoryMatch[];
  hypotheses: RootCauseHypothesis[];
  remediation_steps: RemediationStep[];
  guardrail_report: GuardrailReport;
  executive_summary: string;
  total_latency_ms: number;
  trace: TraceHop[];
  errors: string[];
  from_idempotency_cache: boolean;
}

export interface IncidentSummaryRow {
  request_id: string;
  idempotency_key: string;
  service: string;
  severity: SeverityLevel;
  category: string;
  guardrail_verdict: GuardrailVerdictType;
  degraded_mode: boolean;
  total_latency_ms: number;
  summary: string;
  created_at: string;
}

export interface EvalSummary {
  passed_count: number;
  total_count: number;
  avg_latency_ms: number;
  idempotency_verified: boolean;
  executed_at: string;
  results: Array<{
    name: string;
    passed: boolean;
    latency_ms: number;
    detail: string;
    request_id: string;
  }>;
}

export interface OpsCodeFile {
  name: string;
  exists: boolean;
  size: number;
  lines: number;
}
