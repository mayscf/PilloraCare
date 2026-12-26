import crypto from 'crypto';
import { OPSGUARD_RESILIENCE } from './config.ts';
import type {
  DeploymentRecord,
  LogFinding,
  RemediationStep,
  ServiceHealthSnapshot,
} from './models.ts';

export function computeInputHash(payload: unknown): string {
  const raw = JSON.stringify(payload ?? null);
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;

  allow(): boolean {
    if (this.openedAt === null) return true;
    if (Date.now() - this.openedAt >= OPSGUARD_RESILIENCE.circuitBreakerResetMs) {
      this.failures = 0;
      this.openedAt = null;
      return true;
    }
    return false;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= OPSGUARD_RESILIENCE.circuitBreakerFailureThreshold) {
      this.openedAt = Date.now();
    }
  }
}

export class ResilientToolRunner {
  private hits: number[] = [];
  private breakers = new Map<string, CircuitBreaker>();

  private getBreaker(name: string): CircuitBreaker {
    let b = this.breakers.get(name);
    if (!b) {
      b = new CircuitBreaker();
      this.breakers.set(name, b);
    }
    return b;
  }

  private acquireRateLimit(): void {
    const now = Date.now();
    this.hits = this.hits.filter((t) => now - t < 60_000);
    if (this.hits.length >= OPSGUARD_RESILIENCE.rateLimitRpm) {
      throw new Error(`Tool rate limit exceeded (${OPSGUARD_RESILIENCE.rateLimitRpm}/min).`);
    }
    this.hits.push(now);
  }

  async call<T>(params: {
    toolName: string;
    fn: () => Promise<T>;
    fallbackFn: () => T;
    simulateFailure?: boolean;
  }): Promise<{
    result: T;
    attempts: number;
    latencyMs: number;
    usedFallback: boolean;
    errorReason?: string;
  }> {
    const { toolName, fn, fallbackFn, simulateFailure = false } = params;
    const t0 = performance.now();
    this.acquireRateLimit();
    const breaker = this.getBreaker(toolName);

    if (!breaker.allow() && !simulateFailure) {
      return {
        result: fallbackFn(),
        attempts: 0,
        latencyMs: Number((performance.now() - t0).toFixed(2)),
        usedFallback: true,
        errorReason: `Circuit breaker open for tool '${toolName}'.`,
      };
    }

    let delay = OPSGUARD_RESILIENCE.retryBaseDelayMs;
    let lastError = '';
    let attempts = 0;

    for (let attempt = 1; attempt <= OPSGUARD_RESILIENCE.maxRetries + 1; attempt++) {
      attempts = attempt;
      try {
        if (simulateFailure) {
          throw new Error(
            `Injected upstream outage on '${toolName}' (HTTP 503 Service Unavailable)`,
          );
        }
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Timeout after ${OPSGUARD_RESILIENCE.toolTimeoutMs}ms`)),
            OPSGUARD_RESILIENCE.toolTimeoutMs,
          ),
        );
        const result = await Promise.race([fn(), timeoutPromise]);
        breaker.recordSuccess();
        return {
          result,
          attempts,
          latencyMs: Number((performance.now() - t0).toFixed(2)),
          usedFallback: false,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        breaker.recordFailure();
        if (attempt <= OPSGUARD_RESILIENCE.maxRetries) {
          await sleep(delay);
          delay *= OPSGUARD_RESILIENCE.retryBackoffMultiplier;
        }
      }
    }

    return {
      result: fallbackFn(),
      attempts,
      latencyMs: Number((performance.now() - t0).toFixed(2)),
      usedFallback: true,
      errorReason: lastError,
    };
  }
}

export async function queryLogs(service: string, category: string): Promise<LogFinding[]> {
  await sleep(18);
  const now = new Date().toISOString();
  if (category === 'memory_leak') {
    return [
      {
        timestamp: now,
        level: 'ERROR',
        service,
        message: 'OutOfMemoryError: heap limit reached (1984MB / 2048MB) in PromoCache.insert',
        anomaly_tag: 'OOM_HEAP_SPIKE',
        count: 47,
      },
      {
        timestamp: now,
        level: 'WARN',
        service,
        message: 'GC pause duration exceeded 1,420ms — worker event loop stalled',
        anomaly_tag: 'GC_PRESSURE',
        count: 19,
      },
    ];
  }
  if (category === 'bad_deployment') {
    return [
      {
        timestamp: now,
        level: 'CRITICAL',
        service,
        message: "KeyError: 'WEBHOOK_SIGNING_SECRET_V2' missing in release config v4.9.1 (502 Bad Gateway)",
        anomaly_tag: 'CONFIG_CRASH_LOOP',
        count: 312,
      },
      {
        timestamp: now,
        level: 'ERROR',
        service,
        message: 'Readiness probe failed 6/6 consecutive checks on canary pods',
        anomaly_tag: 'READINESS_FAILURE',
        count: 18,
      },
    ];
  }
  if (category === 'db_exhaustion') {
    return [
      {
        timestamp: now,
        level: 'CRITICAL',
        service,
        message: 'psycopg2.pool.PoolError: connection pool exhausted (200/200 active, 148 waiting)',
        anomaly_tag: 'DB_POOL_EXHAUSTED',
        count: 209,
      },
      {
        timestamp: now,
        level: 'ERROR',
        service,
        message: "Statement timeout after 30,000ms on SELECT * FROM orders WHERE status='pending'",
        anomaly_tag: 'SLOW_QUERY_LOCK',
        count: 64,
      },
    ];
  }
  return [
    {
      timestamp: now,
      level: 'WARN',
      service,
      message: `Elevated 5xx error rate and tail latency observed on ${service}`,
      anomaly_tag: 'LATENCY_ANOMALY',
      count: 23,
    },
  ];
}

export function queryLogsFallback(service: string): LogFinding[] {
  return [
    {
      timestamp: new Date().toISOString(),
      level: 'WARN',
      service,
      message: 'Primary log backend unreachable; synthesized degraded snapshot from local alert metadata.',
      anomaly_tag: 'DEGRADED_NO_LOG_INDEX',
      count: 1,
    },
  ];
}

export async function getRecentDeployments(
  service: string,
  category: string,
): Promise<DeploymentRecord[]> {
  await sleep(14);
  if (category === 'bad_deployment') {
    return [
      {
        deploy_id: 'dep_v491_bad',
        service,
        version: 'v4.9.1',
        commit_sha: '9f3c21a',
        author: 'ci-release-bot',
        deployed_at: new Date().toISOString(),
        minutes_before_incident: 4,
        diff_summary: 'Migrated webhook verification header to WEBHOOK_SIGNING_SECRET_V2.',
      },
    ];
  }
  if (category === 'memory_leak') {
    return [
      {
        deploy_id: 'dep_v2140_mem',
        service,
        version: 'v2.14.0',
        commit_sha: '4b82e10',
        author: 'platform-team',
        deployed_at: new Date().toISOString(),
        minutes_before_incident: 22,
        diff_summary: 'Enabled unbounded in-memory PromoCache for checkout discount rules.',
      },
    ];
  }
  if (category === 'db_exhaustion') {
    return [
      {
        deploy_id: 'dep_v311_pool',
        service,
        version: 'v3.1.1',
        commit_sha: '7a12f8c',
        author: 'orders-core',
        deployed_at: new Date().toISOString(),
        minutes_before_incident: 16,
        diff_summary: 'Added retry middleware around DB read queries without releasing pool slot in finally.',
      },
    ];
  }
  return [
    {
      deploy_id: 'dep_v105_ok',
      service,
      version: 'v1.0.5',
      commit_sha: '1c4d90e',
      author: 'sre-team',
      deployed_at: new Date().toISOString(),
      minutes_before_incident: 180,
      diff_summary: 'Routine dependency patch (low correlation).',
    },
  ];
}

export async function checkServiceHealth(
  service: string,
  category: string,
): Promise<ServiceHealthSnapshot> {
  await sleep(12);
  if (category === 'memory_leak') {
    return {
      service,
      status: 'degraded',
      cpu_pct: 84.2,
      memory_pct: 96.8,
      error_rate_pct: 14.6,
      p99_latency_ms: 3420,
      db_pool_used: 54,
      db_pool_max: 200,
      dependencies: ['redis-cache', 'orders-service'],
    };
  }
  if (category === 'bad_deployment') {
    return {
      service,
      status: 'critical',
      cpu_pct: 41.5,
      memory_pct: 52.0,
      error_rate_pct: 82.4,
      p99_latency_ms: 5120,
      db_pool_used: 38,
      db_pool_max: 200,
      dependencies: ['stripe-webhook', 'postgres-primary'],
    };
  }
  if (category === 'db_exhaustion') {
    return {
      service,
      status: 'critical',
      cpu_pct: 68.9,
      memory_pct: 71.3,
      error_rate_pct: 63.1,
      p99_latency_ms: 9800,
      db_pool_used: 200,
      db_pool_max: 200,
      dependencies: ['postgres-primary', 'pgbouncer'],
    };
  }
  return {
    service,
    status: 'degraded',
    cpu_pct: 58.0,
    memory_pct: 64.0,
    error_rate_pct: 6.8,
    p99_latency_ms: 1450,
    db_pool_used: 72,
    db_pool_max: 200,
    dependencies: ['api-gateway'],
  };
}

export async function simulateRemediation(
  step: RemediationStep,
  service: string,
): Promise<RemediationStep> {
  await sleep(10);
  const cmd = step.command.toLowerCase();
  const next = { ...step };
  if (cmd.includes('rollback') || cmd.includes('rollout undo')) {
    next.dry_run_status = 'safe_predicted';
    next.dry_run_summary = `Dry-run on ${service}: Canary shift to prior stable revision projects error rate drop below 0.3% within 2–4 min with zero schema loss.`;
  } else if (cmd.includes('rate-limit') || cmd.includes('throttle') || cmd.includes('scale')) {
    next.dry_run_status = 'safe_predicted';
    next.dry_run_summary = `Dry-run on ${service}: Projects 65% drop in queue saturation with zero pod downtime.`;
  } else if (cmd.includes('pool') || cmd.includes('pgbouncer') || cmd.includes('timeout')) {
    next.dry_run_status = 'safe_predicted';
    next.dry_run_summary = `Dry-run on ${service}: Reclaims idle/leaked DB connections safely; projected pool utilization 42% (84/200).`;
  } else {
    next.dry_run_status = 'review_required';
    next.dry_run_summary = `Dry-run on ${service}: Non-standard command requires SRE peer verification before execution.`;
  }
  return next;
}
