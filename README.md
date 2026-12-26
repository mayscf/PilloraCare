# PilloraCare — Autonomous Multi-Agent Medication Safety & Adherence System

PilloraCare is an enterprise-grade, fault-tolerant multi-agent medication safety and chronotherapy platform engineered for the **Zyrelyx Global AI Hackathon**. It combines deterministic clinical pharmacology verification with autonomous multi-agent reasoning, real-time Server-Sent Events (SSE) execution tracing, and strict Watchdog safety guardrails.

---

## Architecture Overview

```
                         ┌─────────────────────────────────────┐
                         │     Patient / Clinician Dashboard   │
                         │  (Live Trace · Radar · Schedule ·   │
                         │     OCR Scanner · Care Assistant)   │
                         └──────────────────┬──────────────────┘
                                            │ REST / SSE Stream
                         ┌──────────────────▼──────────────────┐
                         │      1. Orchestrator Agent          │
                         │  Intent Router · Rate Limiter       │
                         │  Retry/Backoff · Circuit Breaker    │
                         └────┬──────────┬──────────┬──────────┘
                              │          │          │
        ┌─────────────────────▼─┐  ┌─────▼────────┐ │
        │  Optical Rx Parser    │  │ 2. Clinical  │ │
        │  (OCR Entity Linker)  │  │ Interaction  │ │
        └───────────────────────┘  │ Safety Agent │ │
                                   │ RxNorm · DDI │ │
                                   │ Food · Renal │ │
                                   └─────┬────────┘ │
                                         │          │
                                   ┌─────▼────────┐ │
                                   │ 3. Chrono-   │ │
                                   │ Adherence &  │◄┘
                                   │ Scheduler    │
                                   │ Spacing Fix  │
                                   │ TZ Shift     │
                                   └─────┬────────┘
                                         │
                                   ┌─────▼────────┐
                                   │ 4. Patient-  │
                                   │ Facing Care  │
                                   │ Agent (LLM / │
                                   │ Safe Fallback)
                                   └─────┬────────┘
                                         │
                                   ┌─────▼────────┐
                                   │ 5. Watchdog  │
                                   │ & Guardrail  │
                                   │ Dosage Caps  │
                                   │ Escalation   │
                                   └──────────────┘
```

---

## Deliverable Modules

| File | Responsibility |
| :--- | :--- |
| `config.py` | Environment settings, safety thresholds, daily dosage ceilings, retry/timeout/rate-limit policies, circuit-breaker config, and risk bands. |
| `models.py` | Pydantic v2 schemas for `PatientRecord`, `Medication`, `RxNormEntry`, `DrugInteraction`, `FoodInteraction`, `RiskRadarScores`, `ScheduleDose`, `AgentTraceEvent`, `GuardrailVerdict`, and `AgentState`. |
| `tools.py` | Verifiable clinical tools: RxNorm/FDA drug database simulator, pairwise DDI + food-drug + renal/allergy checker, optical prescription OCR parser, chronotherapy scheduler, spacing conflict resolver, timezone shifter, and missed-dose policy engine. |
| `agents.py` | AsyncIO state-machine orchestration of all 5 agents with explicit retries, exponential backoff, timeouts, sliding-window rate limiting, circuit breaker, and SSE trace streaming. |
| `app.py` | FastAPI backend with thread-safe longitudinal memory store, REST API, and `/api/stream/analyze` SSE streaming endpoint. |
| `requirements.txt` | Pinned Python 3.11+ dependencies. |

*(In addition, this workspace ships a live running TypeScript + Express + React web console mirroring the exact 5-agent architecture with real-time SSE streaming and `@google/genai` server-side integration on port 3000.)*

---

## Running the Python FastAPI Backend

```bash
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Optional: enable live Gemini synthesis inside EmpatheticCareAgent
export GEMINI_API_KEY="your_api_key_here"

uvicorn app:app --host 0.0.0.0 --port 8000 --reload
```

Interactive OpenAPI docs are available at `http://localhost:8000/docs`.

---

## Verification & cURL Test Suite

### 1. Health check
```bash
curl -s http://localhost:8000/api/health | jq
```

### 2. Run a full multi-agent safety audit (blocking JSON)
```bash
curl -s -X POST http://localhost:8000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "patient_id": "pt_layla_001",
    "query": "Can I take ibuprofen for knee pain along with my current prescriptions?"
  }' | jq '.risk_radar, .guardrail_verdict'
```

### 3. Stream live multi-agent execution traces (SSE)
```bash
curl -N -X POST http://localhost:8000/api/stream/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "patient_id": "pt_layla_001",
    "query": "Audit prescription update",
    "prescription_text": "Warfarin 5mg daily\nIbuprofen 400mg twice daily\nCalcium Carbonate 500mg morning"
  }'
```

### 4. Test chronotherapy timezone shift
```bash
curl -s -X POST http://localhost:8000/api/schedule/shift-timezone \
  -H "Content-Type: application/json" \
  -d '{
    "patient_id": "pt_layla_001",
    "from_timezone": "UTC",
    "to_timezone": "America/New_York",
    "offset_delta_hours": -5
  }' | jq
```

### 5. Test missed-dose safety policy
```bash
curl -s -X POST http://localhost:8000/api/schedule/missed-dose \
  -H "Content-Type: application/json" \
  -d '{
    "patient_id": "pt_layla_001",
    "medication_name": "Warfarin",
    "scheduled_time": "20:30",
    "hours_late": 15
  }' | jq
```

---

## Hackathon Evaluation Criteria Mapping

- **Autonomous Execution**: Orchestrator dynamically classifies intent, conditionally invokes Optical Rx Parser, chains 4 downstream agents, and emits structured `AgentTraceEvent` records.
- **Resilient Tooling**: Every tool output is Pydantic-validated; RxNorm normalization, CYP450 DDI matrices, and spacing resolvers produce verifiable structured JSON.
- **State & Memory Management**: Unified `AgentState` graph plus thread-safe `LongitudinalStateStore` retaining patient records, chat traces, and intake logs.
- **Fault Tolerance**: Token-bucket rate limiter, exponential backoff retries, `asyncio.wait_for` per-agent timeouts, circuit breaker, and transparent deterministic fallback when external LLM APIs are unavailable.
- **Verifiable Safety Guardrails**: `WatchdogGuardrailAgent` enforces hard daily mg ceilings, blocks dangerous phrasing (such as advising double-dosing), checks claim grounding, and mandates human-in-the-loop escalation for major/contraindicated risks.
