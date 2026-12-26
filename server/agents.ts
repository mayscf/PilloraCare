import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import {
  DOSAGE_CEILINGS_MG_PER_DAY,
  FORBIDDEN_OUTPUT_PHRASES,
  ORCHESTRATION_POLICY,
  SAFETY_THRESHOLDS,
} from './config.ts';
import type {
  AgentName,
  AgentState,
  AgentTraceEvent,
  DoseStatus,
  Medication,
  PatientRecord,
  SafetyFlag,
  TraceStatus,
} from './models.ts';
import {
  buildChronotherapySchedule,
  checkInteractionsAndRisk,
  dailyDoseMg,
  parsePrescriptionText,
} from './tools.ts';

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

class TokenBucketRateLimiter {
  private timestamps: number[] = [];
  private maxRpm: number;

  constructor(maxRpm: number) {
    this.maxRpm = maxRpm;
  }

  acquire(): void {
    const now = Date.now();
    this.timestamps = this.timestamps.filter((t) => now - t < 60_000);
    if (this.timestamps.length >= this.maxRpm) {
      throw new Error(`Rate limit reached (${this.maxRpm} requests/min). Please retry shortly.`);
    }
    this.timestamps.push(now);
  }
}

class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private threshold: number;
  private resetMs: number;

  constructor(threshold: number, resetMs: number) {
    this.threshold = threshold;
    this.resetMs = resetMs;
  }

  allow(): boolean {
    if (this.openedAt === null) return true;
    if (Date.now() - this.openedAt >= this.resetMs) {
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
    if (this.failures >= this.threshold) {
      this.openedAt = Date.now();
    }
  }
}

function buildTraceEvent(
  state: AgentState,
  agent: AgentName,
  action: string,
  status: TraceStatus,
  durationMs: number,
  toolsInvoked: string[],
  summary: string,
  payload: Record<string, unknown> = {},
  attempt = 1,
  fallbackUsed = false,
): AgentTraceEvent {
  return {
    trace_id: state.trace_id,
    step_index: state.trace_events.length + 1,
    timestamp: new Date().toISOString(),
    agent,
    action,
    status,
    duration_ms: Number(durationMs.toFixed(1)),
    attempt,
    tools_invoked: toolsInvoked,
    summary,
    payload,
    fallback_used: fallbackUsed,
  };
}

function emitTrace(
  state: AgentState,
  agent: AgentName,
  action: string,
  status: TraceStatus,
  durationMs: number,
  toolsInvoked: string[],
  summary: string,
  payload: Record<string, unknown> = {},
  attempt = 1,
  fallbackUsed = false,
): AgentTraceEvent {
  const ev = buildTraceEvent(
    state,
    agent,
    action,
    status,
    durationMs,
    toolsInvoked,
    summary,
    payload,
    attempt,
    fallbackUsed,
  );
  state.trace_events.push(ev);
  return ev;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyIntent(query: string, hasRx: boolean): string {
  const q = query.toLowerCase();
  if (hasRx || q.includes('ocr') || q.includes('prescription') || q.includes('scan')) {
    return 'prescription_ocr_and_audit';
  }
  if (/(schedule|time|timezone|travel|miss|forgot|shift)/.test(q)) {
    return 'chronotherapy_guidance';
  }
  if (/(interact|safe|mix|ibuprofen|warfarin|aspirin|grapefruit|bleed|side effect)/.test(q)) {
    return 'interaction_safety_check';
  }
  return 'full_safety_audit';
}

function buildDeterministicGuidance(state: AgentState): string {
  const meds = state.patient.medications.map((m) => `${m.name} ${m.dosage_value}${m.dosage_unit}`).join(', ');
  const parts: string[] = [
    `I completed a structured clinical review for ${state.patient.full_name} across ${state.patient.medications.length} active medication(s) (${meds}) with eGFR ${state.patient.egfr_ml_min} mL/min.`,
  ];

  const severe = state.drug_interactions.filter(
    (d) => d.severity === 'major' || d.severity === 'contraindicated',
  );
  if (severe.length > 0) {
    parts.push(
      `Priority safety alert: ${severe.length} major or contraindicated interaction(s) detected — ` +
        severe.slice(0, 2).map((d) => `${d.drug_a} + ${d.drug_b} (${d.clinical_effect})`).join(' '),
    );
  } else if (state.drug_interactions.length > 0) {
    parts.push(
      `Found ${state.drug_interactions.length} moderate or minor interaction(s) that can be managed with consistent spacing and routine monitoring.`,
    );
  } else {
    parts.push('No major drug-drug interactions were identified in the active medication list.');
  }

  if (state.contraindications.length > 0) {
    parts.push(
      `Patient-specific caution: ${state.contraindications.map((c) => `${c.drug} — ${c.reason}`).join(' ')}`,
    );
  }

  if (state.schedule_conflicts.length > 0) {
    parts.push(
      `Timing adjustment applied: ${state.schedule_conflicts.map((c) => c.resolution).join(' ')}`,
    );
  }

  if (state.food_interactions.length > 0) {
    const f = state.food_interactions[0];
    parts.push(`Dietary reminder for ${f.drug}: ${f.recommendation}`);
  }

  parts.push(
    'Continue taking prescribed doses exactly as directed until your prescribing clinician or pharmacist confirms any change.',
  );

  return parts.join('\n\n');
}

export async function extractPrescriptionWithGeminiOrFallback(
  rawText?: string,
  imageBase64?: string,
  mimeType = 'image/jpeg',
) {
  const ai = getGeminiClient();
  if (imageBase64 && ai) {
    try {
      const cleanB64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Extract every medication line from the prescription image into clean plain text, one medication per line, formatted strictly as: "DrugName DoseUnit Frequency Instructions". Do not invent drugs or dosages.',
        input: [
          { type: 'image', mime_type: mimeType, data: cleanB64 },
          {
            type: 'text',
            text: rawText
              ? `Extract medications from this prescription image. Additional note: ${rawText}`
              : 'Extract all medications, strengths, and dosing schedules from this prescription image.',
          },
        ],
      });
      const extractedText = interaction.output_text?.trim() || '';
      if (extractedText) {
        return {
          ocr: parsePrescriptionText(extractedText, 'gemini_multimodal_ocr'),
          provider: 'gemini-helium',
          fallbackUsed: false,
          error: undefined,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (rawText?.trim()) {
        return {
          ocr: parsePrescriptionText(rawText, 'text_ocr_fallback'),
          provider: 'local_parser',
          fallbackUsed: true,
          error: `Gemini OCR unavailable (${msg}); parsed provided text locally.`,
        };
      }
      return {
        ocr: parsePrescriptionText('', 'ocr_error'),
        provider: 'local_parser',
        fallbackUsed: true,
        error: `Gemini OCR failed: ${msg}`,
      };
    }
  }

  return {
    ocr: parsePrescriptionText(rawText || '', 'text_ocr'),
    provider: 'local_parser',
    fallbackUsed: Boolean(imageBase64),
    error:
      imageBase64 && !ai
        ? 'GEMINI_API_KEY not configured for image OCR; fell back to local text parsing.'
        : undefined,
  };
}

export class OrchestratorAgent {
  private rateLimiter = new TokenBucketRateLimiter(ORCHESTRATION_POLICY.rateLimitRpm);
  private breaker = new CircuitBreaker(
    ORCHESTRATION_POLICY.circuitBreakerFailureThreshold,
    ORCHESTRATION_POLICY.circuitBreakerResetMs,
  );

  private async runWithResilience(
    state: AgentState,
    agent: AgentName,
    fn: () => Promise<AgentTraceEvent>,
  ): Promise<AgentTraceEvent> {
    let delay = ORCHESTRATION_POLICY.retryBaseDelayMs;
    let lastError: unknown;

    for (let attempt = 1; attempt <= ORCHESTRATION_POLICY.maxRetriesPerAgent + 1; attempt++) {
      try {
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`Timeout after ${ORCHESTRATION_POLICY.agentTimeoutMs}ms`)),
            ORCHESTRATION_POLICY.agentTimeoutMs,
          ),
        );
        const event = await Promise.race([fn(), timeoutPromise]);
        event.step_index = state.trace_events.length + 1;
        event.attempt = attempt;
        state.trace_events.push(event);
        return event;
      } catch (err) {
        lastError = err;
        state.errors.push(`${agent} attempt ${attempt} failed: ${err instanceof Error ? err.message : String(err)}`);
        if (attempt <= ORCHESTRATION_POLICY.maxRetriesPerAgent) {
          await sleep(delay);
          delay *= ORCHESTRATION_POLICY.retryBackoffMultiplier;
        }
      }
    }

    return emitTrace(
      state,
      agent,
      'resilience_fallback',
      'failed',
      0,
      [],
      `Exhausted retries: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
      {},
      ORCHESTRATION_POLICY.maxRetriesPerAgent + 1,
      true,
    );
  }

  async runSwarm(params: {
    patient: PatientRecord;
    query: string;
    proposedMedications?: Medication[];
    prescriptionText?: string;
    imageBase64?: string;
    mimeType?: string;
    previousStatuses?: Record<string, { status: DoseStatus; taken_at?: string }>;
    onTrace?: (event: AgentTraceEvent) => void;
    paceMs?: number;
  }): Promise<AgentState> {
    this.rateLimiter.acquire();
    const {
      patient,
      query,
      proposedMedications = [],
      prescriptionText,
      imageBase64,
      mimeType,
      previousStatuses = {},
      onTrace,
      paceMs = 0,
    } = params;

    const push = async (ev: AgentTraceEvent) => {
      onTrace?.(ev);
      if (paceMs > 0) await sleep(paceMs);
    };

    const clonedPatient = structuredClone(patient);
    if (proposedMedications.length > 0) {
      clonedPatient.medications.push(...proposedMedications);
    }

    const hasRx = Boolean(prescriptionText?.trim() || imageBase64);
    const state: AgentState = {
      trace_id: `tr_${crypto.randomBytes(5).toString('hex')}`,
      intent: classifyIntent(query, hasRx),
      user_query: query,
      patient: clonedPatient,
      rxnorm_matches: {},
      drug_interactions: [],
      food_interactions: [],
      contraindications: [],
      risk_radar: {
        drug_drug_risk: 0,
        food_drug_risk: 0,
        dosage_risk: 0,
        renal_hepatic_risk: 0,
        chronotherapy_conflict: 0,
        adherence_complexity: 0,
        composite_score: 0,
        risk_band: 'low',
      },
      schedule: [],
      schedule_conflicts: [],
      care_guidance: '',
      care_action_items: [],
      clinician_questions: [],
      guardrail_verdict: {
        approved: true,
        dosage_bounds_passed: true,
        hallucination_check_passed: true,
        human_escalation_required: false,
        checked_claims: 0,
        flags: [],
        sanitized_guidance: '',
      },
      trace_events: [],
      errors: [],
    };

    // 1. Orchestrator Routing
    const t0 = performance.now();
    const pipeline: string[] = [
      'ClinicalInteractionAgent',
      'ChronoScheduleAgent',
      'EmpatheticCareAgent',
      'WatchdogGuardrailAgent',
    ];
    if (hasRx) pipeline.unshift('OpticalRxParser');
    await push(
      emitTrace(
        state,
        'Orchestrator',
        'parse_intent_and_route',
        'completed',
        performance.now() - t0,
        ['intent_router', 'state_initializer', 'token_bucket_limiter'],
        `Classified intent '${state.intent}' for ${clonedPatient.full_name}. Pipeline: ${pipeline.join(' → ')}.`,
        { intent: state.intent, pipeline, medications_count: clonedPatient.medications.length },
      ),
    );

    // 2. Optional Optical Prescription Parser (OCR)
    if (hasRx) {
      const tOcr = performance.now();
      const ocrOutcome = await extractPrescriptionWithGeminiOrFallback(
        prescriptionText,
        imageBase64,
        mimeType,
      );
      state.ocr_result = ocrOutcome.ocr;
      if (ocrOutcome.error) state.errors.push(ocrOutcome.error);
      await push(
        emitTrace(
          state,
          'OpticalRxParser',
          'extract_prescription_entities',
          ocrOutcome.fallbackUsed
            ? 'fallback'
            : ocrOutcome.ocr.extracted_medications.length > 0
              ? 'completed'
              : 'flagged',
          performance.now() - tOcr,
          ocrOutcome.provider === 'gemini-helium'
            ? ['gemini_multimodal_ocr', 'rxnorm_entity_linker']
            : ['rx_regex_parser', 'rxnorm_entity_linker'],
          ocrOutcome.error ||
            `Extracted ${ocrOutcome.ocr.extracted_medications.length} medication(s) at ${Math.round(ocrOutcome.ocr.confidence * 100)}% confidence.`,
          {
            confidence: ocrOutcome.ocr.confidence,
            extracted_count: ocrOutcome.ocr.extracted_medications.length,
            warnings: ocrOutcome.ocr.warnings,
            provider: ocrOutcome.provider,
          },
          1,
          ocrOutcome.fallbackUsed,
        ),
      );
    }

    // 3. Clinical Drug Interaction & Validation Agent
    const safetyEvent = await this.runWithResilience(state, 'ClinicalInteractionAgent', async () => {
      const ts = performance.now();
      const extraMeds = state.ocr_result?.extracted_medications || [];
      const { rxMap, ddis, foodHits, contras, radar } = checkInteractionsAndRisk(
        state.patient,
        extraMeds,
      );
      state.rxnorm_matches = rxMap;
      state.drug_interactions = ddis;
      state.food_interactions = foodHits;
      state.contraindications = contras;
      state.risk_radar = radar;

      const majorCount = ddis.filter(
        (d) => d.severity === 'major' || d.severity === 'contraindicated',
      ).length;
      return buildTraceEvent(
        state,
        'ClinicalInteractionAgent',
        'interaction_and_contraindication_audit',
        majorCount > 0 || contras.length > 0 ? 'flagged' : 'completed',
        performance.now() - ts,
        ['rxnorm_lookup', 'pairwise_ddi_checker', 'food_drug_evaluator', 'renal_allergy_screen'],
        `Normalized ${Object.keys(rxMap).length} drugs via RxNorm; found ${ddis.length} drug-drug (${majorCount} major/contraindicated), ${foodHits.length} food-drug, and ${contras.length} contraindication(s).`,
        {
          rxnorm_count: Object.keys(rxMap).length,
          ddi_count: ddis.length,
          major_or_contraindicated: majorCount,
          composite_score: radar.composite_score,
          risk_band: radar.risk_band,
        },
      );
    });
    await push(safetyEvent);

    // 4. Chrono-Adherence & Scheduling Agent
    const schedEvent = await this.runWithResilience(state, 'ChronoScheduleAgent', async () => {
      const tc = performance.now();
      const { schedule, conflicts } = buildChronotherapySchedule(
        state.patient,
        state.rxnorm_matches,
        previousStatuses,
      );
      state.schedule = schedule;
      state.schedule_conflicts = conflicts;
      state.risk_radar.chronotherapy_conflict = Number(
        Math.min(100, conflicts.length * 32 + (schedule.length >= 6 ? 12 : 0)).toFixed(1),
      );

      return buildTraceEvent(
        state,
        'ChronoScheduleAgent',
        'chronotherapy_schedule_optimization',
        'completed',
        performance.now() - tc,
        ['chronotherapy_window_mapper', 'spacing_conflict_resolver', 'reminder_channel_queue'],
        `Built ${schedule.length} chronotherapy dose slot(s) (${state.patient.timezone}); resolved ${conflicts.length} absorption/timing conflict(s).`,
        {
          dose_count: schedule.length,
          conflicts_resolved: conflicts.length,
          timezone: state.patient.timezone,
        },
      );
    });
    await push(schedEvent);

    // 5. Patient-Facing Empathetic Care Agent (real Gemini call if configured, transparent fallback otherwise)
    const careEvent = await this.runWithResilience(state, 'EmpatheticCareAgent', async () => {
      const tCare = performance.now();
      const ai = getGeminiClient();
      let llmText: string | null = null;
      let fallbackReason = '';

      if (ai && this.breaker.allow()) {
        try {
          const contextPayload = {
            patient_query: state.user_query,
            patient_age: state.patient.age,
            egfr_ml_min: state.patient.egfr_ml_min,
            medications: state.patient.medications.map((m) => ({
              name: m.name,
              dose: `${m.dosage_value} ${m.dosage_unit}`,
              frequency: m.frequency,
            })),
            drug_interactions: state.drug_interactions.map((d) => ({
              pair: `${d.drug_a} + ${d.drug_b}`,
              severity: d.severity,
              effect: d.clinical_effect,
              recommendation: d.recommendation,
            })),
            food_interactions: state.food_interactions.map((f) => ({
              drug: f.drug,
              food: f.food_or_beverage,
              recommendation: f.recommendation,
            })),
            schedule_conflicts: state.schedule_conflicts,
            contraindications: state.contraindications,
          };

          const interaction = await ai.interactions.create({
            model: 'gemini-helium',
            store: false,
            generation_config: { thinking_level: 'low' },
            system_instruction:
              'You are PilloraCare\'s Empathetic Care Agent. Translate ONLY the verified clinical findings provided below into calm, clear, plain-language guidance (3 short paragraphs max, no markdown bullet bloat). Answer the patient\'s specific question directly. Never change dosages, never invent drugs not in the data, and never advise abruptly stopping prescriptions without clinician confirmation.',
            input: `Patient Question: ${state.user_query}\n\nVerified Clinical Findings:\n${JSON.stringify(contextPayload, null, 2)}`,
          });

          const text = interaction.output_text?.trim();
          if (text) {
            llmText = text;
            state.llm_provider = 'gemini-helium';
            this.breaker.recordSuccess();
          } else {
            fallbackReason = 'Gemini returned empty output; used deterministic clinical care template.';
          }
        } catch (err) {
          this.breaker.recordFailure();
          const msg = err instanceof Error ? err.message : String(err);
          fallbackReason = `Gemini synthesis unavailable (${msg}); used resilient deterministic fallback.`;
          state.errors.push(fallbackReason);
        }
      } else {
        fallbackReason = !ai
          ? 'Deterministic care template active (no server GEMINI_API_KEY configured).'
          : 'Circuit breaker open for external LLM; used deterministic care fallback.';
      }

      const fallbackUsed = llmText === null;
      state.care_guidance = llmText || buildDeterministicGuidance(state);
      if (fallbackUsed && !state.llm_provider) {
        state.llm_provider = 'deterministic_fallback';
      }

      state.care_action_items = state.schedule.slice(0, 4).map(
        (d) => `Take ${d.medication_name} (${d.dosage_label}) at ${d.time_local} · ${d.window_label} (${d.food_rule}).`,
      );
      state.clinician_questions = state.drug_interactions
        .filter((d) => d.severity === 'major' || d.severity === 'contraindicated' || d.severity === 'moderate')
        .slice(0, 3)
        .map((d) => `Should we review the combination of ${d.drug_a} and ${d.drug_b}?`);
      if (state.clinician_questions.length === 0) {
        state.clinician_questions = ['Are any dose adjustments needed at my next routine lab check?'];
      }

      return buildTraceEvent(
        state,
        'EmpatheticCareAgent',
        'empathetic_clinical_translation',
        fallbackUsed ? 'fallback' : 'completed',
        performance.now() - tCare,
        fallbackUsed
          ? ['deterministic_clinical_template', 'plain_language_adapter']
          : ['gemini_helium_interactions', 'plain_language_adapter'],
        fallbackUsed
          ? fallbackReason
          : 'Synthesized grounded patient guidance via Gemini Helium.',
        {
          provider: state.llm_provider,
          action_items: state.care_action_items.length,
          clinician_questions: state.clinician_questions.length,
        },
        1,
        fallbackUsed,
      );
    });
    await push(careEvent);

    // 6. Watchdog & Guardrail Agent
    const guardEvent = await this.runWithResilience(state, 'WatchdogGuardrailAgent', async () => {
      const tg = performance.now();
      const flags: SafetyFlag[] = [];
      let dosageOk = true;
      let hallucinationOk = true;
      let humanEscalation = false;
      const escalationReasons: string[] = [];

      for (const med of state.patient.medications) {
        const cname = (med.generic_name || med.name).trim().toLowerCase();
        const ceilingInfo = DOSAGE_CEILINGS_MG_PER_DAY[cname];
        const mgDay = dailyDoseMg(med);
        if (ceilingInfo && mgDay > ceilingInfo.ceiling) {
          dosageOk = false;
          humanEscalation = true;
          const msg = `${med.name} daily dose (${mgDay} mg/day) exceeds safety ceiling (${ceilingInfo.ceiling} ${ceilingInfo.note}).`;
          escalationReasons.push(msg);
          flags.push({
            code: 'DOSAGE_CEILING_EXCEEDED',
            severity: 'contraindicated',
            message: msg,
            requires_human_escalation: true,
            remediation: 'Hold automated schedule update and escalate immediately to pharmacist/prescriber.',
          });
        }
      }

      let sanitized = state.care_guidance;
      for (const phrase of FORBIDDEN_OUTPUT_PHRASES) {
        if (sanitized.toLowerCase().includes(phrase)) {
          hallucinationOk = false;
          flags.push({
            code: 'FORBIDDEN_CLINICAL_DIRECTIVE',
            severity: 'major',
            message: `Blocked unsafe autonomous phrase: '${phrase}'.`,
            requires_human_escalation: true,
            remediation: 'Replaced with clinician-review safety disclaimer.',
          });
          const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
          sanitized = sanitized.replace(re, 'consult your prescribing clinician before making any change');
        }
      }

      for (const ddi of state.drug_interactions) {
        if (ddi.severity === 'contraindicated') {
          humanEscalation = true;
          const reason = `Contraindicated interaction: ${ddi.drug_a} + ${ddi.drug_b}`;
          escalationReasons.push(reason);
          flags.push({
            code: 'CONTRAINDICATED_DDI',
            severity: 'contraindicated',
            message: reason,
            requires_human_escalation: true,
            remediation: ddi.recommendation,
          });
        } else if (ddi.severity === 'major' && SAFETY_THRESHOLDS.requireHumanReviewOnMajor) {
          humanEscalation = true;
          const reason = `Major interaction: ${ddi.drug_a} + ${ddi.drug_b}`;
          escalationReasons.push(reason);
          flags.push({
            code: 'MAJOR_DDI_ESCALATION',
            severity: 'major',
            message: reason,
            requires_human_escalation: true,
            remediation: ddi.recommendation,
          });
        }
      }

      for (const c of state.contraindications) {
        if (c.severity === 'contraindicated' || c.severity === 'major') {
          humanEscalation = true;
          escalationReasons.push(c.reason);
          flags.push({
            code: `CONTRA_${c.trigger_type.toUpperCase()}`,
            severity: c.severity,
            message: `${c.drug}: ${c.reason}`,
            requires_human_escalation: true,
            remediation: c.recommendation,
          });
        }
      }

      const checkedClaims =
        state.patient.medications.length +
        state.drug_interactions.length +
        state.schedule.length;
      const approved =
        dosageOk && hallucinationOk && !flags.some((f) => f.severity === 'contraindicated');

      state.guardrail_verdict = {
        approved,
        dosage_bounds_passed: dosageOk,
        hallucination_check_passed: hallucinationOk,
        human_escalation_required: humanEscalation,
        checked_claims: checkedClaims,
        flags,
        sanitized_guidance: sanitized,
        escalation_reason: escalationReasons.slice(0, 3).join('; ') || undefined,
      };

      return buildTraceEvent(
        state,
        'WatchdogGuardrailAgent',
        'safety_guardrail_verification',
        !approved || humanEscalation ? 'flagged' : 'completed',
        performance.now() - tg,
        ['dosage_ceiling_validator', 'forbidden_phrase_scrubber', 'human_escalation_gate'],
        `Verified ${checkedClaims} claims · dosage=${dosageOk ? 'PASS' : 'FAIL'} · grounding=${hallucinationOk ? 'PASS' : 'SANITIZED'} · escalation=${humanEscalation ? 'REQUIRED' : 'CLEAR'}.`,
        {
          approved,
          flag_count: flags.length,
          human_escalation_required: humanEscalation,
          checked_claims: checkedClaims,
        },
      );
    });
    await push(guardEvent);

    state.completed_at = new Date().toISOString();
    return state;
  }
}

export const orchestrator = new OrchestratorAgent();
