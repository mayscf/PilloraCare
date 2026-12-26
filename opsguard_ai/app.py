"""
OpsGuard AI — FastAPI Service & Diagnostic Web UI Server.

Endpoints:
  POST /api/incidents/analyze   — Run full 5-agent autonomous workflow
  GET  /api/incidents           — List recent persisted incidents
  GET  /api/incidents/{req_id}  — Retrieve persisted incident state & result
  GET  /api/traces/{req_id}     — Inspect & export full Execution Trace JSON
  GET  /health                  — Deployment readiness/health check
  GET  /                        — Minimal diagnostic Web UI
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import AsyncIterator, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from agents import OpsGuardOrchestrator
from config import get_settings
from memory import IncidentMemoryStore
from models import IncidentInput, IncidentState, TraceHop


class ChatStreamRequest(BaseModel):
    session_id: Optional[str] = None
    message: str = Field(min_length=1, max_length=8000)
    proposed_command: Optional[str] = None
    simulate_tool_failure: bool = False
    fault_target_tool: str = "query_logs"


class DecisionRequest(BaseModel):
    request_id: str
    decision: str = Field(pattern="^(approve|reject)$")
    note: str = ""

settings = get_settings()
memory = IncidentMemoryStore(settings.db_path)
orchestrator = OpsGuardOrchestrator(memory)

app = FastAPI(
    title=settings.app_name,
    description=settings.app_description,
    version=settings.app_version,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> Dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "live_llm_enabled": settings.use_live_llm,
    }


@app.post("/api/incidents/analyze", response_model=IncidentState)
async def analyze_incident(payload: IncidentInput) -> IncidentState:
    return await orchestrator.analyze(payload)


@app.get("/api/incidents")
async def list_incidents(limit: int = 20) -> List[Dict]:
    return memory.list_recent_incidents(limit=max(1, min(100, limit)))


@app.get("/api/incidents/{request_id}", response_model=IncidentState)
async def get_incident(request_id: str) -> IncidentState:
    state = memory.get_incident(request_id)
    if not state:
        raise HTTPException(status_code=404, detail=f"Incident '{request_id}' not found.")
    return state


@app.get("/api/traces/{request_id}")
async def get_traces(request_id: str) -> JSONResponse:
    state = memory.get_incident(request_id)
    if not state:
        raise HTTPException(status_code=404, detail=f"Trace '{request_id}' not found.")
    hops: List[TraceHop] = memory.get_traces(request_id)
    return JSONResponse(
        content={
            "request_id": state.request_id,
            "idempotency_key": state.idempotency_key,
            "service": state.service,
            "severity": state.severity.value,
            "guardrail_verdict": state.guardrail_report.verdict.value,
            "total_latency_ms": state.total_latency_ms,
            "hops": [h.model_dump() for h in hops],
        }
    )


@app.post("/api/chat/stream")
async def chat_stream(req: ChatStreamRequest) -> StreamingResponse:
    async def event_gen() -> AsyncIterator[str]:
        async for event_name, data in orchestrator.stream_chat(
            session_id=req.session_id,
            message=req.message,
            simulate_tool_failure=req.simulate_tool_failure,
            fault_target_tool=req.fault_target_tool,
            proposed_command=req.proposed_command,
        ):
            yield f"event: {event_name}\ndata: {json.dumps(data)}\n\n"

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


@app.get("/api/chat/sessions")
async def list_chat_sessions(limit: int = 30) -> List[Dict]:
    return memory.list_chat_sessions(limit=max(1, min(100, limit)))


@app.get("/api/chat/sessions/{session_id}")
async def get_chat_session(session_id: str) -> Dict:
    return {
        "session_id": session_id,
        "active_request_id": memory.get_session_active_request_id(session_id),
        "messages": memory.get_chat_messages(session_id),
    }


@app.post("/api/chat/sessions/{session_id}/decision")
async def record_decision(session_id: str, req: DecisionRequest) -> Dict:
    label = "APPROVED" if req.decision == "approve" else "REJECTED"
    msg = memory.add_chat_message(
        session_id,
        "system",
        f"Operator {label} remediation for `{req.request_id}`.{(' ' + req.note) if req.note else ''}",
        request_id=req.request_id,
    )
    return {"status": "recorded", "decision": req.decision, "message": msg}


@app.get("/", response_class=HTMLResponse)
async def serve_ui() -> HTMLResponse:
    html_path = Path(__file__).parent / "static" / "index.html"
    if html_path.exists():
        return HTMLResponse(html_path.read_text(encoding="utf-8"))
    return HTMLResponse("<h1>OpsGuard AI</h1><p>Open /docs for OpenAPI schema.</p>")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host=settings.host, port=settings.port, reload=True)
