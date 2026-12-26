import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ORCHESTRATION_POLICY, SAFETY_THRESHOLDS } from './config.ts';
import type {
  AgentState,
  AgentTraceEvent,
  ChatMessage,
  DoseStatus,
  Medication,
  MedicationLogEntry,
  PatientRecord,
} from './models.ts';

interface PersistedShape {
  patients: Record<string, PatientRecord>;
  chatHistory: Record<string, ChatMessage[]>;
  traces: AgentTraceEvent[];
  doseLogs: MedicationLogEntry[];
  lastState: Record<string, AgentState>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'pilloracare_state.json');

function defaultPatient(): PatientRecord {
  return {
    patient_id: 'pt_layla_001',
    full_name: 'Layla Al-Mansoor',
    age: 68,
    weight_kg: 69.5,
    egfr_ml_min: 56,
    timezone: 'UTC',
    allergies: ['Penicillin'],
    conditions: ['Atrial fibrillation', 'Type 2 diabetes', 'Hypertension', 'Hypothyroidism'],
    dietary_habits: ['Daily green tea', 'Occasional spinach salad (vitamin K)', 'Morning coffee'],
    caregiver_name: 'Tariq Al-Mansoor (Son)',
    caregiver_contact: '+1 (555) 014-8920',
    updated_at: new Date().toISOString(),
    medications: [
      {
        id: 'med_warfarin',
        name: 'Warfarin',
        generic_name: 'warfarin',
        rxcui: '11289',
        dosage_value: 5,
        dosage_unit: 'mg',
        frequency: 'daily',
        times_per_day: 1,
        scheduled_times: ['20:30'],
        instructions: 'Take at same time each evening; keep vitamin K consistent.',
        indication: 'Atrial fibrillation',
        prescriber: 'Dr. Sarah Jenkins',
        source: 'active_profile',
        verified_by_rxnorm: true,
      },
      {
        id: 'med_metformin',
        name: 'Metformin',
        generic_name: 'metformin',
        rxcui: '6809',
        dosage_value: 500,
        dosage_unit: 'mg',
        frequency: 'twice daily',
        times_per_day: 2,
        scheduled_times: ['08:30', '19:30'],
        instructions: 'Take with breakfast and dinner to reduce GI upset.',
        indication: 'Type 2 diabetes',
        prescriber: 'Dr. Omar Hassan',
        source: 'active_profile',
        verified_by_rxnorm: true,
      },
      {
        id: 'med_lisinopril',
        name: 'Lisinopril',
        generic_name: 'lisinopril',
        rxcui: '29046',
        dosage_value: 10,
        dosage_unit: 'mg',
        frequency: 'daily',
        times_per_day: 1,
        scheduled_times: ['08:30'],
        instructions: 'Take in the morning; stay hydrated.',
        indication: 'Hypertension',
        prescriber: 'Dr. Sarah Jenkins',
        source: 'active_profile',
        verified_by_rxnorm: true,
      },
      {
        id: 'med_levothyroxine',
        name: 'Levothyroxine',
        generic_name: 'levothyroxine',
        rxcui: '10582',
        dosage_value: 75,
        dosage_unit: 'mcg',
        frequency: 'daily fasting',
        times_per_day: 1,
        scheduled_times: ['06:30'],
        instructions: 'Empty stomach with water 30–60 min before breakfast or calcium.',
        indication: 'Hypothyroidism',
        prescriber: 'Dr. Omar Hassan',
        source: 'active_profile',
        verified_by_rxnorm: true,
      },
      {
        id: 'med_atorvastatin',
        name: 'Atorvastatin',
        generic_name: 'atorvastatin',
        rxcui: '83367',
        dosage_value: 20,
        dosage_unit: 'mg',
        frequency: 'evening',
        times_per_day: 1,
        scheduled_times: ['20:30'],
        instructions: 'Avoid grapefruit juice.',
        indication: 'Dyslipidemia',
        prescriber: 'Dr. Sarah Jenkins',
        source: 'active_profile',
        verified_by_rxnorm: true,
      },
      {
        id: 'med_calcium',
        name: 'Calcium Carbonate',
        generic_name: 'calcium carbonate',
        rxcui: '1897',
        dosage_value: 500,
        dosage_unit: 'mg',
        frequency: 'daily',
        times_per_day: 1,
        scheduled_times: ['08:30'],
        instructions: 'Take with food; separate 4h from levothyroxine.',
        indication: 'Bone health',
        prescriber: 'Dr. Omar Hassan',
        source: 'active_profile',
        verified_by_rxnorm: true,
      },
    ],
  };
}

class LongitudinalStore {
  private data: PersistedShape;

  constructor() {
    this.data = this.load();
  }

  private load(): PersistedShape {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as PersistedShape;
        if (parsed.patients && Object.keys(parsed.patients).length > 0) {
          return parsed;
        }
      }
    } catch {
      // Fall through to default seed if state file is malformed
    }
    const seed = defaultPatient();
    return {
      patients: { [seed.patient_id]: seed },
      chatHistory: { [seed.patient_id]: [] },
      traces: [],
      doseLogs: [],
      lastState: {},
    };
  }

  private persist(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
      console.error('Failed to persist PilloraCare store:', err);
    }
  }

  getPatient(patientId = 'pt_layla_001'): PatientRecord {
    const pt = this.data.patients[patientId] || this.data.patients.pt_layla_001;
    return structuredClone(pt);
  }

  updatePatientProfile(patientId: string, patch: Partial<Pick<PatientRecord, 'egfr_ml_min' | 'timezone' | 'allergies' | 'dietary_habits' | 'age'>>): PatientRecord {
    const pt = this.getPatient(patientId);
    if (typeof patch.egfr_ml_min === 'number') pt.egfr_ml_min = Math.min(150, Math.max(5, patch.egfr_ml_min));
    if (typeof patch.age === 'number') pt.age = Math.min(125, Math.max(1, patch.age));
    if (typeof patch.timezone === 'string' && patch.timezone.trim()) pt.timezone = patch.timezone.trim();
    if (Array.isArray(patch.allergies)) pt.allergies = patch.allergies.map(String).filter(Boolean);
    if (Array.isArray(patch.dietary_habits)) pt.dietary_habits = patch.dietary_habits.map(String).filter(Boolean);
    pt.updated_at = new Date().toISOString();
    this.data.patients[pt.patient_id] = pt;
    this.persist();
    return structuredClone(pt);
  }

  addMedication(patientId: string, med: Omit<Medication, 'id'> & { id?: string }): PatientRecord {
    const pt = this.getPatient(patientId);
    if (pt.medications.length >= SAFETY_THRESHOLDS.maxSinglePatientMedications) {
      throw new Error('Maximum medication limit reached for patient profile.');
    }
    const created: Medication = {
      ...med,
      id: med.id || `med_${crypto.randomBytes(3).toString('hex')}`,
    };
    pt.medications.push(created);
    pt.updated_at = new Date().toISOString();
    this.data.patients[pt.patient_id] = pt;
    this.persist();
    return structuredClone(pt);
  }

  removeMedication(patientId: string, medicationId: string): PatientRecord {
    const pt = this.getPatient(patientId);
    pt.medications = pt.medications.filter((m) => m.id !== medicationId);
    pt.updated_at = new Date().toISOString();
    this.data.patients[pt.patient_id] = pt;
    this.persist();
    return structuredClone(pt);
  }

  resetDemoPatient(): PatientRecord {
    const seed = defaultPatient();
    this.data.patients[seed.patient_id] = seed;
    this.data.chatHistory[seed.patient_id] = [];
    this.data.doseLogs = [];
    delete this.data.lastState[seed.patient_id];
    this.persist();
    return structuredClone(seed);
  }

  saveState(state: AgentState): void {
    this.data.lastState[state.patient.patient_id] = structuredClone(state);
    this.data.traces.push(...state.trace_events);
    if (this.data.traces.length > ORCHESTRATION_POLICY.traceHistoryLimit) {
      this.data.traces = this.data.traces.slice(-ORCHESTRATION_POLICY.traceHistoryLimit);
    }
    this.persist();
  }

  getLastState(patientId = 'pt_layla_001'): AgentState | undefined {
    return this.data.lastState[patientId];
  }

  getPreviousDoseStatuses(patientId = 'pt_layla_001'): Record<string, { status: DoseStatus; taken_at?: string }> {
    const last = this.data.lastState[patientId];
    const map: Record<string, { status: DoseStatus; taken_at?: string }> = {};
    if (!last) return map;
    for (const dose of last.schedule) {
      map[dose.id] = { status: dose.status, taken_at: dose.taken_at };
    }
    return map;
  }

  logDoseAction(patientId: string, doseId: string, action: DoseStatus, note = ''): MedicationLogEntry {
    const state = this.data.lastState[patientId];
    let medName = 'Medication';
    let dosageLabel = '';
    if (state) {
      for (const dose of state.schedule) {
        if (dose.id === doseId) {
          dose.status = action;
          if (action === 'taken') {
            dose.taken_at = new Date().toISOString();
          }
          medName = dose.medication_name;
          dosageLabel = dose.dosage_label;
          break;
        }
      }
    }
    const entry: MedicationLogEntry = {
      id: `log_${crypto.randomBytes(3).toString('hex')}`,
      patient_id: patientId,
      dose_id: doseId,
      medication_name: medName,
      dosage_label: dosageLabel,
      action,
      timestamp: new Date().toISOString(),
      note,
    };
    this.data.doseLogs.unshift(entry);
    this.data.doseLogs = this.data.doseLogs.slice(0, 120);
    this.persist();
    return entry;
  }

  getDoseLogs(): MedicationLogEntry[] {
    return this.data.doseLogs.slice(0, 80);
  }

  getTraces(): AgentTraceEvent[] {
    return this.data.traces.slice(-120);
  }

  addChatMessage(patientId: string, msg: Omit<ChatMessage, 'id' | 'timestamp'>): ChatMessage {
    const created: ChatMessage = {
      ...msg,
      id: `msg_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
    };
    this.data.chatHistory[patientId] = this.data.chatHistory[patientId] || [];
    this.data.chatHistory[patientId].push(created);
    this.data.chatHistory[patientId] = this.data.chatHistory[patientId].slice(-60);
    this.persist();
    return created;
  }

  getChatHistory(patientId = 'pt_layla_001'): ChatMessage[] {
    return this.data.chatHistory[patientId] || [];
  }
}

export const store = new LongitudinalStore();
