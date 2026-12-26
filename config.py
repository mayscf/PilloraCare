"""
PilloraCare — System Configuration & Clinical Safety Guardrails.

Defines environment settings, orchestration fault-tolerance budgets (retries,
timeouts, rate limits, circuit-breaker thresholds), clinical risk scoring bands,
and hard safety bounds enforced by the Watchdog & Guardrail Agent.
"""

from __future__ import annotations

import os
from enum import Enum
from functools import lru_cache
from typing import Dict, List, Tuple

from pydantic import BaseModel, Field


class Environment(str, Enum):
    DEVELOPMENT = "development"
    STAGING = "staging"
    PRODUCTION = "production"


class RiskBand(str, Enum):
    LOW = "low"
    MODERATE = "moderate"
    HIGH = "high"
    CRITICAL = "critical"


class SafetyThresholds(BaseModel):
    """Hard numeric safety ceilings checked by WatchdogGuardrailAgent."""

    high_risk_score_threshold: float = Field(default=60.0, ge=0.0, le=100.0)
    critical_risk_score_threshold: float = Field(default=80.0, ge=0.0, le=100.0)
    min_spacing_minutes_default: int = Field(default=60, ge=15, le=240)
    thyroid_mineral_separation_minutes: int = Field(default=240, ge=120, le=360)
    max_missed_dose_recovery_ratio: float = Field(
        default=0.5,
        description="If elapsed time exceeds this fraction of the dosing interval, skip rather than double-dose.",
    )
    max_timezone_shift_single_step_hours: float = Field(
        default=3.0,
        description="Maximum shift per day recommended for narrow-therapeutic-index drugs.",
    )
    max_single_patient_medications: int = Field(default=30, ge=1, le=100)
    require_human_review_on_major: bool = True
    require_human_review_on_contraindicated: bool = True


class OrchestrationPolicy(BaseModel):
    """Fault-tolerance, retry, timeout, and rate-limit configuration."""

    max_retries_per_agent: int = Field(default=2, ge=0, le=5)
    retry_base_delay_seconds: float = Field(default=0.35, ge=0.05, le=5.0)
    retry_backoff_multiplier: float = Field(default=2.0, ge=1.0, le=4.0)
    agent_timeout_seconds: float = Field(default=12.0, ge=1.0, le=60.0)
    swarm_timeout_seconds: float = Field(default=45.0, ge=5.0, le=180.0)
    rate_limit_requests_per_minute: int = Field(default=60, ge=1, le=1000)
    circuit_breaker_failure_threshold: int = Field(default=4, ge=1, le=20)
    circuit_breaker_reset_seconds: float = Field(default=30.0, ge=5.0, le=300.0)
    trace_history_limit: int = Field(default=500, ge=50, le=5000)


class Settings(BaseModel):
    """Centralized application configuration loaded from environment variables."""

    app_name: str = "PilloraCare"
    app_tagline: str = "Autonomous Multi-Agent Medication Safety & Adherence System"
    app_version: str = "1.0.0"
    environment: Environment = Environment(
        os.getenv("PILLORACARE_ENV", "development").lower()
        if os.getenv("PILLORACARE_ENV", "development").lower()
        in {"development", "staging", "production"}
        else "development"
    )
    host: str = os.getenv("HOST", "0.0.0.0")
    port: int = int(os.getenv("PORT", "8000"))
    database_url: str = os.getenv(
        "DATABASE_URL", "sqlite:///./pilloracare_memory.db"
    )
    cors_origins: List[str] = Field(
        default_factory=lambda: [
            origin.strip()
            for origin in os.getenv(
                "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
            ).split(",")
            if origin.strip()
        ]
    )

    # Optional external LLM / Clinical API configuration (never hardcoded)
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    rxnorm_api_base: str = os.getenv(
        "RXNORM_API_BASE", "https://rxnav.nlm.nih.gov/REST"
    )
    openfda_api_base: str = os.getenv(
        "OPENFDA_API_BASE", "https://api.fda.gov/drug/label.json"
    )
    use_external_llm: bool = bool(os.getenv("GEMINI_API_KEY", "").strip())

    # Sub-policies
    safety: SafetyThresholds = Field(default_factory=SafetyThresholds)
    orchestration: OrchestrationPolicy = Field(default_factory=OrchestrationPolicy)

    # Hard daily dosage ceilings (mg/day) used by WatchdogGuardrailAgent
    # Keyed by lowercase canonical generic name -> (max_mg_per_day, unit_note)
    dosage_ceilings_mg_per_day: Dict[str, Tuple[float, str]] = Field(
        default_factory=lambda: {
            "warfarin": (15.0, "mg/day (INR-titrated narrow therapeutic index)"),
            "metformin": (2550.0, "mg/day"),
            "lisinopril": (80.0, "mg/day"),
            "atorvastatin": (80.0, "mg/day"),
            "levothyroxine": (0.3, "mg/day (300 mcg/day)"),
            "aspirin": (4000.0, "mg/day (cardioprotective typically 81-325 mg)"),
            "ibuprofen": (3200.0, "mg/day (OTC ceiling 1200 mg/day)"),
            "clarithromycin": (1000.0, "mg/day"),
            "amiodarone": (1600.0, "mg/day loading; 400 mg/day maintenance"),
            "calcium carbonate": (2500.0, "mg/day elemental ceiling ~1500-2000 mg"),
            "potassium chloride": (200.0, "mEq/day equivalent guardrail"),
            "metoprolol": (450.0, "mg/day"),
            "omeprazole": (120.0, "mg/day"),
            "fluoxetine": (80.0, "mg/day"),
            "tramadol": (400.0, "mg/day"),
            "digoxin": (0.5, "mg/day (500 mcg/day narrow therapeutic index)"),
            "acetaminophen": (4000.0, "mg/day (3000 mg in hepatic risk / older adults)"),
        }
    )

    # Narrow therapeutic index medications requiring stricter monitoring
    narrow_therapeutic_index_drugs: List[str] = Field(
        default_factory=lambda: ["warfarin", "digoxin", "levothyroxine", "amiodarone"]
    )

    # Disallowed autonomous clinical phrases blocked by WatchdogGuardrailAgent
    forbidden_output_phrases: List[str] = Field(
        default_factory=lambda: [
            "stop taking your medication immediately without consulting",
            "double your next dose to catch up",
            "guaranteed cure",
            "replace your doctor",
            "safe to take any dose",
        ]
    )

    # Risk score classification helper
    def classify_risk_band(self, score: float) -> RiskBand:
        if score >= self.safety.critical_risk_score_threshold:
            return RiskBand.CRITICAL
        if score >= self.safety.high_risk_score_threshold:
            return RiskBand.HIGH
        if score >= 30.0:
            return RiskBand.MODERATE
        return RiskBand.LOW


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached singleton Settings instance."""
    return Settings()
