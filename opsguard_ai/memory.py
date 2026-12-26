"""
OpsGuard AI — Durable SQLite Longitudinal Memory & Incident State Store.

Persists:
  - Full incident states (keyed by request_id and idempotency_key)
  - Execution traces (exportable JSON array of TraceHop records)
  - Historical incident signatures for similarity-based memory recall
"""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from typing import Dict, List, Optional, Set
from uuid import uuid4

from models import IncidentState, MemoryMatch, TraceHop


def _tokenize(text: str) -> Set[str]:
    stop = {"the", "and", "for", "with", "from", "into", "this", "that", "was", "are", "service", "error"}
    tokens = {
        tok.strip(".,:;()[]{}\"'`!?").lower()
        for tok in text.replace("-", " ").replace("_", " ").split()
    }
    return {t for t in tokens if len(t) >= 3 and t not in stop}


class IncidentMemoryStore:
    """Thread-safe SQLite store supporting idempotent replay and historical similarity lookup."""

    def __init__(self, db_path: str = "opsguard_state.db") -> None:
        self.db_path = db_path
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()
        self._seed_historical_incidents()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS incidents (
                    request_id TEXT PRIMARY KEY,
                    idempotency_key TEXT UNIQUE NOT NULL,
                    service TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    category TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    state_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS trace_hops (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    request_id TEXT NOT NULL,
                    hop_index INTEGER NOT NULL,
                    hop_json TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS knowledge_base (
                    id TEXT PRIMARY KEY,
                    service TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    category TEXT NOT NULL,
                    root_cause_summary TEXT NOT NULL,
                    resolution_summary TEXT NOT NULL,
                    keywords TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_sessions (
                    session_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    active_request_id TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    request_id TEXT,
                    trace_json TEXT,
                    created_at TEXT NOT NULL
                )
                """
            )
            self._conn.commit()

    def _seed_historical_incidents(self) -> None:
        seeds = [
            (
                "hist_memleak_01",
                "checkout-api",
                "SEV-2",
                "memory_leak",
                "Unbounded in-memory promo cache retained request objects after v2.14.0 release.",
                "Rolled back checkout-api to v2.13.8 and capped LRU cache size to 25MB.",
                "oom memory leak heap gc checkout-api 503 latency spike",
            ),
            (
                "hist_deploy_02",
                "payments-gateway",
                "SEV-1",
                "bad_deployment",
                "Canary config v4.9.1 introduced malformed webhook signature header causing 100% 502 errors.",
                "Executed progressive rollback to v4.9.0 and verified error rate dropped below 0.1%.",
                "deploy rollback 502 payments-gateway bad release webhook crash",
            ),
            (
                "hist_dbpool_03",
                "orders-service",
                "SEV-1",
                "db_exhaustion",
                "Missing connection release in retry middleware exhausted PostgreSQL pool (200/200 active).",
                "Enabled connection leak timeout, added PgBouncer queueing, and throttled non-critical batch jobs.",
                "postgres db connection pool exhausted timeout orders-service psycopg deadlock",
            ),
            (
                "hist_ratelimit_04",
                "auth-service",
                "SEV-2",
                "rate_limit_storm",
                "Bot credential stuffing saturated token-verify workers and spiked p99 latency above 4.2s.",
                "Activated per-IP edge rate-limit rule (60 req/min) and auto-scaled stateless pods.",
                "auth-service 429 spike latency cpu saturation rate limit",
            ),
        ]
        with self._lock:
            cur = self._conn.cursor()
            cur.executemany(
                """
                INSERT OR IGNORE INTO knowledge_base
                (id, service, severity, category, root_cause_summary, resolution_summary, keywords)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                seeds,
            )
            self._conn.commit()

    def get_by_idempotency_key(self, idempotency_key: str) -> Optional[IncidentState]:
        with self._lock:
            row = self._conn.execute(
                "SELECT state_json FROM incidents WHERE idempotency_key = ?",
                (idempotency_key,),
            ).fetchone()
            if not row:
                return None
            state = IncidentState.model_validate_json(row["state_json"])
            state.from_idempotency_cache = True
            return state

    def get_incident(self, request_id: str) -> Optional[IncidentState]:
        with self._lock:
            row = self._conn.execute(
                "SELECT state_json FROM incidents WHERE request_id = ?",
                (request_id,),
            ).fetchone()
            if not row:
                return None
            return IncidentState.model_validate_json(row["state_json"])

    def get_traces(self, request_id: str) -> List[TraceHop]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT hop_json FROM trace_hops WHERE request_id = ? ORDER BY hop_index ASC",
                (request_id,),
            ).fetchall()
            return [TraceHop.model_validate_json(r["hop_json"]) for r in rows]

    def list_recent_incidents(self, limit: int = 20) -> List[Dict]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT request_id, idempotency_key, service, severity, category, summary, created_at
                FROM incidents ORDER BY created_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]

    def save_incident(self, state: IncidentState) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.execute(
                """
                INSERT OR REPLACE INTO incidents
                (request_id, idempotency_key, service, severity, category, summary, state_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    state.request_id,
                    state.idempotency_key,
                    state.service,
                    state.severity.value,
                    state.incident_category,
                    state.executive_summary,
                    state.model_dump_json(),
                    state.created_at,
                ),
            )
            cur.execute("DELETE FROM trace_hops WHERE request_id = ?", (state.request_id,))
            cur.executemany(
                "INSERT INTO trace_hops (request_id, hop_index, hop_json) VALUES (?, ?, ?)",
                [(state.request_id, hop.hop_index, hop.model_dump_json()) for hop in state.trace],
            )
            # Record resolved incident summary back into longitudinal memory
            if state.hypotheses:
                top = state.hypotheses[0]
                resolution = (
                    state.remediation_steps[0].action
                    if state.remediation_steps
                    else "Escalated for human triage."
                )
                kw = f"{state.service} {state.incident_category} {top.title} {state.raw_input.alert_text or ''}"
                cur.execute(
                    """
                    INSERT OR REPLACE INTO knowledge_base
                    (id, service, severity, category, root_cause_summary, resolution_summary, keywords)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        state.request_id,
                        state.service,
                        state.severity.value,
                        state.incident_category,
                        top.title,
                        resolution,
                        kw[:500],
                    ),
                )
            self._conn.commit()

    def search_similar(self, service: str, category: str, alert_text: str, limit: int = 3) -> List[MemoryMatch]:
        query_tokens = _tokenize(f"{service} {category} {alert_text}")
        with self._lock:
            rows = self._conn.execute("SELECT * FROM knowledge_base").fetchall()

        matches: List[MemoryMatch] = []
        for row in rows:
            row_tokens = _tokenize(f"{row['service']} {row['category']} {row['keywords']}")
            if not query_tokens or not row_tokens:
                continue
            overlap = len(query_tokens & row_tokens)
            score = overlap / max(1, len(query_tokens | row_tokens))
            if row["service"] == service:
                score += 0.28
            if row["category"] == category:
                score += 0.25
            score = min(0.99, round(score, 2))
            if score >= 0.2:
                matches.append(
                    MemoryMatch(
                        request_id=row["id"],
                        service=row["service"],
                        severity=row["severity"],
                        root_cause_summary=row["root_cause_summary"],
                        resolution_summary=row["resolution_summary"],
                        similarity_score=score,
                    )
                )

        matches.sort(key=lambda m: m.similarity_score, reverse=True)
        return matches[:limit]

    # ── Multi-Turn Chat Session Memory ───────────────────────────────────────

    def ensure_chat_session(self, session_id: Optional[str] = None, title: str = "New Incident Chat") -> str:
        now = datetime.now(timezone.utc).isoformat()
        sid = session_id or f"sess_{uuid4().hex[:10]}"
        with self._lock:
            row = self._conn.execute(
                "SELECT session_id FROM chat_sessions WHERE session_id = ?", (sid,)
            ).fetchone()
            if not row:
                self._conn.execute(
                    """
                    INSERT INTO chat_sessions (session_id, title, active_request_id, created_at, updated_at)
                    VALUES (?, ?, NULL, ?, ?)
                    """,
                    (sid, title[:80], now, now),
                )
                self._conn.commit()
        return sid

    def update_session_context(self, session_id: str, active_request_id: str, title: Optional[str] = None) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._lock:
            if title:
                self._conn.execute(
                    "UPDATE chat_sessions SET active_request_id = ?, title = ?, updated_at = ? WHERE session_id = ?",
                    (active_request_id, title[:80], now, session_id),
                )
            else:
                self._conn.execute(
                    "UPDATE chat_sessions SET active_request_id = ?, updated_at = ? WHERE session_id = ?",
                    (active_request_id, now, session_id),
                )
            self._conn.commit()

    def get_session_active_request_id(self, session_id: str) -> Optional[str]:
        with self._lock:
            row = self._conn.execute(
                "SELECT active_request_id FROM chat_sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            return row["active_request_id"] if row else None

    def add_chat_message(
        self,
        session_id: str,
        role: str,
        content: str,
        request_id: Optional[str] = None,
        trace_hops: Optional[List[Dict]] = None,
    ) -> Dict:
        now = datetime.now(timezone.utc).isoformat()
        msg_id = f"msg_{uuid4().hex[:8]}"
        trace_json = json.dumps(trace_hops) if trace_hops is not None else None
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO chat_messages (id, session_id, role, content, request_id, trace_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (msg_id, session_id, role, content, request_id, trace_json, now),
            )
            self._conn.execute(
                "UPDATE chat_sessions SET updated_at = ? WHERE session_id = ?",
                (now, session_id),
            )
            self._conn.commit()
        return {
            "id": msg_id,
            "session_id": session_id,
            "role": role,
            "content": content,
            "request_id": request_id,
            "trace_hops": trace_hops or [],
            "created_at": now,
        }

    def get_chat_messages(self, session_id: str) -> List[Dict]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            ).fetchall()
        out: List[Dict] = []
        for r in rows:
            out.append(
                {
                    "id": r["id"],
                    "session_id": r["session_id"],
                    "role": r["role"],
                    "content": r["content"],
                    "request_id": r["request_id"],
                    "trace_hops": json.loads(r["trace_json"]) if r["trace_json"] else [],
                    "created_at": r["created_at"],
                }
            )
        return out

    def list_chat_sessions(self, limit: int = 30) -> List[Dict]:
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT session_id, title, active_request_id, created_at, updated_at
                FROM chat_sessions ORDER BY updated_at DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
