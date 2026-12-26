"""
OpsGuard AI — Pydantic v2 Domain Models, Trace Contracts & API Schemas.
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import uuid4

from pydantic import BaseModel, Field

from config import SeverityLevel


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class TraceStatus(str, Enum):
    OK = "ok"
    DEGRADED = "degraded"
    FALLBACK = "fallback"
    BLOCKED = "blocked"
    ERROR = "error"


class GuardrailVerdictType(str, Enum):
    PASS = "pass"
    ESCALATE = "escalate"
    BLOCK = "block"


class IncidentInput(BaseModel):
    """Accepts structured JSON alert payload or free-text incident description."""

    alert_text: Optional[str] = Field(default=None, max_length=8000)
    service: Optional[str] = Field(default=None, max_length=120)
    environment: str = Field(default="production", max_length=64)
    error_code: Optional[str] = Field(default=None, max_length=64)
    proposed_command: Optional[str] = Field(
        default=None,
        max_length=1000,
        description="Optional operator-suggested remediation command to inspect via SafetyGuardrailAgent.",
    )
    metadata: Dict[str, Any] = Field(default_factory=dict)
    idempotency_key: Optional[str] = Field(default=None, max_length=128)
    simulate_tool_failure: bool = Field(
        default=False,
        description="Controlled fault-injection toggle to prove retry, circuit-breaker, and fallback routing.",
    )
    fault_target_tool: str = Field(
        default="query_logs",
        description="Which tool to inject transient failures into when simulate_tool_failure is true.",
    )


class LogFinding(BaseModel):
    timestamp: str
    level: str
    service: str
    message: str
    anomaly_tag: str
    count: int = 1


class DeploymentRecord(BaseModel):
    deploy_id: str
    service: str
    version: str
    commit_sha: str
    author: str
    deployed_at: str
    minutes_before_incident: int
    diff_summary: str


class ServiceHealthSnapshot(BaseModel):
    service: str
    status: str
    cpu_pct: float
    memory_pct: float
    error_rate_pct: float
    p99_latency_ms: float
    db_pool_used: int
    db_pool_max: int
    dependencies: List[str] = Field(default_factory=list)


class RootCauseHypothesis(BaseModel):
    rank: int
    title: str
    category: str
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: List[str] = Field(default_factory=list)
    correlated_deploy_id: Optional[str] = None
    similar_past_incident_id: Optional[str] = None


class RemediationStep(BaseModel):
    order: int
    action: str
    command: str
    risk_level: str = Field(description="low | medium | high | critical")
    reversible: bool = True
    estimated_recovery_minutes: int = 5
    dry_run_status: str = "not_run"
    dry_run_summary: str = ""
    blocked_by_guardrail: bool = False
    block_reason: Optional[str] = None


class TraceHop(BaseModel):
    """Observable execution hop emitted by every agent and tool call."""

    request_id: str
    idempotency_key: str
    hop_index: int
    timestamp: str = Field(default_factory=utc_now_iso)
    agent_name: str
    tool_called: Optional[str] = None
    input_hash: str
    latency_ms: float
    status: TraceStatus
    provenance: str
    guardrail_verdict: GuardrailVerdictType = GuardrailVerdictType.PASS
    summary: str
    attempt: int = 1
    metadata: Dict[str, Any] = Field(default_factory=dict)


class GuardrailReport(BaseModel):
    verdict: GuardrailVerdictType
    blocked_commands: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    human_escalation_required: bool = False
    escalation_reason: Optional[str] = None
    checked_rules: int = 0


class MemoryMatch(BaseModel):
    request_id: str
    service: str
    severity: str
    root_cause_summary: str
    resolution_summary: str
    similarity_score: float


class IncidentState(BaseModel):
    """Complete mutable state graph persisted per incident request."""

    request_id: str = Field(default_factory=lambda: f"req_{uuid4().hex[:10]}")
    idempotency_key: str = Field(default_factory=lambda: f"idem_{uuid4().hex[:10]}")
    created_at: str = Field(default_factory=utc_now_iso)
    completed_at: Optional[str] = None
    raw_input: IncidentInput
    service: str = "unknown-service"
    environment: str = "production"
    severity: SeverityLevel = SeverityLevel.SEV3
    incident_category: str = "general_degradation"
    parse_warnings: List[str] = Field(default_factory=list)
    degraded_mode: bool = False
    fault_injected: bool = False

    # Agent outputs
    log_findings: List[LogFinding] = Field(default_factory=list)
    deployments: List[DeploymentRecord] = Field(default_factory=list)
    health_snapshot: Optional[ServiceHealthSnapshot] = None
    memory_matches: List[MemoryMatch] = Field(default_factory=list)
    hypotheses: List[RootCauseHypothesis] = Field(default_factory=list)
    remediation_steps: List[RemediationStep] = Field(default_factory=list)
    guardrail_report: GuardrailReport = Field(
        default_factory=lambda: GuardrailReport(verdict=GuardrailVerdictType.PASS)
    )
    executive_summary: str = ""
    total_latency_ms: float = 0.0
    trace: List[TraceHop] = Field(default_factory=list)
    errors: List[str] = Field(default_factory=list)
    from_idempotency_cache: bool = False
