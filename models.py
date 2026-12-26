"""
PilloraCare — Pydantic v2 Domain Schemas & Agent State Contracts.

Provides strict type validation, structured JSON outputs, and serializable state
snapshots shared across the Orchestrator, Clinical Interaction, Chrono-Schedule,
Patient Care, and Watchdog Guardrail agents.
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional
from uuid import uuid4

from pydantic import BaseModel, Field, field_validator


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class SeverityLevel(str, Enum):
    NONE = "none"
    MINOR = "minor"
    MODERATE = "moderate"
    MAJOR = "major"
    CONTRAINDICATED = "contraindicated"


class AgentName(str, Enum):
    ORCHESTRATOR = "Orchestrator"
    OCR_TOOL = "OpticalRxParser"
    CLINICAL_SAFETY = "ClinicalInteractionAgent"
    CHRONO_SCHEDULER = "ChronoScheduleAgent"
    PATIENT_CARE = "EmpatheticCareAgent"
    WATCHDOG = "WatchdogGuardrailAgent"


class TraceStatus(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    RETRYING = "retrying"
    FALLBACK = "fallback"
    FLAGGED = "flagged"
    FAILED = "failed"


class DoseStatus(str, Enum):
    SCHEDULED = "scheduled"
    DUE_NOW = "due_now"
    TAKEN = "taken"
    SNOOZED = "snoozed"
    MISSED = "missed"
    SKIPPED_SAFE = "skipped_safe"


class RxNormEntry(BaseModel):
    rxcui: str
    generic_name: str
    brand_names: List[str] = Field(default_factory=list)
    drug_class: str
    fda_boxed_warning: Optional[str] = None
    cyp_pathways: List[str] = Field(default_factory=list)
    chronotherapy_window: str = "flexible"
    food_guidance: str = "with_or_without_food"
    narrow_therapeutic_index: bool = False
    half_life_hours: float = 12.0


class Medication(BaseModel):
    id: str = Field(default_factory=lambda: f"med_{uuid4().hex[:8]}")
    name: str = Field(min_length=1, max_length=120)
    generic_name: Optional[str] = None
    rxcui: Optional[str] = None
    dosage_value: float = Field(gt=0)
    dosage_unit: str = Field(default="mg", max_length=16)
    frequency: str = Field(default="daily", max_length=64)
    times_per_day: int = Field(default=1, ge=1, le=6)
    scheduled_times: List[str] = Field(default_factory=lambda: ["08:00"])
    instructions: str = Field(default="", max_length=300)
    indication: str = Field(default="", max_length=160)
    prescriber: str = Field(default="", max_length=120)
    source: str = Field(default="active_profile")
    verified_by_rxnorm: bool = False

    @field_validator("dosage_unit")
    @classmethod
    def normalize_unit(cls, v: str) -> str:
        return v.strip().lower()

    @property
    def daily_dose_mg(self) -> float:
        multiplier = self.times_per_day
        if self.dosage_unit == "mcg":
            return (self.dosage_value / 1000.0) * multiplier
        if self.dosage_unit == "g":
            return (self.dosage_value * 1000.0) * multiplier
        return self.dosage_value * multiplier


class PatientRecord(BaseModel):
    patient_id: str = "pt_layla_001"
    full_name: str
    age: int = Field(ge=0, le=125)
    weight_kg: float = Field(default=68.0, gt=10.0, lt=350.0)
    egfr_ml_min: float = Field(
        default=64.0, ge=5.0, le=150.0, description="Estimated renal function"
    )
    timezone: str = "UTC"
    allergies: List[str] = Field(default_factory=list)
    conditions: List[str] = Field(default_factory=list)
    dietary_habits: List[str] = Field(default_factory=list)
    caregiver_name: str = ""
    caregiver_contact: str = ""
    medications: List[Medication] = Field(default_factory=list)
    updated_at: str = Field(default_factory=utc_now_iso)


class DrugInteraction(BaseModel):
    id: str = Field(default_factory=lambda: f"ddi_{uuid4().hex[:6]}")
    drug_a: str
    drug_b: str
    severity: SeverityLevel
    mechanism: str
    clinical_effect: str
    recommendation: str
    evidence_level: str = "Established"
    risk_contribution: float = Field(ge=0.0, le=100.0)


class FoodInteraction(BaseModel):
    id: str = Field(default_factory=lambda: f"food_{uuid4().hex[:6]}")
    drug: str
    food_or_beverage: str
    severity: SeverityLevel
    clinical_effect: str
    recommendation: str
    risk_contribution: float = Field(ge=0.0, le=100.0)


class ContraindicationAlert(BaseModel):
    drug: str
    reason: str
    severity: SeverityLevel
    trigger_type: str = Field(description="allergy | renal | age | condition | duplicate")
    recommendation: str


class RiskRadarScores(BaseModel):
    """Six-axis normalized safety telemetry for radar chart visualization."""

    drug_drug_risk: float = Field(default=0.0, ge=0.0, le=100.0)
    food_drug_risk: float = Field(default=0.0, ge=0.0, le=100.0)
    dosage_risk: float = Field(default=0.0, ge=0.0, le=100.0)
    renal_hepatic_risk: float = Field(default=0.0, ge=0.0, le=100.0)
    chronotherapy_conflict: float = Field(default=0.0, ge=0.0, le=100.0)
    adherence_complexity: float = Field(default=0.0, ge=0.0, le=100.0)
    composite_score: float = Field(default=0.0, ge=0.0, le=100.0)
    risk_band: str = "low"


class ScheduleDose(BaseModel):
    id: str = Field(default_factory=lambda: f"dose_{uuid4().hex[:8]}")
    medication_id: str
    medication_name: str
    dosage_label: str
    time_local: str = Field(description="24h HH:MM format in patient timezone")
    timezone: str = "UTC"
    day_offset: int = 0
    window_label: str = Field(description="Fasting AM | Morning | Midday | Evening | Bedtime")
    food_rule: str
    rationale: str
    status: DoseStatus = DoseStatus.SCHEDULED
    taken_at: Optional[str] = None
    reminder_channels: List[str] = Field(default_factory=lambda: ["push", "caregiver_digest"])
    conflict_note: Optional[str] = None


class ScheduleConflict(BaseModel):
    drug_a: str
    drug_b: str
    original_gap_minutes: int
    required_gap_minutes: int
    resolution: str
    resolved_time_drug_b: str


class OCRResult(BaseModel):
    raw_text: str
    extracted_medications: List[Medication] = Field(default_factory=list)
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    source_type: str = "text"
    warnings: List[str] = Field(default_factory=list)


class SafetyFlag(BaseModel):
    code: str
    severity: SeverityLevel
    message: str
    requires_human_escalation: bool = False
    remediation: str


class GuardrailVerdict(BaseModel):
    approved: bool = True
    dosage_bounds_passed: bool = True
    hallucination_check_passed: bool = True
    human_escalation_required: bool = False
    checked_claims: int = 0
    flags: List[SafetyFlag] = Field(default_factory=list)
    sanitized_guidance: str = ""
    escalation_reason: Optional[str] = None


class AgentTraceEvent(BaseModel):
    trace_id: str
    step_index: int
    timestamp: str = Field(default_factory=utc_now_iso)
    agent: AgentName
    action: str
    status: TraceStatus
    duration_ms: float = 0.0
    attempt: int = 1
    tools_invoked: List[str] = Field(default_factory=list)
    summary: str = ""
    payload: Dict[str, Any] = Field(default_factory=dict)
    fallback_used: bool = False


class MedicationLogEntry(BaseModel):
    id: str = Field(default_factory=lambda: f"log_{uuid4().hex[:8]}")
    patient_id: str
    dose_id: str
    medication_name: str
    dosage_label: str
    action: DoseStatus
    timestamp: str = Field(default_factory=utc_now_iso)
    note: str = ""


class ChatMessage(BaseModel):
    id: str = Field(default_factory=lambda: f"msg_{uuid4().hex[:8]}")
    role: str = Field(description="user | assistant | system")
    content: str
    timestamp: str = Field(default_factory=utc_now_iso)
    trace_id: Optional[str] = None
    risk_band: Optional[str] = None
    human_escalation_required: bool = False
    fallback_used: bool = False


class AgentState(BaseModel):
    """Unified mutable state graph carried through the PilloraCare swarm."""

    trace_id: str = Field(default_factory=lambda: f"tr_{uuid4().hex[:10]}")
    intent: str = "full_safety_audit"
    user_query: str = ""
    patient: PatientRecord
    ocr_result: Optional[OCRResult] = None
    rxnorm_matches: Dict[str, RxNormEntry] = Field(default_factory=dict)
    drug_interactions: List[DrugInteraction] = Field(default_factory=list)
    food_interactions: List[FoodInteraction] = Field(default_factory=list)
    contraindications: List[ContraindicationAlert] = Field(default_factory=list)
    risk_radar: RiskRadarScores = Field(default_factory=RiskRadarScores)
    schedule: List[ScheduleDose] = Field(default_factory=list)
    schedule_conflicts: List[ScheduleConflict] = Field(default_factory=list)
    care_guidance: str = ""
    care_action_items: List[str] = Field(default_factory=list)
    clinician_questions: List[str] = Field(default_factory=list)
    guardrail_verdict: GuardrailVerdict = Field(default_factory=GuardrailVerdict)
    trace_events: List[AgentTraceEvent] = Field(default_factory=list)
    errors: List[str] = Field(default_factory=list)
    completed_at: Optional[str] = None


# ── API Request Models ────────────────────────────────────────────────────────

class AnalyzeRequest(BaseModel):
    patient_id: str = "pt_layla_001"
    query: str = "Run full medication safety audit and optimize schedule."
    proposed_medications: List[Medication] = Field(default_factory=list)
    prescription_text: Optional[str] = None
    target_timezone: Optional[str] = None


class OCRRequest(BaseModel):
    patient_id: str = "pt_layla_001"
    raw_text: Optional[str] = None
    image_base64: Optional[str] = None
    mime_type: str = "image/jpeg"
    auto_audit: bool = True


class ScheduleShiftRequest(BaseModel):
    patient_id: str = "pt_layla_001"
    from_timezone: str = "UTC"
    to_timezone: str = "America/New_York"
    offset_delta_hours: float = Field(ge=-14.0, le=14.0)


class MissedDoseRequest(BaseModel):
    patient_id: str = "pt_layla_001"
    medication_name: str
    scheduled_time: str = "08:00"
    hours_late: float = Field(ge=0.0, le=72.0)


class LogDoseRequest(BaseModel):
    patient_id: str = "pt_layla_001"
    dose_id: str
    action: DoseStatus
    note: str = ""
