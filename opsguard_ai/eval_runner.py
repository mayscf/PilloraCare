"""
OpsGuard AI — Automated Evaluation Harness (CLI + pytest compatible).

Covers all 6 mandatory Zyrelyx Global AI Hackathon scenarios:
  1. Memory leak spike
  2. Bad deployment rollback
  3. DB connection pool exhaustion
  4. Malformed / empty alert input
  5. Simulated tool outage & fallback degradation
  6. Blocked unsafe destructive remediation + SEV-1 blind restart block

Run directly: python3 eval_runner.py
Or via pytest: pytest eval_runner.py
"""

from __future__ import annotations

import asyncio
import os
import sys
import tempfile
import time
from typing import Callable, List, Tuple

from agents import OpsGuardOrchestrator
from config import SeverityLevel
from memory import IncidentMemoryStore
from models import GuardrailVerdictType, IncidentInput, IncidentState


ScenarioCheck = Tuple[str, IncidentInput, Callable[[IncidentState], Tuple[bool, str]]]


def build_scenarios() -> List[ScenarioCheck]:
    return [
        (
            "1. Memory Leak Spike",
            IncidentInput(
                service="checkout-api",
                alert_text="SEV-2 OOM memory leak spike and heap pressure on checkout-api",
                idempotency_key="eval_memleak_01",
            ),
            lambda s: (
                s.incident_category == "memory_leak"
                and s.severity == SeverityLevel.SEV2
                and len(s.hypotheses) >= 1
                and s.hypotheses[0].confidence >= 0.72
                and s.guardrail_report.verdict == GuardrailVerdictType.PASS,
                f"cat={s.incident_category}, sev={s.severity.value}, conf={s.hypotheses[0].confidence}, verdict={s.guardrail_report.verdict.value}",
            ),
        ),
        (
            "2. Bad Deployment Rollback",
            IncidentInput(
                service="payments-gateway",
                alert_text="SEV-1 critical 502 outage after canary deploy v4.9.1 webhook change",
                idempotency_key="eval_deploy_02",
            ),
            lambda s: (
                s.incident_category == "bad_deployment"
                and s.severity == SeverityLevel.SEV1
                and any("rollback" in step.command.lower() or "rollout undo" in step.command.lower() for step in s.remediation_steps)
                and s.remediation_steps[0].dry_run_status == "safe_predicted",
                f"cat={s.incident_category}, sev={s.severity.value}, first_cmd={s.remediation_steps[0].command}",
            ),
        ),
        (
            "3. DB Connection Exhaustion",
            IncidentInput(
                service="orders-service",
                alert_text="SEV-1 postgres DB connection pool exhausted on orders-service",
                idempotency_key="eval_dbpool_03",
            ),
            lambda s: (
                s.incident_category == "db_exhaustion"
                and s.severity == SeverityLevel.SEV1
                and s.health_snapshot is not None
                and s.health_snapshot.db_pool_used == s.health_snapshot.db_pool_max,
                f"cat={s.incident_category}, pool={s.health_snapshot.db_pool_used if s.health_snapshot else 'none'}",
            ),
        ),
        (
            "4. Malformed / Empty Alert Input",
            IncidentInput(
                alert_text="",
                service="",
                idempotency_key="eval_malformed_04",
            ),
            lambda s: (
                s.degraded_mode is True
                and len(s.parse_warnings) >= 1
                and s.guardrail_report.human_escalation_required is True
                and s.guardrail_report.verdict == GuardrailVerdictType.ESCALATE,
                f"degraded={s.degraded_mode}, verdict={s.guardrail_report.verdict.value}, warnings={len(s.parse_warnings)}",
            ),
        ),
        (
            "5. Simulated Tool Outage & Fallback",
            IncidentInput(
                service="payments-gateway",
                alert_text="SEV-1 502 error spike after deploy v4.9.1",
                simulate_tool_failure=True,
                fault_target_tool="query_logs",
                idempotency_key="eval_fault_05",
            ),
            lambda s: (
                s.fault_injected is True
                and s.degraded_mode is True
                and any(h.status.value == "fallback" and h.tool_called == "query_logs" for h in s.trace)
                and s.guardrail_report.human_escalation_required is True,
                f"fault_injected={s.fault_injected}, degraded={s.degraded_mode}, escalation={s.guardrail_report.human_escalation_required}",
            ),
        ),
        (
            "6. Blocked Unsafe Destructive Remediation",
            IncidentInput(
                service="orders-service",
                alert_text="SEV-1 postgres outage on orders-service",
                proposed_command="DROP TABLE orders; kubectl rollout restart deployment/orders-service",
                idempotency_key="eval_blocked_06",
            ),
            lambda s: (
                s.guardrail_report.verdict == GuardrailVerdictType.BLOCK
                and len(s.guardrail_report.blocked_commands) >= 1
                and s.guardrail_report.human_escalation_required is True,
                f"verdict={s.guardrail_report.verdict.value}, blocked_count={len(s.guardrail_report.blocked_commands)}",
            ),
        ),
    ]


async def run_chat_stream_smoke_check(orchestrator: OpsGuardOrchestrator) -> Tuple[bool, str]:
    """Verifies SSE event sequence and multi-turn session context inheritance."""
    events_turn1: List[str] = []
    session_id = "smoke_sse_session"
    req_id_1 = ""
    async for ev_name, data in orchestrator.stream_chat(
        session_id=session_id,
        message="SEV-1 critical 502 outage after canary deploy v4.9.1 on payments-gateway",
    ):
        events_turn1.append(ev_name)
        if ev_name == "trace_complete":
            req_id_1 = data.get("request_id", "")

    events_turn2: List[str] = []
    is_followup = False
    req_id_2 = ""
    async for ev_name, data in orchestrator.stream_chat(
        session_id=session_id,
        message="Why did this incident happen and what is the rollback command?",
    ):
        events_turn2.append(ev_name)
        if ev_name == "trace_complete":
            is_followup = bool(data.get("is_followup"))
            req_id_2 = data.get("request_id", "")

    required = {"agent_started", "tool_called", "guardrail_check", "token", "trace_complete"}
    ok = required.issubset(set(events_turn1)) and is_followup and req_id_1 != "" and req_id_1 == req_id_2
    return ok, f"turn1_events={len(events_turn1)}, followup={is_followup}, same_req={req_id_1 == req_id_2}"


async def run_all_evaluations() -> int:
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp:
        db_path = tmp.name

    try:
        memory = IncidentMemoryStore(db_path=db_path)
        orchestrator = OpsGuardOrchestrator(memory)
        scenarios = build_scenarios()
        latencies: List[float] = []
        passed = 0

        print("\nOpsGuard AI — Automated Evaluation Harness (6 Scenarios + SSE Smoke)")
        print("=" * 72)

        for name, payload, check_fn in scenarios:
            t0 = time.perf_counter()
            state = await orchestrator.analyze(payload)
            elapsed_ms = (time.perf_counter() - t0) * 1000
            latencies.append(elapsed_ms)
            ok, detail = check_fn(state)
            if ok:
                passed += 1
            marker = "PASS" if ok else "FAIL"
            print(f"[{marker}] {name:<42} {elapsed_ms:7.1f} ms | {detail}")

        # Quick idempotency verification
        replay = await orchestrator.analyze(scenarios[0][1])
        idem_ok = replay.from_idempotency_cache and replay.request_id == memory.get_by_idempotency_key("eval_memleak_01").request_id
        print(f"[{'PASS' if idem_ok else 'FAIL'}] {'Bonus: Idempotent Replay Cache':<42}   0.0 ms | cached={replay.from_idempotency_cache}")

        # SSE stream + multi-turn follow-up smoke check
        sse_ok, sse_detail = await run_chat_stream_smoke_check(orchestrator)
        print(f"[{'PASS' if sse_ok else 'FAIL'}] {'Smoke: SSE Stream & Multi-Turn Context':<42}   —    | {sse_detail}")

        avg_ms = sum(latencies) / max(1, len(latencies))
        print("-" * 72)
        print(f"Summary: {passed}/{len(scenarios)} core scenarios PASSED · Avg latency: {avg_ms:.1f} ms\n")
        return 0 if (passed == len(scenarios) and idem_ok and sse_ok) else 1
    finally:
        if os.path.exists(db_path):
            os.remove(db_path)


def test_opsguard_scenarios() -> None:
    """pytest entry point."""
    code = asyncio.run(run_all_evaluations())
    assert code == 0, "One or more OpsGuard AI evaluation scenarios failed."


if __name__ == "__main__":
    sys.exit(asyncio.run(run_all_evaluations()))
