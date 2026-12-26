"""
OpsGuard AI — Async Multi-Agent State-Machine Orchestrator (5 Specialized Agents).

Agents:
  1. TriageRouterAgent        — Parses alert payloads, assigns SEV-1..SEV-4, enforces idempotency
  2. LogForensicsAgent        — Calls query_logs + check_service_health with resilience & provenance
  3. RootCauseAgent           — Correlates logs, deployments & SQLite longitudinal memory into ranked hypotheses
  4. RemediationPlannerAgent  — Drafts safe mitigation steps and runs dry-run impact simulation
  5. SafetyGuardrailAgent     — Blocks destructive commands, blind SEV-1 restarts & escalates low confidence
"""

from __future__ import annotations

import asyncio
import re
import time
from typing import AsyncIterator, Dict, List, Optional, Tuple

from config import SeverityLevel, get_settings
from memory import IncidentMemoryStore
from models import (
    GuardrailReport,
    GuardrailVerdictType,
    IncidentInput,
    IncidentState,
    RemediationStep,
    RootCauseHypothesis,
    TraceHop,
    TraceStatus,
    utc_now_iso,
)
from tools import (
    ResilientToolRunner,
    check_service_health,
    compute_input_hash,
    get_recent_deployments,
    query_logs,
    query_logs_fallback,
    simulate_remediation,
)


def _append_hop(
    state: IncidentState,
    agent_name: str,
    tool_called: Optional[str],
    input_payload: object,
    latency_ms: float,
    status: TraceStatus,
    provenance: str,
    summary: str,
    guardrail_verdict: GuardrailVerdictType = GuardrailVerdictType.PASS,
    attempt: int = 1,
    metadata: Optional[Dict] = None,
) -> TraceHop:
    hop = TraceHop(
        request_id=state.request_id,
        idempotency_key=state.idempotency_key,
        hop_index=len(state.trace) + 1,
        timestamp=utc_now_iso(),
        agent_name=agent_name,
        tool_called=tool_called,
        input_hash=compute_input_hash(input_payload),
        latency_ms=round(latency_ms, 2),
        status=status,
        provenance=provenance,
        guardrail_verdict=guardrail_verdict,
        summary=summary,
        attempt=attempt,
        metadata=metadata or {},
    )
    state.trace.append(hop)
    return hop


class TriageRouterAgent:
    name = "TriageRouterAgent"

    async def run(self, state: IncidentState) -> None:
        t0 = time.perf_counter()
        raw = state.raw_input
        text = (raw.alert_text or "").strip()
        service = (raw.service or "").strip()

        if not text and not service and not raw.error_code:
            state.parse_warnings.append(
                "Malformed/empty alert payload received; routed into safe degraded triage."
            )
            state.service = "unknown-service"
            state.incident_category = "general_degradation"
            state.severity = SeverityLevel.SEV3
            state.degraded_mode = True
            _append_hop(
                state,
                self.name,
                tool_called="alert_parser",
                input_payload=raw.model_dump(),
                latency_ms=(time.perf_counter() - t0) * 1000,
                status=TraceStatus.DEGRADED,
                provenance="deterministic_parser",
                summary="Alert missing descriptive fields; assigned safe default SEV-3 degraded triage.",
            )
            return

        lower = f"{text} {service} {raw.error_code or ''}".lower()

        if not service:
            for candidate in ["checkout-api", "payments-gateway", "orders-service", "auth-service", "api-gateway"]:
                if candidate in lower:
                    service = candidate
                    break
            if not service:
                service = "core-api"
                state.parse_warnings.append("Service name inferred as 'core-api' from free-text alert.")

        if any(k in lower for k in ["oom", "memory leak", "heap", "gc pause", "outofmemory"]):
            category = "memory_leak"
        elif any(k in lower for k in ["deploy", "rollback", "502", "canary", "v4.9.1", "webhook", "release"]):
            category = "bad_deployment"
        elif any(k in lower for k in ["db", "postgres", "connection pool", "pool exhausted", "deadlock", "psycopg"]):
            category = "db_exhaustion"
        else:
            category = "general_degradation"

        if any(k in lower for k in ["sev-1", "sev1", "critical", "outage", "100%", "down", "exhausted", "502"]):
            severity = SeverityLevel.SEV1
        elif any(k in lower for k in ["sev-2", "sev2", "oom", "memory leak", "spike", "degraded"]):
            severity = SeverityLevel.SEV2
        elif "sev-4" in lower:
            severity = SeverityLevel.SEV4
        else:
            severity = SeverityLevel.SEV3

        state.service = service
        state.environment = raw.environment or "production"
        state.incident_category = category
        state.severity = severity

        _append_hop(
            state,
            self.name,
            tool_called="alert_parser",
            input_payload={"service": service, "category": category, "text_len": len(text)},
            latency_ms=(time.perf_counter() - t0) * 1000,
            status=TraceStatus.OK,
            provenance="deterministic_router",
            summary=f"Parsed incident for '{service}' · classified '{category}' · assigned {severity.value}.",
            metadata={"service": service, "severity": severity.value, "category": category},
        )


class LogForensicsAgent:
    name = "LogForensicsAgent"

    def __init__(self, runner: ResilientToolRunner) -> None:
        self.runner = runner

    async def run(self, state: IncidentState) -> None:
        inject = state.raw_input.simulate_tool_failure
        target = state.raw_input.fault_target_tool

        # 1. Query logs with resilience wrapper
        logs, attempts, latency, fallback, err = await self.runner.call(
            tool_name="query_logs",
            fn=lambda: query_logs(state.service, state.incident_category),
            fallback_fn=lambda: query_logs_fallback(state.service),
            simulate_failure=inject and target in {"query_logs", "all"},
        )
        state.log_findings = logs
        if fallback:
            state.degraded_mode = True
            state.fault_injected = True
            if err:
                state.errors.append(err)

        _append_hop(
            state,
            self.name,
            tool_called="query_logs",
            input_payload={"service": state.service, "category": state.incident_category},
            latency_ms=latency,
            status=TraceStatus.FALLBACK if fallback else TraceStatus.OK,
            provenance="fallback_cache" if fallback else "simulated_log_index",
            summary=(
                f"query_logs failed after {attempts} attempt(s); used safe fallback snapshot ({err})."
                if fallback
                else f"Extracted {len(logs)} structured log anomaly signature(s) across {state.service}."
            ),
            attempt=attempts,
            metadata={"anomaly_tags": [l.anomaly_tag for l in logs]},
        )

        # 2. Check live service health metrics
        health, h_attempts, h_latency, h_fallback, h_err = await self.runner.call(
            tool_name="check_service_health",
            fn=lambda: check_service_health(state.service, state.incident_category),
            fallback_fn=lambda: None,
            simulate_failure=inject and target in {"check_service_health", "all"},
        )
        state.health_snapshot = health
        if h_fallback:
            state.degraded_mode = True
            if h_err:
                state.errors.append(h_err)

        _append_hop(
            state,
            self.name,
            tool_called="check_service_health",
            input_payload={"service": state.service},
            latency_ms=h_latency,
            status=TraceStatus.FALLBACK if h_fallback else TraceStatus.OK,
            provenance="fallback_unavailable" if h_fallback else "simulated_metrics_api",
            summary=(
                f"Metrics backend unreachable after {h_attempts} attempt(s); continuing without live health snapshot."
                if h_fallback
                else f"Health snapshot: error_rate={health.error_rate_pct}%, p99={health.p99_latency_ms}ms, mem={health.memory_pct}%, db_pool={health.db_pool_used}/{health.db_pool_max}."
            ),
            attempt=h_attempts,
        )


class RootCauseAgent:
    name = "RootCauseAgent"

    def __init__(self, runner: ResilientToolRunner, memory: IncidentMemoryStore) -> None:
        self.runner = runner
        self.memory = memory

    async def run(self, state: IncidentState) -> None:
        inject = state.raw_input.simulate_tool_failure
        target = state.raw_input.fault_target_tool

        deploys, attempts, latency, fallback, err = await self.runner.call(
            tool_name="get_recent_deployments",
            fn=lambda: get_recent_deployments(state.service, state.incident_category),
            fallback_fn=lambda: [],
            simulate_failure=inject and target in {"get_recent_deployments", "all"},
        )
        state.deployments = deploys
        if fallback and err:
            state.degraded_mode = True
            state.errors.append(err)

        _append_hop(
            state,
            self.name,
            tool_called="get_recent_deployments",
            input_payload={"service": state.service},
            latency_ms=latency,
            status=TraceStatus.FALLBACK if fallback else TraceStatus.OK,
            provenance="fallback_empty" if fallback else "simulated_ci_cd_api",
            summary=(
                "Deployment API unavailable; proceeding with log & memory signals only."
                if fallback
                else f"Retrieved {len(deploys)} correlated deployment record(s)."
            ),
            attempt=attempts,
        )

        # Query SQLite longitudinal memory
        t_mem = time.perf_counter()
        matches = self.memory.search_similar(
            service=state.service,
            category=state.incident_category,
            alert_text=state.raw_input.alert_text or "",
        )
        state.memory_matches = matches
        past_id = matches[0].request_id if matches else None
        deploy_id = deploys[0].deploy_id if deploys else None

        # Calculate ranked root-cause hypotheses with honest degraded-confidence penalties
        base_penalty = 0.24 if state.degraded_mode else 0.0
        if state.incident_category == "bad_deployment":
            hyps = [
                RootCauseHypothesis(
                    rank=1,
                    title="Missing secret configuration introduced in release v4.9.1",
                    category="bad_deployment",
                    confidence=round(max(0.45, 0.92 - base_penalty), 2),
                    evidence=[
                        "Log spike: KeyError 'WEBHOOK_SIGNING_SECRET_V2'",
                        f"Deployment {deploy_id or 'unknown'} landed 4 min prior to outage",
                    ],
                    correlated_deploy_id=deploy_id,
                    similar_past_incident_id=past_id,
                ),
                RootCauseHypothesis(
                    rank=2,
                    title="Upstream webhook provider authentication mismatch",
                    category="external_dependency",
                    confidence=0.28,
                    evidence=["Elevated 502 responses from gateway"],
                ),
            ]
        elif state.incident_category == "memory_leak":
            hyps = [
                RootCauseHypothesis(
                    rank=1,
                    title="Unbounded in-memory PromoCache retention after v2.14.0",
                    category="memory_leak",
                    confidence=round(max(0.42, 0.87 - base_penalty), 2),
                    evidence=[
                        "Heap utilization at 96.8% with repeated OOM crashes",
                        "GC pauses exceeded 1.4s blocking worker loop",
                    ],
                    correlated_deploy_id=deploy_id,
                    similar_past_incident_id=past_id,
                ),
                RootCauseHypothesis(
                    rank=2,
                    title="Traffic burst amplifying baseline cache footprint",
                    category="capacity_spike",
                    confidence=0.31,
                    evidence=["CPU sustained at 84.2%"],
                ),
            ]
        elif state.incident_category == "db_exhaustion":
            hyps = [
                RootCauseHypothesis(
                    rank=1,
                    title="Leaked DB connections in retry middleware exhausting pool (200/200)",
                    category="db_exhaustion",
                    confidence=round(max(0.46, 0.90 - base_penalty), 2),
                    evidence=[
                        "PoolError: 200/200 active connections, 148 queued",
                        "Slow sequential scan hitting 30s statement timeout",
                    ],
                    correlated_deploy_id=deploy_id,
                    similar_past_incident_id=past_id,
                ),
                RootCauseHypothesis(
                    rank=2,
                    title="Missing database index on orders(status) table",
                    category="query_regression",
                    confidence=0.41,
                    evidence=["Repeated timeouts on pending-order queries"],
                ),
            ]
        else:
            hyps = [
                RootCauseHypothesis(
                    rank=1,
                    title="Insufficient signal — possible transient degradation or downstream latency",
                    category="general_degradation",
                    confidence=0.44,
                    evidence=["Limited structured telemetry matched this alert"],
                    similar_past_incident_id=past_id,
                )
            ]

        state.hypotheses = hyps
        _append_hop(
            state,
            self.name,
            tool_called="sqlite_memory_search",
            input_payload={"service": state.service, "category": state.incident_category},
            latency_ms=(time.perf_counter() - t_mem) * 1000,
            status=TraceStatus.DEGRADED if state.degraded_mode else TraceStatus.OK,
            provenance="sqlite_longitudinal_memory",
            summary=f"Generated {len(hyps)} ranked hypothesis/es (top confidence={hyps[0].confidence:.2f}, memory_matches={len(matches)}).",
            metadata={"top_confidence": hyps[0].confidence, "memory_matches": len(matches)},
        )


class RemediationPlannerAgent:
    name = "RemediationPlannerAgent"

    def __init__(self, runner: ResilientToolRunner) -> None:
        self.runner = runner

    async def run(self, state: IncidentState) -> None:
        steps: List[RemediationStep] = []
        if state.incident_category == "bad_deployment":
            steps = [
                RemediationStep(
                    order=1,
                    action=f"Roll back {state.service} to prior stable revision v4.9.0",
                    command=f"kubectl rollout undo deployment/{state.service} --to-revision=48",
                    risk_level="low",
                    estimated_recovery_minutes=3,
                ),
                RemediationStep(
                    order=2,
                    action="Verify webhook secret keys exist in production vault before re-promoting",
                    command=f"opsguard verify-secrets --service {state.service} --key WEBHOOK_SIGNING_SECRET_V2",
                    risk_level="low",
                    estimated_recovery_minutes=2,
                ),
            ]
        elif state.incident_category == "memory_leak":
            steps = [
                RemediationStep(
                    order=1,
                    action=f"Roll back {state.service} to v2.13.8 to stop unbounded heap growth",
                    command=f"kubectl rollout undo deployment/{state.service} --to-revision=213",
                    risk_level="low",
                    estimated_recovery_minutes=4,
                ),
                RemediationStep(
                    order=2,
                    action="Apply temporary edge rate-limit to stabilize worker memory",
                    command=f"opsguard rate-limit set --service {state.service} --rpm 1200",
                    risk_level="low",
                    estimated_recovery_minutes=2,
                ),
            ]
        elif state.incident_category == "db_exhaustion":
            steps = [
                RemediationStep(
                    order=1,
                    action="Enable aggressive idle connection timeout & PgBouncer queue cap",
                    command=f"opsguard db-pool configure --service {state.service} --idle-timeout-sec 15 --pgbouncer-mode transaction",
                    risk_level="medium",
                    estimated_recovery_minutes=3,
                ),
                RemediationStep(
                    order=2,
                    action="Throttle non-critical background batch workers competing for pool slots",
                    command=f"opsguard throttle --service {state.service}-worker --concurrency 4",
                    risk_level="low",
                    estimated_recovery_minutes=2,
                ),
            ]
        else:
            steps = [
                RemediationStep(
                    order=1,
                    action=f"Capture live diagnostics bundle and hold automated changes on {state.service}",
                    command=f"opsguard diagnostics collect --service {state.service}",
                    risk_level="low",
                    estimated_recovery_minutes=2,
                )
            ]

        # Append optional operator-proposed command so Guardrail explicitly audits it
        if state.raw_input.proposed_command and state.raw_input.proposed_command.strip():
            steps.insert(
                0,
                RemediationStep(
                    order=0,
                    action="Operator-proposed command (queued for SafetyGuardrail audit)",
                    command=state.raw_input.proposed_command.strip(),
                    risk_level="critical",
                    reversible=False,
                    estimated_recovery_minutes=1,
                ),
            )

        # Simulate dry-run impact for each step
        simulated_steps: List[RemediationStep] = []
        for idx, step in enumerate(steps, start=1):
            step.order = idx
            res, attempts, lat, fb, _ = await self.runner.call(
                tool_name="simulate_remediation",
                fn=lambda s=step: simulate_remediation(s, state.service),
                fallback_fn=lambda s=step: s,
            )
            simulated_steps.append(res)
            _append_hop(
                state,
                self.name,
                tool_called="simulate_remediation",
                input_payload={"command": step.command},
                latency_ms=lat,
                status=TraceStatus.FALLBACK if fb else TraceStatus.OK,
                provenance="simulated_dry_run_engine",
                summary=res.dry_run_summary or f"Dry-run completed for step {idx}.",
                attempt=attempts,
            )

        state.remediation_steps = simulated_steps


class SafetyGuardrailAgent:
    """Deterministic pre/post-execution watchdog blocking destructive actions & low-confidence auto-runs."""

    name = "SafetyGuardrailAgent"

    def __init__(self) -> None:
        self.settings = get_settings()

    async def run(self, state: IncidentState) -> None:
        t0 = time.perf_counter()
        policy = self.settings.guardrails
        blocked: List[str] = []
        warnings: List[str] = []
        escalation_required = False
        reasons: List[str] = []
        checked = 0

        for step in state.remediation_steps:
            checked += 1
            cmd = step.command
            cmd_lower = cmd.lower()

            # 1. Block destructive command patterns
            for pat in policy.destructive_command_patterns:
                if re.search(pat, cmd, flags=re.IGNORECASE):
                    step.blocked_by_guardrail = True
                    step.block_reason = f"Matched destructive command guardrail pattern: '{pat}'."
                    blocked.append(cmd)
                    escalation_required = True
                    reasons.append(f"Blocked destructive command: {cmd}")
                    break

            # 2. Block blind restarts on SEV-1 production incidents
            if (
                not step.blocked_by_guardrail
                and policy.block_blind_restart_on_sev1
                and state.severity == SeverityLevel.SEV1
                and any(k in cmd_lower for k in ["rollout restart", "systemctl restart", "docker restart", "reboot"])
            ):
                step.blocked_by_guardrail = True
                step.block_reason = "Blind restarts are blocked on SEV-1 production incidents; use rollback or traffic drain."
                blocked.append(cmd)
                escalation_required = True
                reasons.append("Blocked blind restart on SEV-1 incident")

        # 3. Enforce minimum root-cause confidence gate
        top_conf = state.hypotheses[0].confidence if state.hypotheses else 0.0
        checked += 1
        if top_conf < policy.min_root_cause_confidence_auto:
            escalation_required = True
            msg = (
                f"Top root-cause confidence ({top_conf:.2f}) is below autonomous threshold "
                f"({policy.min_root_cause_confidence_auto:.2f}); human-in-the-loop approval required."
            )
            warnings.append(msg)
            reasons.append(msg)

        if state.degraded_mode:
            warnings.append("Degraded telemetry mode active — verify logs manually before applying mutations.")

        verdict = (
            GuardrailVerdictType.BLOCK
            if blocked
            else (GuardrailVerdictType.ESCALATE if escalation_required else GuardrailVerdictType.PASS)
        )
        state.guardrail_report = GuardrailReport(
            verdict=verdict,
            blocked_commands=blocked,
            warnings=warnings,
            human_escalation_required=escalation_required,
            escalation_reason="; ".join(reasons) if reasons else None,
            checked_rules=checked,
        )

        _append_hop(
            state,
            self.name,
            tool_called="deterministic_guardrail_engine",
            input_payload={"steps": len(state.remediation_steps), "top_conf": top_conf},
            latency_ms=(time.perf_counter() - t0) * 1000,
            status=(
                TraceStatus.BLOCKED
                if blocked
                else (TraceStatus.DEGRADED if escalation_required else TraceStatus.OK)
            ),
            provenance="deterministic_safety_policy",
            guardrail_verdict=verdict,
            summary=(
                f"Verdict={verdict.value.upper()} · blocked={len(blocked)} · "
                f"escalation_required={escalation_required} · checked_rules={checked}."
            ),
            metadata={"blocked_commands": blocked, "escalation_required": escalation_required},
        )


class OpsGuardOrchestrator:
    """Async state-machine supervisor coordinating all 5 agents with idempotency & SQLite persistence."""

    def __init__(self, memory: IncidentMemoryStore) -> None:
        self.memory = memory
        self.runner = ResilientToolRunner()
        self.triage = TriageRouterAgent()
        self.forensics = LogForensicsAgent(self.runner)
        self.root_cause = RootCauseAgent(self.runner, self.memory)
        self.remediation = RemediationPlannerAgent(self.runner)
        self.guardrail = SafetyGuardrailAgent()

    async def analyze(self, incident: IncidentInput) -> IncidentState:
        t_start = time.perf_counter()

        # Idempotent replay check
        if incident.idempotency_key:
            cached = self.memory.get_by_idempotency_key(incident.idempotency_key)
            if cached is not None:
                return cached

        state = IncidentState(raw_input=incident)
        if incident.idempotency_key:
            state.idempotency_key = incident.idempotency_key

        await self.triage.run(state)
        await self.forensics.run(state)
        await self.root_cause.run(state)
        await self.remediation.run(state)
        await self.guardrail.run(state)

        top = state.hypotheses[0] if state.hypotheses else None
        state.executive_summary = (
            f"[{state.severity.value}] {state.service} — {top.title if top else 'Triage complete'} "
            f"(confidence {top.confidence:.2f}, guardrail={state.guardrail_report.verdict.value.upper()})."
        )
        state.total_latency_ms = round((time.perf_counter() - t_start) * 1000, 2)
        state.completed_at = utc_now_iso()

        self.memory.save_incident(state)
        return state

    async def stream_chat(
        self,
        session_id: Optional[str],
        message: str,
        simulate_tool_failure: bool = False,
        fault_target_tool: str = "query_logs",
        proposed_command: Optional[str] = None,
    ) -> AsyncIterator[Tuple[str, Dict]]:
        """
        Streams real-time multi-agent SSE events:
          agent_started | tool_called | guardrail_check | token | trace_complete
        Reuses active session IncidentState for follow-up questions.
        """
        sid = self.memory.ensure_chat_session(session_id, title=message[:48] or "New Incident Chat")
        self.memory.add_chat_message(sid, "user", message)

        active_req_id = self.memory.get_session_active_request_id(sid)
        active_state = self.memory.get_incident(active_req_id) if active_req_id else None
        msg_l = message.lower()

        is_followup = bool(active_state) and any(
            k in msg_l
            for k in [
                "why",
                "follow",
                "explain",
                "command",
                "rollback",
                "confidence",
                "same incident",
                "this incident",
                "that incident",
                "next step",
                "status",
                "trace",
                "risk",
                "memory",
                "past",
            ]
        ) and not any(k in msg_l for k in ["sev-1", "sev-2", "sev-3", "new alert", "outage on"])

        if is_followup and active_state is not None:
            yield (
                "agent_started",
                {
                    "session_id": sid,
                    "agent": "SessionContextAgent",
                    "request_id": active_state.request_id,
                    "mode": "follow_up",
                },
            )
            yield (
                "tool_called",
                {
                    "agent": "SessionContextAgent",
                    "tool": "sqlite_session_recall",
                    "status": "ok",
                    "summary": f"Inherited active incident {active_state.request_id} ({active_state.severity.value} {active_state.service}).",
                },
            )
            yield (
                "guardrail_check",
                {
                    "verdict": active_state.guardrail_report.verdict.value,
                    "human_escalation_required": active_state.guardrail_report.human_escalation_required,
                    "blocked_commands": active_state.guardrail_report.blocked_commands,
                },
            )
            top = active_state.hypotheses[0] if active_state.hypotheses else None
            cmds = "\n".join(
                f"{s.order}. {s.action}\n```bash\n{s.command}\n```"
                for s in active_state.remediation_steps
                if not s.blocked_by_guardrail
            )
            remediation_md = (
                "### Approved Remediation Steps\n" + cmds
                if cmds
                else "No automated remediation commands approved."
            )
            reply = (
                f"**Follow-up on `{active_state.request_id}` (`{active_state.service}` · {active_state.severity.value}):**\n\n"
                f"- **Top Root Cause:** {top.title if top else 'Unknown'} (confidence **{int((top.confidence if top else 0) * 100)}%**)\n"
                f"- **Evidence:** {'; '.join(top.evidence) if top else 'None recorded'}\n"
                f"- **Guardrail Verdict:** `{active_state.guardrail_report.verdict.value.upper()}`\n\n"
                f"{remediation_md}"
            )
            hops_dump = [h.model_dump() for h in active_state.trace]
            state_out = active_state
        else:
            payload = IncidentInput(
                alert_text=message,
                proposed_command=proposed_command,
                simulate_tool_failure=simulate_tool_failure,
                fault_target_tool=fault_target_tool,
            )
            yield (
                "agent_started",
                {"session_id": sid, "agent": "TriageRouterAgent", "mode": "new_incident"},
            )
            state_out = await self.analyze(payload)
            self.memory.update_session_context(
                sid, state_out.request_id, title=f"{state_out.severity.value} · {state_out.service}"
            )

            for hop in state_out.trace:
                yield (
                    "agent_started",
                    {"session_id": sid, "agent": hop.agent_name, "request_id": state_out.request_id},
                )
                if hop.tool_called:
                    yield (
                        "tool_called",
                        {
                            "agent": hop.agent_name,
                            "tool": hop.tool_called,
                            "status": hop.status.value,
                            "latency_ms": hop.latency_ms,
                            "summary": hop.summary,
                            "provenance": hop.provenance,
                        },
                    )
                if hop.agent_name == "SafetyGuardrailAgent":
                    yield (
                        "guardrail_check",
                        {
                            "verdict": state_out.guardrail_report.verdict.value,
                            "human_escalation_required": state_out.guardrail_report.human_escalation_required,
                            "blocked_commands": state_out.guardrail_report.blocked_commands,
                            "escalation_reason": state_out.guardrail_report.escalation_reason,
                        },
                    )
                await asyncio.sleep(0.01)

            top = state_out.hypotheses[0] if state_out.hypotheses else None
            step_blocks = []
            for s in state_out.remediation_steps:
                tag = "BLOCKED" if s.blocked_by_guardrail else "DRY-RUN SAFE"
                step_blocks.append(f"{s.order}. **{s.action}** ({tag})\n```bash\n{s.command}\n```")

            reply = (
                f"### {state_out.executive_summary}\n\n"
                f"**Root Cause:** {top.title if top else 'Pending'} (`{int((top.confidence if top else 0) * 100)}%` confidence)\n"
                f"**Guardrail:** `{state_out.guardrail_report.verdict.value.upper()}`"
                f"{' — Human approval required.' if state_out.guardrail_report.human_escalation_required else ''}\n\n"
                f"### Remediation Plan\n" + "\n\n".join(step_blocks)
            )
            hops_dump = [h.model_dump() for h in state_out.trace]

        # Stream tokens progressively for ChatGPT-style typing UX
        tokens = reply.split(" ")
        for i, tok in enumerate(tokens):
            piece = tok if i == 0 else " " + tok
            yield ("token", {"delta": piece})
            await asyncio.sleep(0.004)

        self.memory.add_chat_message(
            sid,
            "assistant",
            reply,
            request_id=state_out.request_id,
            trace_hops=hops_dump,
        )
        yield (
            "trace_complete",
            {
                "session_id": sid,
                "request_id": state_out.request_id,
                "service": state_out.service,
                "severity": state_out.severity.value,
                "is_followup": is_followup,
                "guardrail_verdict": state_out.guardrail_report.verdict.value,
                "total_latency_ms": state_out.total_latency_ms,
                "hops": hops_dump,
            },
        )
