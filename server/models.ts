import type { RiskBand } from './config.ts';

export type SeverityLevel = 'none' | 'minor' | 'moderate' | 'major' | 'contraindicated';

export type AgentName =
  | 'Orchestrator'
  | 'OpticalRxParser'
  | 'ClinicalInteractionAgent'
  | 'ChronoScheduleAgent'
  | 'EmpatheticCareAgent'
  | 'WatchdogGuardrailAgent';

export type TraceStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'retrying'
  | 'fallback'
  | 'flagged'
  | 'failed';

export type DoseStatus =
  | 'scheduled'
  | 'due_now'
  | 'taken'
  | 'snoozed'
  | 'missed'
  | 'skipped_safe';

export interface RxNormEntry {
  rxcui: string;
  generic_name: string;
  brand_names: string[];
  drug_class: string;
  fda_boxed_warning?: string;
  cyp_pathways: string[];
  chronotherapy_window: 'fasting_am' | 'morning' | 'midday' | 'meals' | 'evening' | 'flexible';
  food_guidance: string;
  narrow_therapeutic_index: boolean;
  half_life_hours: number;
}

export interface Medication {
  id: string;
  name: string;
  generic_name?: string;
  rxcui?: string;
  dosage_value: number;
  dosage_unit: string;
  frequency: string;
  times_per_day: number;
  scheduled_times: string[];
  instructions: string;
  indication: string;
  prescriber: string;
  source: string;
  verified_by_rxnorm: boolean;
}

export interface PatientRecord {
  patient_id: string;
  full_name: string;
  age: number;
  weight_kg: number;
  egfr_ml_min: number;
  timezone: string;
  allergies: string[];
  conditions: string[];
  dietary_habits: string[];
  caregiver_name: string;
  caregiver_contact: string;
  medications: Medication[];
  updated_at: string;
}

export interface DrugInteraction {
  id: string;
  drug_a: string;
  drug_b: string;
  severity: SeverityLevel;
  mechanism: string;
  clinical_effect: string;
  recommendation: string;
  evidence_level: string;
  risk_contribution: number;
}

export interface FoodInteraction {
  id: string;
  drug: string;
  food_or_beverage: string;
  severity: SeverityLevel;
  clinical_effect: string;
  recommendation: string;
  risk_contribution: number;
}

export interface ContraindicationAlert {
  drug: string;
  reason: string;
  severity: SeverityLevel;
  trigger_type: 'allergy' | 'renal' | 'age' | 'condition' | 'duplicate';
  recommendation: string;
}

export interface RiskRadarScores {
  drug_drug_risk: number;
  food_drug_risk: number;
  dosage_risk: number;
  renal_hepatic_risk: number;
  chronotherapy_conflict: number;
  adherence_complexity: number;
  composite_score: number;
  risk_band: RiskBand;
}

export interface ScheduleDose {
  id: string;
  medication_id: string;
  medication_name: string;
  dosage_label: string;
  time_local: string;
  timezone: string;
  day_offset: number;
  window_label: string;
  food_rule: string;
  rationale: string;
  status: DoseStatus;
  taken_at?: string;
  reminder_channels: string[];
  conflict_note?: string;
}

export interface ScheduleConflict {
  drug_a: string;
  drug_b: string;
  original_gap_minutes: number;
  required_gap_minutes: number;
  resolution: string;
  resolved_time_drug_b: string;
}

export interface OCRResult {
  raw_text: string;
  extracted_medications: Medication[];
  confidence: number;
  source_type: string;
  warnings: string[];
}

export interface SafetyFlag {
  code: string;
  severity: SeverityLevel;
  message: string;
  requires_human_escalation: boolean;
  remediation: string;
}

export interface GuardrailVerdict {
  approved: boolean;
  dosage_bounds_passed: boolean;
  hallucination_check_passed: boolean;
  human_escalation_required: boolean;
  checked_claims: number;
  flags: SafetyFlag[];
  sanitized_guidance: string;
  escalation_reason?: string;
}

export interface AgentTraceEvent {
  trace_id: string;
  step_index: number;
  timestamp: string;
  agent: AgentName;
  action: string;
  status: TraceStatus;
  duration_ms: number;
  attempt: number;
  tools_invoked: string[];
  summary: string;
  payload: Record<string, unknown>;
  fallback_used: boolean;
}

export interface MedicationLogEntry {
  id: string;
  patient_id: string;
  dose_id: string;
  medication_name: string;
  dosage_label: string;
  action: DoseStatus;
  timestamp: string;
  note: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  trace_id?: string;
  risk_band?: RiskBand;
  human_escalation_required?: boolean;
  fallback_used?: boolean;
}

export interface AgentState {
  trace_id: string;
  intent: string;
  user_query: string;
  patient: PatientRecord;
  ocr_result?: OCRResult;
  rxnorm_matches: Record<string, RxNormEntry>;
  drug_interactions: DrugInteraction[];
  food_interactions: FoodInteraction[];
  contraindications: ContraindicationAlert[];
  risk_radar: RiskRadarScores;
  schedule: ScheduleDose[];
  schedule_conflicts: ScheduleConflict[];
  care_guidance: string;
  care_action_items: string[];
  clinician_questions: string[];
  guardrail_verdict: GuardrailVerdict;
  trace_events: AgentTraceEvent[];
  errors: string[];
  completed_at?: string;
  llm_provider?: string;
}
