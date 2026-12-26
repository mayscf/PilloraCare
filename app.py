"""
PilloraCare — FastAPI Application & Thread-Safe Longitudinal Memory Store.

Exposes REST and Server-Sent Events (SSE) endpoints for:
  - Full multi-agent safety audits & live trace streaming
  - Optical prescription OCR parsing
  - Chronotherapy schedule generation, timezone shifts & missed-dose policy
  - Patient-facing empathetic chat with persistent longitudinal history
  - Medication intake logs & audit trace retrieval
"""

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import AsyncIterator, Dict, List

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, StreamingResponse

from agents import OrchestratorAgent
from config import get_settings
from models import (
    AgentState,
    AgentTraceEvent,
    AnalyzeRequest,
    ChatMessage,
    DoseStatus,
    LogDoseRequest,
    Medication,
    MedicationLogEntry,
    MissedDoseRequest,
    OCRRequest,
    PatientRecord,
    ScheduleShiftRequest,
    utc_now_iso,
)
from tools import compute_timezone_shift, parse_prescription_text, resolve_missed_dose

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    description=settings.app_tagline,
    version=settings.app_version,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class LongitudinalStateStore:
    """Thread-safe in-memory state store backing patient longitudinal memory & traces."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.patients: Dict[str, PatientRecord] = {}
        self.chat_history: Dict[str, List[ChatMessage]] = {}
        self.traces: List[AgentTraceEvent] = []
        self.dose_logs: List[MedicationLogEntry] = []
        self.last_state: Dict[str, AgentState] = {}
        self._seed_default_patient()

    def _seed_default_patient(self) -> None:
        default_patient = PatientRecord(
            patient_id="pt_layla_001",
            full_name="Layla Al-Mansoor",
            age=68,
            weight_kg=69.5,
            egfr_ml_min=56.0,
            timezone="UTC",
            allergies=["Penicillin"],
            conditions=["Atrial fibrillation", "Type 2 diabetes", "Hypertension", "Hypothyroidism"],
            dietary_habits=["Daily green tea", "Occasional spinach salad (vitamin K)", "Morning coffee"],
            caregiver_name="Tariq Al-Mansoor (Son)",
            caregiver_contact="+1 (555) 014-8920",
            medications=[
                Medication(
                    id="med_warfarin",
                    name="Warfarin",
                    generic_name="warfarin",
                    dosage_value=5,
                    dosage_unit="mg",
                    frequency="daily",
                    times_per_day=1,
                    scheduled_times=["20:30"],
                    instructions="Take at same time each evening; keep vitamin K consistent.",
                    indication="Atrial fibrillation",
                    prescriber="Dr. Sarah Jenkins",
                ),
                Medication(
                    id="med_metformin",
                    name="Metformin",
                    generic_name="metformin",
                    dosage_value=500,
                    dosage_unit="mg",
                    frequency="twice daily",
                    times_per_day=2,
                    scheduled_times=["08:30", "19:30"],
                    instructions="Take with breakfast and dinner to reduce GI upset.",
                    indication="Type 2 diabetes",
                    prescriber="Dr. Omar Hassan",
                ),
                Medication(
                    id="med_lisinopril",
                    name="Lisinopril",
                    generic_name="lisinopril",
                    dosage_value=10,
                    dosage_unit="mg",
                    frequency="daily",
                    times_per_day=1,
                    scheduled_times=["08:30"],
                    instructions="Take in the morning; stay hydrated.",
                    indication="Hypertension",
                    prescriber="Dr. Sarah Jenkins",
                ),
                Medication(
                    id="med_levothyroxine",
                    name="Levothyroxine",
                    generic_name="levothyroxine",
                    dosage_value=75,
                    dosage_unit="mcg",
                    frequency="daily fasting",
                    times_per_day=1,
                    scheduled_times=["06:30"],
                    instructions="Empty stomach with water 30-60 min before breakfast or calcium.",
                    indication="Hypothyroidism",
                    prescriber="Dr. Omar Hassan",
                ),
                Medication(
                    id="med_atorvastatin",
                    name="Atorvastatin",
                    generic_name="atorvastatin",
                    dosage_value=20,
                    dosage_unit="mg",
                    frequency="evening",
                    times_per_day=1,
                    scheduled_times=["20:30"],
                    instructions="Avoid grapefruit juice.",
                    indication="Dyslipidemia",
                    prescriber="Dr. Sarah Jenkins",
                ),
                Medication(
                    id="med_calcium",
                    name="Calcium Carbonate",
                    generic_name="calcium carbonate",
                    dosage_value=500,
                    dosage_unit="mg",
                    frequency="daily",
                    times_per_day=1,
                    scheduled_times=["08:30"],
                    instructions="Take with food; separate 4h from levothyroxine.",
                    indication="Bone health",
                    prescriber="Dr. Omar Hassan",
                ),
            ],
        )
        self.patients[default_patient.patient_id] = default_patient
        self.chat_history[default_patient.patient_id] = []

    def get_patient(self, patient_id: str) -> PatientRecord:
        with self._lock:
            if patient_id not in self.patients:
                raise HTTPException(status_code=404, detail=f"Patient '{patient_id}' not found.")
            return self.patients[patient_id].model_copy(deep=True)

    def save_state(self, state: AgentState) -> None:
        with self._lock:
            self.last_state[state.patient.patient_id] = state
            self.traces.extend(state.trace_events)
            limit = settings.orchestration.trace_history_limit
            if len(self.traces) > limit:
                self.traces = self.traces[-limit:]

    def add_chat(self, patient_id: str, msg: ChatMessage) -> None:
        with self._lock:
            self.chat_history.setdefault(patient_id, []).append(msg)

    def add_medication(self, patient_id: str, med: Medication) -> PatientRecord:
        with self._lock:
            pt = self.get_patient(patient_id)
            if len(pt.medications) >= settings.safety.max_single_patient_medications:
                raise HTTPException(status_code=400, detail="Maximum medication limit reached.")
            pt.medications.append(med)
            pt.updated_at = utc_now_iso()
            self.patients[patient_id] = pt
            return pt

    def log_dose(self, req: LogDoseRequest) -> MedicationLogEntry:
        with self._lock:
            state = self.last_state.get(req.patient_id)
            med_name = "Medication"
            dosage_label = ""
            if state:
                for dose in state.schedule:
                    if dose.id == req.dose_id:
                        dose.status = req.action
                        dose.taken_at = utc_now_iso() if req.action == DoseStatus.TAKEN else dose.taken_at
                        med_name = dose.medication_name
                        dosage_label = dose.dosage_label
                        break
            entry = MedicationLogEntry(
                patient_id=req.patient_id,
                dose_id=req.dose_id,
                medication_name=med_name,
                dosage_label=dosage_label,
                action=req.action,
                note=req.note,
            )
            self.dose_logs.insert(0, entry)
            return entry


store = LongitudinalStateStore()
orchestrator = OrchestratorAgent()


@app.get("/api/health")
async def health_check() -> Dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "external_llm_enabled": settings.use_external_llm,
    }


@app.get("/api/patient/{patient_id}")
async def get_patient(patient_id: str) -> PatientRecord:
    return store.get_patient(patient_id)


@app.post("/api/medications/{patient_id}")
async def add_medication(patient_id: str, med: Medication) -> PatientRecord:
    return store.add_medication(patient_id, med)


@app.post("/api/analyze")
async def analyze_medications(req: AnalyzeRequest) -> AgentState:
    patient = store.get_patient(req.patient_id)
    if req.target_timezone:
        patient.timezone = req.target_timezone
    if req.proposed_medications:
        patient.medications.extend(req.proposed_medications)
    state = await orchestrator.run_workflow(
        patient=patient,
        query=req.query,
        prescription_text=req.prescription_text,
    )
    store.save_state(state)
    return state


@app.post("/api/stream/analyze")
async def stream_analyze(req: AnalyzeRequest) -> StreamingResponse:
    patient = store.get_patient(req.patient_id)
    if req.target_timezone:
        patient.timezone = req.target_timezone
    if req.proposed_medications:
        patient.medications.extend(req.proposed_medications)

    async def event_generator() -> AsyncIterator[str]:
        async for event, final_state in orchestrator.stream_workflow(
            patient=patient,
            query=req.query,
            prescription_text=req.prescription_text,
        ):
            if event is not None:
                yield f"event: trace\ndata: {event.model_dump_json()}\n\n"
            if final_state is not None:
                store.save_state(final_state)
                yield f"event: complete\ndata: {final_state.model_dump_json()}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


@app.post("/api/prescription/ocr")
async def ocr_prescription(req: OCRRequest) -> Dict:
    if not req.raw_text:
        raise HTTPException(
            status_code=400,
            detail="Provide raw_text (or connect an OCR vision provider for image_base64).",
        )
    ocr = parse_prescription_text(req.raw_text)
    result: Dict = {"ocr": ocr.model_dump()}
    if req.auto_audit and ocr.extracted_medications:
        patient = store.get_patient(req.patient_id)
        state = await orchestrator.run_workflow(
            patient=patient,
            query="Audit newly parsed prescription medications against active profile.",
            prescription_text=req.raw_text,
        )
        store.save_state(state)
        result["audit"] = state.model_dump()
    return result


@app.post("/api/schedule/shift-timezone")
async def shift_timezone(req: ScheduleShiftRequest) -> Dict:
    patient = store.get_patient(req.patient_id)
    state = store.last_state.get(req.patient_id)
    if not state:
        state = await orchestrator.run_workflow(patient, "Build initial schedule.")
        store.save_state(state)
    return compute_timezone_shift(
        state.schedule, req.offset_delta_hours, req.to_timezone
    )


@app.post("/api/schedule/missed-dose")
async def missed_dose_policy(req: MissedDoseRequest) -> Dict:
    return resolve_missed_dose(
        req.medication_name, req.scheduled_time, req.hours_late
    )


@app.post("/api/chat")
async def chat_with_swarm(req: AnalyzeRequest) -> Dict:
    patient = store.get_patient(req.patient_id)
    user_msg = ChatMessage(role="user", content=req.query)
    store.add_chat(req.patient_id, user_msg)

    state = await orchestrator.run_workflow(
        patient=patient,
        query=req.query,
        prescription_text=req.prescription_text,
    )
    store.save_state(state)

    assistant_msg = ChatMessage(
        role="assistant",
        content=state.guardrail_verdict.sanitized_guidance or state.care_guidance,
        trace_id=state.trace_id,
        risk_band=state.risk_radar.risk_band,
        human_escalation_required=state.guardrail_verdict.human_escalation_required,
        fallback_used=any(e.fallback_used for e in state.trace_events),
    )
    store.add_chat(req.patient_id, assistant_msg)
    return {
        "message": assistant_msg.model_dump(),
        "state": state.model_dump(),
        "history": [m.model_dump() for m in store.chat_history.get(req.patient_id, [])],
    }


@app.post("/api/logs")
async def log_medication_action(req: LogDoseRequest) -> MedicationLogEntry:
    return store.log_dose(req)


@app.get("/api/logs")
async def get_logs() -> List[MedicationLogEntry]:
    return store.dose_logs[:100]


@app.get("/api/traces")
async def get_traces() -> List[AgentTraceEvent]:
    return store.traces[-100:]


@app.get("/", response_class=HTMLResponse)
async def serve_dashboard() -> HTMLResponse:
    index_path = Path("index.html")
    if index_path.exists():
        return HTMLResponse(index_path.read_text(encoding="utf-8"))
    return HTMLResponse("<h1>PilloraCare API is running</h1><p>Visit /docs for OpenAPI.</p>")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host=settings.host, port=settings.port, reload=True)
