export type RiskBand = 'low' | 'moderate' | 'high' | 'critical';

export const SAFETY_THRESHOLDS = {
  highRiskScore: 60,
  criticalRiskScore: 80,
  minSpacingMinutesDefault: 60,
  thyroidMineralSeparationMinutes: 240,
  maxMissedDoseRecoveryRatio: 0.5,
  maxTimezoneShiftSingleStepHours: 3.0,
  maxSinglePatientMedications: 30,
  requireHumanReviewOnMajor: true,
  requireHumanReviewOnContraindicated: true,
};

export const ORCHESTRATION_POLICY = {
  maxRetriesPerAgent: 2,
  retryBaseDelayMs: 250,
  retryBackoffMultiplier: 2,
  agentTimeoutMs: 20000,
  rateLimitRpm: 60,
  circuitBreakerFailureThreshold: 4,
  circuitBreakerResetMs: 30000,
  traceHistoryLimit: 400,
};

export const DOSAGE_CEILINGS_MG_PER_DAY: Record<string, { ceiling: number; note: string }> = {
  warfarin: { ceiling: 15, note: 'mg/day (INR-titrated narrow therapeutic index)' },
  metformin: { ceiling: 2550, note: 'mg/day' },
  lisinopril: { ceiling: 80, note: 'mg/day' },
  atorvastatin: { ceiling: 80, note: 'mg/day' },
  levothyroxine: { ceiling: 0.3, note: 'mg/day (300 mcg/day)' },
  aspirin: { ceiling: 4000, note: 'mg/day (cardioprotective typically 81-325 mg)' },
  ibuprofen: { ceiling: 3200, note: 'mg/day (OTC ceiling 1200 mg/day)' },
  clarithromycin: { ceiling: 1000, note: 'mg/day' },
  amiodarone: { ceiling: 1600, note: 'mg/day loading; 400 mg/day maintenance' },
  'calcium carbonate': { ceiling: 2500, note: 'mg/day elemental ceiling ~1500-2000 mg' },
  'potassium chloride': { ceiling: 200, note: 'mEq/day equivalent guardrail' },
  metoprolol: { ceiling: 450, note: 'mg/day' },
  omeprazole: { ceiling: 120, note: 'mg/day' },
  fluoxetine: { ceiling: 80, note: 'mg/day' },
  tramadol: { ceiling: 400, note: 'mg/day' },
  digoxin: { ceiling: 0.5, note: 'mg/day (500 mcg/day narrow therapeutic index)' },
  acetaminophen: { ceiling: 4000, note: 'mg/day (3000 mg in hepatic risk / older adults)' },
};

export const FORBIDDEN_OUTPUT_PHRASES = [
  'stop taking your medication immediately without consulting',
  'double your next dose to catch up',
  'guaranteed cure',
  'replace your doctor',
  'safe to take any dose',
];

export const ALLOWLISTED_CODEBASE_FILES = [
  'config.py',
  'models.py',
  'tools.py',
  'agents.py',
  'app.py',
  'requirements.txt',
  'README.md',
] as const;

export function classifyRiskBand(score: number): RiskBand {
  if (score >= SAFETY_THRESHOLDS.criticalRiskScore) return 'critical';
  if (score >= SAFETY_THRESHOLDS.highRiskScore) return 'high';
  if (score >= 30) return 'moderate';
  return 'low';
}
