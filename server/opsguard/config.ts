export type SeverityLevel = 'SEV-1' | 'SEV-2' | 'SEV-3' | 'SEV-4';

export const OPSGUARD_RESILIENCE = {
  toolTimeoutMs: 3000,
  maxRetries: 2,
  retryBaseDelayMs: 120,
  retryBackoffMultiplier: 2,
  circuitBreakerFailureThreshold: 3,
  circuitBreakerResetMs: 20000,
  rateLimitRpm: 120,
};

export const OPSGUARD_GUARDRAILS = {
  minRootCauseConfidenceAuto: 0.72,
  blockBlindRestartOnSev1: true,
  requireDryRunBeforeApproval: true,
  destructiveCommandPatterns: [
    /\bdrop\s+(database|table|schema)\b/i,
    /\btruncate\s+table\b/i,
    /\bdelete\s+from\s+\w+\s*(;|$)/i,
    /\brm\s+-rf\s+\/\b/i,
    /\bmkfs\./i,
    /\bkubectl\s+delete\s+(namespace|ns)\s+(prod|production)\b/i,
    /\bterraform\s+destroy\b/i,
    /\bflushall\b/i,
    /\balter\s+system\s+reset\b/i,
  ],
};

export const OPSGUARD_CODEBASE_FILES = [
  'config.py',
  'models.py',
  'memory.py',
  'tools.py',
  'agents.py',
  'app.py',
  'static/index.html',
  'eval_runner.py',
  'requirements.txt',
  'Dockerfile',
  'README.md',
] as const;
