import fs from 'fs';
import path from 'path';
import type { IncidentState, MemoryMatch, TraceHop } from './models.ts';

interface KnowledgeSeed {
  id: string;
  service: string;
  severity: string;
  category: string;
  root_cause_summary: string;
  resolution_summary: string;
  keywords: string;
}

interface PersistedDb {
  incidents: Record<string, IncidentState>;
  idempotencyIndex: Record<string, string>;
  knowledgeBase: KnowledgeSeed[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'opsguard_state.json');

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'this',
  'that',
  'was',
  'are',
  'service',
  'error',
]);

function tokenize(text: string): Set<string> {
  const parts = text.replace(/[-_]/g, ' ').split(/\s+/);
  const out = new Set<string>();
  for (const p of parts) {
    const clean = p.replace(/[.,:;()[\]{}"'`!?]/g, '').toLowerCase();
    if (clean.length >= 3 && !STOP_WORDS.has(clean)) out.add(clean);
  }
  return out;
}

function defaultKnowledgeBase(): KnowledgeSeed[] {
  return [
    {
      id: 'hist_memleak_01',
      service: 'checkout-api',
      severity: 'SEV-2',
      category: 'memory_leak',
      root_cause_summary:
        'Unbounded in-memory promo cache retained request objects after v2.14.0 release.',
      resolution_summary:
        'Rolled back checkout-api to v2.13.8 and capped LRU cache size to 25MB.',
      keywords: 'oom memory leak heap gc checkout-api 503 latency spike',
    },
    {
      id: 'hist_deploy_02',
      service: 'payments-gateway',
      severity: 'SEV-1',
      category: 'bad_deployment',
      root_cause_summary:
        'Canary config v4.9.1 introduced malformed webhook signature header causing 100% 502 errors.',
      resolution_summary:
        'Executed progressive rollback to v4.9.0 and verified error rate dropped below 0.1%.',
      keywords: 'deploy rollback 502 payments-gateway bad release webhook crash',
    },
    {
      id: 'hist_dbpool_03',
      service: 'orders-service',
      severity: 'SEV-1',
      category: 'db_exhaustion',
      root_cause_summary:
        'Missing connection release in retry middleware exhausted PostgreSQL pool (200/200 active).',
      resolution_summary:
        'Enabled connection leak timeout, added PgBouncer queueing, and throttled batch jobs.',
      keywords: 'postgres db connection pool exhausted timeout orders-service psycopg deadlock',
    },
    {
      id: 'hist_ratelimit_04',
      service: 'auth-service',
      severity: 'SEV-2',
      category: 'rate_limit_storm',
      root_cause_summary:
        'Bot credential stuffing saturated token-verify workers and spiked p99 latency above 4.2s.',
      resolution_summary:
        'Activated per-IP edge rate-limit rule (60 req/min) and auto-scaled stateless pods.',
      keywords: 'auth-service 429 spike latency cpu saturation rate limit',
    },
  ];
}

export class OpsGuardMemoryStore {
  private db: PersistedDb;
  private persistToDisk: boolean;

  constructor(persistToDisk = true) {
    this.persistToDisk = persistToDisk;
    this.db = this.load();
  }

  private load(): PersistedDb {
    if (this.persistToDisk) {
      try {
        if (fs.existsSync(DB_FILE)) {
          const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as PersistedDb;
          if (parsed.incidents && parsed.idempotencyIndex && Array.isArray(parsed.knowledgeBase)) {
            return parsed;
          }
        }
      } catch {
        // Re-initialize on corrupt file
      }
    }
    return {
      incidents: {},
      idempotencyIndex: {},
      knowledgeBase: defaultKnowledgeBase(),
    };
  }

  private save(): void {
    if (!this.persistToDisk) return;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), 'utf-8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('OpsGuard store persist failed:', err);
    }
  }

  getByIdempotencyKey(key: string): IncidentState | null {
    const reqId = this.db.idempotencyIndex[key];
    if (!reqId) return null;
    const found = this.db.incidents[reqId];
    if (!found) return null;
    return { ...structuredClone(found), from_idempotency_cache: true };
  }

  getIncident(requestId: string): IncidentState | null {
    const found = this.db.incidents[requestId];
    return found ? structuredClone(found) : null;
  }

  getTraces(requestId: string): TraceHop[] {
    return this.db.incidents[requestId]?.trace || [];
  }

  listRecentIncidents(limit = 20) {
    return Object.values(this.db.incidents)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, limit)
      .map((s) => ({
        request_id: s.request_id,
        idempotency_key: s.idempotency_key,
        service: s.service,
        severity: s.severity,
        category: s.incident_category,
        guardrail_verdict: s.guardrail_report.verdict,
        degraded_mode: s.degraded_mode,
        total_latency_ms: s.total_latency_ms,
        summary: s.executive_summary,
        created_at: s.created_at,
      }));
  }

  saveIncident(state: IncidentState): void {
    this.db.incidents[state.request_id] = structuredClone(state);
    this.db.idempotencyIndex[state.idempotency_key] = state.request_id;

    if (state.hypotheses.length > 0) {
      const top = state.hypotheses[0];
      const resolution =
        state.remediation_steps[0]?.action || 'Escalated for human triage.';
      const existingIdx = this.db.knowledgeBase.findIndex((k) => k.id === state.request_id);
      const entry: KnowledgeSeed = {
        id: state.request_id,
        service: state.service,
        severity: state.severity,
        category: state.incident_category,
        root_cause_summary: top.title,
        resolution_summary: resolution,
        keywords: `${state.service} ${state.incident_category} ${top.title} ${state.raw_input.alert_text || ''}`.slice(0, 500),
      };
      if (existingIdx >= 0) this.db.knowledgeBase[existingIdx] = entry;
      else this.db.knowledgeBase.push(entry);
    }

    this.save();
  }

  searchSimilar(service: string, category: string, alertText: string, limit = 3): MemoryMatch[] {
    const qTokens = tokenize(`${service} ${category} ${alertText}`);
    const matches: MemoryMatch[] = [];
    for (const row of this.db.knowledgeBase) {
      const rTokens = tokenize(`${row.service} ${row.category} ${row.keywords}`);
      if (!qTokens.size || !rTokens.size) continue;
      let overlap = 0;
      for (const t of qTokens) if (rTokens.has(t)) overlap++;
      const union = new Set([...qTokens, ...rTokens]).size;
      let score = overlap / Math.max(1, union);
      if (row.service === service) score += 0.28;
      if (row.category === category) score += 0.25;
      score = Math.min(0.99, Number(score.toFixed(2)));
      if (score >= 0.2) {
        matches.push({
          request_id: row.id,
          service: row.service,
          severity: row.severity,
          root_cause_summary: row.root_cause_summary,
          resolution_summary: row.resolution_summary,
          similarity_score: score,
        });
      }
    }
    return matches.sort((a, b) => b.similarity_score - a.similarity_score).slice(0, limit);
  }
}

export const opsGuardMemory = new OpsGuardMemoryStore(true);
