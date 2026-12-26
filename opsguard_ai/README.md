# OpsGuard AI — Autonomous Multi-Agent Incident Triage & Remediation System

Built for the **Zyrelyx Global AI Hackathon** (Deadline: December 31, 2026), **OpsGuard AI** coordinates 5 specialized asynchronous agents to triage production alerts, correlate logs and deployments, recall similar historical incidents from SQLite memory, simulate dry-run remediation impact, and enforce deterministic safety guardrails before any action is approved.

---

## Architecture Diagram

```
                        ┌────────────────────────────────────┐
                        │  REST API / Diagnostic Web Console │
                        │  POST /api/incidents/analyze       │
                        │  GET  /api/traces/{request_id}     │
                        └──────────────────┬─────────────────┘
                                           │ request_id + idempotency_key
                        ┌──────────────────▼─────────────────┐
                        │       1. TriageRouterAgent         │
                        │   Severity (SEV-1..4) · Parsing    │
                        │   Idempotency Cache Check          │
                        └──────────────────┬─────────────────┘
                                           │
                        ┌──────────────────▼─────────────────┐
                        │       2. LogForensicsAgent         │
                        │  query_logs · check_service_health │
                        │  Timeout · Retry · CircuitBreaker  │
                        └──────────────────┬─────────────────┘
                                           │
                        ┌──────────────────▼─────────────────┐
                        │         3. RootCauseAgent          │
                        │  get_recent_deployments + SQLite   │
                        │  Longitudinal Memory Recall        │
                        └──────────────────┬─────────────────┘
                                           │
                        ┌──────────────────▼─────────────────┐
                        │     4. RemediationPlannerAgent     │
                        │  Safe Mitigations + Dry-Run Sim    │
                        └──────────────────┬─────────────────┘
                                           │
                        ┌──────────────────▼─────────────────┐
                        │      5. SafetyGuardrailAgent       │
                        │  Blocks DROP/DELETE/Blind Restart  │
                        │  Confidence Gate -> Human Escalate │
                        └──────────────────┬─────────────────┘
                                           │
                        ┌──────────────────▼─────────────────┐
                        │   SQLite State & Trace Store       │
                        │   incidents · trace_hops · kb      │
                        └────────────────────────────────────┘
```

---

## State & Data Flow

1. Incoming alerts arrive as structured JSON or free text at `POST /api/incidents/analyze`.
2. If `idempotency_key` matches a persisted record, the cached `IncidentState` is returned immediately (`from_idempotency_cache: true`).
3. Every agent executes sequentially over the shared Pydantic `IncidentState` graph and appends a verifiable `TraceHop` containing:
   - `request_id`, `idempotency_key`, `hop_index`, `timestamp`
   - `agent_name`, `tool_called`, `input_hash` (SHA-256 prefix)
   - `latency_ms`, `status` (`ok | degraded | fallback | blocked | error`), `attempt`, `provenance`, `guardrail_verdict`
4. Resolved incidents are written back to SQLite `knowledge_base` so future similar incidents automatically match them.

---

## Failure-Mode Handling & Fault Injection

- **Timeout + Exponential Backoff**: Every tool runs inside `ResilientToolRunner` with `tool_timeout_seconds=3.0`, `max_retries=2`, and `2x` backoff delay.
- **Circuit Breaker & Rate Limiter**: Prevents cascade stalls during upstream outages.
- **Controlled Fault Injection**: Set `"simulate_tool_failure": true` (or toggle it in the Web UI) to inject HTTP 503 outages into `query_logs`, `check_service_health`, or `get_recent_deployments`. OpsGuard degrades gracefully, records `status: "fallback"` hops, lowers hypothesis confidence, and escalates to a human operator instead of crashing.
- **Safety Guardrail Watchdog**: Blocks destructive regex patterns (`DROP TABLE`, `TRUNCATE`, `rm -rf /`, `kubectl delete ns prod`, `terraform destroy`) and blind restarts on `SEV-1` incidents.

---

## Simulated vs. Live Boundaries

- **Live / Real**: FastAPI async server, Pydantic v2 validation, SQLite persistent longitudinal memory, idempotency caching, SHA-256 trace hashing, retry/backoff/circuit-breaker wrapper, deterministic safety guardrail enforcement, and 6-scenario automated evaluation harness.
- **Simulated (Reproducible Offline)**: `query_logs`, `get_recent_deployments`, `check_service_health`, and `simulate_remediation` use deterministic incident telemetry fixtures so judges can verify reproducible behavior without live production credentials.

---

## Local Run & Verification

```bash
cd opsguard_ai
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# 1. Run automated 6-scenario evaluation harness
python3 eval_runner.py

# 2. Or run via pytest
pytest eval_runner.py -v

# 3. Start FastAPI service + diagnostic Web UI
uvicorn app:app --host 0.0.0.0 --port 8000 --reload
```

### Quick cURL Verification
```bash
# Health check
curl -s http://localhost:8000/health | jq

# Trigger unsafe command block test
curl -s -X POST http://localhost:8000/api/incidents/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "service": "orders-service",
    "alert_text": "SEV-1 postgres pool exhausted",
    "proposed_command": "DROP TABLE orders;"
  }' | jq '.guardrail_report'

# Export full execution trace JSON
curl -s http://localhost:8000/api/traces/<request_id> | jq
```

---

## Deployment Instructions (Render / Railway / Hugging Face Spaces)

### Render
1. Connect the repository and set **Root Directory** to `opsguard_ai`.
2. Choose **Docker** runtime (uses the included `Dockerfile`) or **Python** runtime with:
   - Build command: `pip install -r requirements.txt`
   - Start command: `uvicorn app:app --host 0.0.0.0 --port $PORT`
3. Add health check path: `/health`.

### Railway
1. Create a new service pointing at `opsguard_ai/`.
2. Railway auto-detects `Dockerfile` and binds `$PORT`.
3. Optional env var: `OPSGUARD_DB_PATH=/tmp/opsguard_state.db`.

### Hugging Face Spaces (Docker SDK)
1. Create a new Space with **SDK: Docker**.
2. Push the contents of `opsguard_ai/` and set `app_port: 8000` in the Space README header.
