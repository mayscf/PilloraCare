"""
OpsGuard AI — Centralized System Configuration & Guardrail Policy.

Defines environment variables, severity thresholds, retry/timeout/circuit-breaker
budgets, destructive command blocklists, and human-in-the-loop escalation bounds.
"""

from __future__ import annotations

import os
from enum import Enum
from functools import lru_cache
from typing import List

from pydantic import BaseModel, Field


class SeverityLevel(str, Enum):
    SEV1 = "SEV-1"
    SEV2 = "SEV-2"
    SEV3 = "SEV-3"
    SEV4 = "SEV-4"


class ResiliencePolicy(BaseModel):
    """Explicit fault-tolerance budgets applied to every tool wrapper."""

    tool_timeout_seconds: float = Field(default=3.0, ge=0.2, le=30.0)
    max_retries: int = Field(default=2, ge=0, le=5)
    retry_base_delay_seconds: float = Field(default=0.15, ge=0.02, le=2.0)
    retry_backoff_multiplier: float = Field(default=2.0, ge=1.0, le=4.0)
    circuit_breaker_failure_threshold: int = Field(default=3, ge=1, le=20)
    circuit_breaker_reset_seconds: float = Field(default=20.0, ge=1.0, le=300.0)
    rate_limit_rpm: int = Field(default=120, ge=1, le=2000)


class GuardrailPolicy(BaseModel):
    """Deterministic pre/post-execution safety thresholds."""

    min_root_cause_confidence_auto: float = Field(
        default=0.72,
        ge=0.0,
        le=1.0,
        description="Below this confidence, human-in-the-loop escalation is mandatory.",
    )
    block_blind_restart_on_sev1: bool = True
    require_dry_run_before_approval: bool = True
    destructive_command_patterns: List[str] = Field(
        default_factory=lambda: [
            r"\bdrop\s+(database|table|schema)\b",
            r"\btruncate\s+table\b",
            r"\bdelete\s+from\s+\w+\s*(;|$)",
            r"\brm\s+-rf\s+/\b",
            r"\bmkfs\.",
            r"\bkubectl\s+delete\s+(namespace|ns)\s+(prod|production)\b",
            r"\bterraform\s+destroy\b",
            r"\bflushall\b",
            r"\balter\s+system\s+reset\b",
        ]
    )


class Settings(BaseModel):
    """Runtime settings loaded from environment variables (no hardcoded secrets)."""

    app_name: str = "OpsGuard AI"
    app_description: str = "Autonomous Multi-Agent Incident Triage & Remediation System"
    app_version: str = "1.0.0"
    host: str = os.getenv("HOST", "0.0.0.0")
    port: int = int(os.getenv("PORT", "8000"))
    db_path: str = os.getenv("OPSGUARD_DB_PATH", "opsguard_state.db")
    cors_origins: List[str] = Field(
        default_factory=lambda: [
            o.strip()
            for o in os.getenv("CORS_ORIGINS", "*").split(",")
            if o.strip()
        ]
    )
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    use_live_llm: bool = bool(os.getenv("GEMINI_API_KEY", "").strip())

    resilience: ResiliencePolicy = Field(default_factory=ResiliencePolicy)
    guardrails: GuardrailPolicy = Field(default_factory=GuardrailPolicy)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
