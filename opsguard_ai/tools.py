"""
OpsGuard AI — Resilient Clinical-Grade SRE Tooling Layer.

Provides deterministic simulated observability/ops tools wrapped with:
  - Explicit asyncio timeouts
  - Exponential backoff retries
  - Circuit-breaker protection
  - Sliding-window rate limiter
  - Controlled Fault Injection (`simulate_tool_failure`) for chaos verification

DATA SOURCE BOUNDARY:
All 4 tools (`query_logs`, `get_recent_deployments`, `check_service_health`,
`simulate_remediation`) return deterministic, domain-grounded telemetry modeled
after real production outages so evaluation runs are reproducible offline.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from collections import deque
from typing import Any, Awaitable, Callable, Deque, Dict, List, Optional, Tuple, TypeVar

from config import get_settings
from models import (
    DeploymentRecord,
    LogFinding,
    RemediationStep,
    ServiceHealthSnapshot,
    utc_now_iso,
)

T = TypeVar("T")


def compute_input_hash(payload: Any) -> str:
    raw = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]


class RateLimiter:
    """Async sliding-window RPM rate limiter."""

    def __init__(self, max_rpm: int) -> None:
        self.max_rpm = max_rpm
        self._hits: Deque[float] = deque()
        self._lock = asyncio.Lock()

    async def acquire(self) -> None:
        async with self._lock:
            now = time.monotonic()
            while self._hits and now - self._hits[0] >= 60.0:
                self._hits.popleft()
            if len(self._hits) >= self.max_rpm:
                raise RuntimeError(f"Tool rate limit exceeded ({self.max_rpm}/min).")
            self._hits.append(now)


class CircuitBreaker:
    """Per-tool circuit breaker preventing cascade timeouts during outages."""

    def __init__(self, threshold: int, reset_seconds: float) -> None:
        self.threshold = threshold
        self.reset_seconds = reset_seconds
        self.failures = 0
        self.opened_at: Optional[float] = None

    def allow(self) -> bool:
        if self.opened_at is None:
            return True
        if time.monotonic() - self.opened_at >= self.reset_seconds:
            self.failures = 0
            self.opened_at = None
            return True
        return False

    def record_success(self) -> None:
        self.failures = 0
        self.opened_at = None

    def record_failure(self) -> None:
        self.failures += 1
        if self.failures >= self.threshold:
            self.opened_at = time.monotonic()


class ResilientToolRunner:
    """Executes async tool calls with timeout, exponential backoff, breaker & rate limit."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.rate_limiter = RateLimiter(self.settings.resilience.rate_limit_rpm)
        self._breakers: Dict[str, CircuitBreaker] = {}

    def _breaker(self, tool_name: str) -> CircuitBreaker:
        if tool_name not in self._breakers:
            r = self.settings.resilience
            self._breakers[tool_name] = CircuitBreaker(
                threshold=r.circuit_breaker_failure_threshold,
                reset_seconds=r.circuit_breaker_reset_seconds,
            )
        return self._breakers[tool_name]

    async def call(
        self,
        tool_name: str,
        fn: Callable[[], Awaitable[T]],
        fallback_fn: Callable[[], T],
        simulate_failure: bool = False,
    ) -> Tuple[T, int, float, bool, Optional[str]]:
        """Returns (result, attempts, latency_ms, used_fallback, error_reason)."""
        r = self.settings.resilience
        breaker = self._breaker(tool_name)
        t0 = time.perf_counter()

        await self.rate_limiter.acquire()

        if not breaker.allow() and not simulate_failure:
            return (
                fallback_fn(),
                0,
                round((time.perf_counter() - t0) * 1000, 2),
                True,
                f"Circuit breaker open for tool '{tool_name}'.",
            )

        delay = r.retry_base_delay_seconds
        last_err: Optional[str] = None
        attempts = 0

        for attempt in range(1, r.max_retries + 2):
            attempts = attempt
            try:
                if simulate_failure:
                    raise ConnectionError(
                        f"Injected upstream outage on '{tool_name}' (HTTP 503 Service Unavailable)"
                    )
                result = await asyncio.wait_for(fn(), timeout=r.tool_timeout_seconds)
                breaker.record_success()
                return (
                    result,
                    attempts,
                    round((time.perf_counter() - t0) * 1000, 2),
                    False,
                    None,
                )
            except Exception as exc:
                last_err = str(exc)
                breaker.record_failure()
                if attempt <= r.max_retries:
                    await asyncio.sleep(delay)
                    delay *= r.retry_backoff_multiplier

        return (
            fallback_fn(),
            attempts,
            round((time.perf_counter() - t0) * 1000, 2),
            True,
            last_err,
        )


# ── Simulated Deterministic Telemetry Fixtures ───────────────────────────────

async def query_logs(service: str, category: str) -> List[LogFinding]:
    """SIMULATED: Returns representative structured log anomalies for a service/incident."""
    await asyncio.sleep(0.015)
    now = utc_now_iso()
    if category == "memory_leak":
        return [
            LogFinding(
                timestamp=now,
                level="ERROR",
                service=service,
                message="OutOfMemoryError: JavaScript/Python heap limit reached (1984MB / 2048MB) in PromoCache.insert",
                anomaly_tag="OOM_HEAP_SPIKE",
                count=47,
            ),
            LogFinding(
                timestamp=now,
                level="WARN",
                service=service,
                message="GC pause duration exceeded 1,420ms — worker event loop stalled",
                anomaly_tag="GC_PRESSURE",
                count=19,
            ),
        ]
    if category == "bad_deployment":
        return [
            LogFinding(
                timestamp=now,
                level="CRITICAL",
                service=service,
                message="KeyError: 'WEBHOOK_SIGNING_SECRET_V2' missing in release config v4.9.1 (502 Bad Gateway)",
                anomaly_tag="CONFIG_CRASH_LOOP",
                count=312,
            ),
            LogFinding(
                timestamp=now,
                level="ERROR",
                service=service,
                message="Readiness probe failed 6/6 consecutive checks on canary pods",
                anomaly_tag="READINESS_FAILURE",
                count=18,
            ),
        ]
    if category == "db_exhaustion":
        return [
            LogFinding(
                timestamp=now,
                level="CRITICAL",
                service=service,
                message="psycopg2.pool.PoolError: connection pool exhausted (200/200 active, 148 waiting)",
                anomaly_tag="DB_POOL_EXHAUSTED",
                count=209,
            ),
            LogFinding(
                timestamp=now,
                level="ERROR",
                service=service,
                message="Statement timeout after 30,000ms on SELECT * FROM orders WHERE status='pending'",
                anomaly_tag="SLOW_QUERY_LOCK",
                count=64,
            ),
        ]
    return [
        LogFinding(
            timestamp=now,
            level="WARN",
            service=service,
            message=f"Elevated 5xx error rate and tail latency observed on {service}",
            anomaly_tag="LATENCY_ANOMALY",
            count=23,
        )
    ]


def query_logs_fallback(service: str) -> List[LogFinding]:
    """Deterministic fallback when upstream log index is unreachable."""
    return [
        LogFinding(
            timestamp=utc_now_iso(),
            level="WARN",
            service=service,
            message="Primary log backend unreachable; synthesized degraded snapshot from local alert metadata.",
            anomaly_tag="DEGRADED_NO_LOG_INDEX",
            count=1,
        )
    ]


async def get_recent_deployments(service: str, category: str) -> List[DeploymentRecord]:
    """SIMULATED: Returns recent release metadata correlated with the incident window."""
    await asyncio.sleep(0.012)
    if category == "bad_deployment":
        return [
            DeploymentRecord(
                deploy_id="dep_v491_bad",
                service=service,
                version="v4.9.1",
                commit_sha="9f3c21a",
                author="ci-release-bot",
                deployed_at=utc_now_iso(),
                minutes_before_incident=4,
                diff_summary="Migrated webhook verification header to WEBHOOK_SIGNING_SECRET_V2.",
            )
        ]
    if category == "memory_leak":
        return [
            DeploymentRecord(
                deploy_id="dep_v2140_mem",
                service=service,
                version="v2.14.0",
                commit_sha="4b82e10",
                author="platform-team",
                deployed_at=utc_now_iso(),
                minutes_before_incident=22,
                diff_summary="Enabled unbounded in-memory PromoCache for checkout discount rules.",
            )
        ]
    if category == "db_exhaustion":
        return [
            DeploymentRecord(
                deploy_id="dep_v311_pool",
                service=service,
                version="v3.1.1",
                commit_sha="7a12f8c",
                author="orders-core",
                deployed_at=utc_now_iso(),
                minutes_before_incident=16,
                diff_summary="Added automatic retry middleware around DB read queries without pool release in finally block.",
            )
        ]
    return [
        DeploymentRecord(
            deploy_id="dep_v105_ok",
            service=service,
            version="v1.0.5",
            commit_sha="1c4d90e",
            author="sre-team",
            deployed_at=utc_now_iso(),
            minutes_before_incident=180,
            diff_summary="Routine dependency patch (low correlation).",
        )
    ]


async def check_service_health(service: str, category: str) -> ServiceHealthSnapshot:
    """SIMULATED: Returns live CPU/Memory/Error-rate/DB-pool telemetry snapshot."""
    await asyncio.sleep(0.01)
    if category == "memory_leak":
        return ServiceHealthSnapshot(
            service=service,
            status="degraded",
            cpu_pct=84.2,
            memory_pct=96.8,
            error_rate_pct=14.6,
            p99_latency_ms=3420.0,
            db_pool_used=54,
            db_pool_max=200,
            dependencies=["redis-cache", "orders-service"],
        )
    if category == "bad_deployment":
        return ServiceHealthSnapshot(
            service=service,
            status="critical",
            cpu_pct=41.5,
            memory_pct=52.0,
            error_rate_pct=82.4,
            p99_latency_ms=5120.0,
            db_pool_used=38,
            db_pool_max=200,
            dependencies=["stripe-webhook", "postgres-primary"],
        )
    if category == "db_exhaustion":
        return ServiceHealthSnapshot(
            service=service,
            status="critical",
            cpu_pct=68.9,
            memory_pct=71.3,
            error_rate_pct=63.1,
            p99_latency_ms=9800.0,
            db_pool_used=200,
            db_pool_max=200,
            dependencies=["postgres-primary", "pgbouncer"],
        )
    return ServiceHealthSnapshot(
        service=service,
        status="degraded",
        cpu_pct=58.0,
        memory_pct=64.0,
        error_rate_pct=6.8,
        p99_latency_ms=1450.0,
        db_pool_used=72,
        db_pool_max=200,
        dependencies=["api-gateway"],
    )


async def simulate_remediation(step: RemediationStep, service: str) -> RemediationStep:
    """SIMULATED DRY-RUN: Evaluates blast radius and expected recovery metrics safely."""
    await asyncio.sleep(0.01)
    cmd_l = step.command.lower()
    if "rollback" in cmd_l or "undo" in cmd_l:
        step.dry_run_status = "safe_predicted"
        step.dry_run_summary = (
            f"Dry-run on {service}: Canary traffic shift to prior stable revision projects error rate drop to <0.3% within 2–4 min with zero schema loss."
        )
    elif "rate-limit" in cmd_l or "throttle" in cmd_l or "scale" in cmd_l:
        step.dry_run_status = "safe_predicted"
        step.dry_run_summary = (
            f"Dry-run on {service}: Expected 65% reduction in active queue saturation with no pod downtime."
        )
    elif "pool" in cmd_l or "pgbouncer" in cmd_l or "timeout" in cmd_l:
        step.dry_run_status = "safe_predicted"
        step.dry_run_summary = (
            f"Dry-run on {service}: Reclaims idle/leaked DB connections safely; projected pool utilization 42% (84/200)."
        )
    else:
        step.dry_run_status = "review_required"
        step.dry_run_summary = (
            f"Dry-run on {service}: Non-standard command requires SRE peer verification before execution."
        )
    return step
