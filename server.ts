import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { extractPrescriptionWithGeminiOrFallback, orchestrator } from './server/agents.ts';
import { ALLOWLISTED_CODEBASE_FILES } from './server/config.ts';
import type { DoseStatus, Medication } from './server/models.ts';
import { opsGuardOrchestrator } from './server/opsguard/agents.ts';
import { OPSGUARD_CODEBASE_FILES } from './server/opsguard/config.ts';
import { runOpsGuardEvaluation } from './server/opsguard/eval.ts';
import { opsGuardMemory } from './server/opsguard/memory.ts';
import { store } from './server/store.ts';
import { computeTimezoneShift, lookupRxNorm, resolveMissedDose, RXNORM_DATABASE } from './server/tools.ts';

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_PATIENT_ID = 'pt_layla_001';

const VALID_DOSE_STATUSES = new Set<DoseStatus>([
  'scheduled',
  'due_now',
  'taken',
  'snoozed',
  'missed',
  'skipped_safe',
]);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'OpsGuard AI',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/health', (_req, res) => {
    const hasGemini = Boolean(
      process.env.GEMINI_API_KEY?.trim() &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY',
    );
    res.json({
      ok: true,
      service: 'opsguard-ai',
      version: '1.0.0',
      gemini_configured: hasGemini,
    });
  });

  // ── OpsGuard AI Multi-Agent Incident Triage & Remediation API ────────────
  app.post('/api/incidents/analyze', async (req, res) => {
    try {
      const body = req.body || {};
      const state = await opsGuardOrchestrator.analyze({
        alert_text: typeof body.alert_text === 'string' ? body.alert_text : '',
        service: typeof body.service === 'string' ? body.service : '',
        environment: typeof body.environment === 'string' ? body.environment : 'production',
        error_code: typeof body.error_code === 'string' ? body.error_code : null,
        proposed_command:
          typeof body.proposed_command === 'string' ? body.proposed_command : null,
        metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
        idempotency_key:
          typeof body.idempotency_key === 'string' && body.idempotency_key.trim()
            ? body.idempotency_key.trim()
            : null,
        simulate_tool_failure: Boolean(body.simulate_tool_failure),
        fault_target_tool:
          typeof body.fault_target_tool === 'string' ? body.fault_target_tool : 'query_logs',
      });
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Incident analysis failed.' });
    }
  });

  app.get('/api/incidents', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    res.json({ incidents: opsGuardMemory.listRecentIncidents(limit) });
  });

  app.get('/api/incidents/:requestId', (req, res) => {
    const state = opsGuardMemory.getIncident(req.params.requestId);
    if (!state) {
      res.status(404).json({ error: `Incident '${req.params.requestId}' not found.` });
      return;
    }
    res.json(state);
  });

  app.get('/api/traces/:requestId', (req, res) => {
    const state = opsGuardMemory.getIncident(req.params.requestId);
    if (!state) {
      res.status(404).json({ error: `Trace '${req.params.requestId}' not found.` });
      return;
    }
    res.json({
      request_id: state.request_id,
      idempotency_key: state.idempotency_key,
      service: state.service,
      severity: state.severity,
      guardrail_verdict: state.guardrail_report.verdict,
      total_latency_ms: state.total_latency_ms,
      hops: opsGuardMemory.getTraces(req.params.requestId),
    });
  });

  app.post('/api/eval/run', async (_req, res) => {
    try {
      const summary = await runOpsGuardEvaluation();
      res.json(summary);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation failed.' });
    }
  });

  app.get('/api/opsguard/codebase', (_req, res) => {
    const baseDir = path.resolve(process.cwd(), 'opsguard_ai');
    const files = OPSGUARD_CODEBASE_FILES.map((relPath) => {
      const resolved = path.resolve(baseDir, relPath);
      const exists = resolved.startsWith(baseDir + path.sep) && fs.existsSync(resolved);
      const size = exists ? fs.statSync(resolved).size : 0;
      const lines = exists ? fs.readFileSync(resolved, 'utf-8').split(/\r?\n/).length : 0;
      return { name: relPath, exists, size, lines };
    });
    res.json({ files });
  });

  app.get('/api/opsguard/codebase/file', (req, res) => {
    const requested = String(req.query.name || '');
    if (!(OPSGUARD_CODEBASE_FILES as readonly string[]).includes(requested)) {
      res.status(404).json({ error: 'Requested file is not available.' });
      return;
    }
    const baseDir = path.resolve(process.cwd(), 'opsguard_ai');
    const resolved = path.resolve(baseDir, requested);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    res.json({ name: requested, content: fs.readFileSync(resolved, 'utf-8') });
  });

  app.get('/api/patient/:patientId?', (req, res) => {
    const patientId = req.params.patientId || DEFAULT_PATIENT_ID;
    const patient = store.getPatient(patientId);
    const lastState = store.getLastState(patientId);
    res.json({ patient, last_state: lastState || null });
  });

  app.patch('/api/patient/:patientId?', (req, res) => {
    const patientId = req.params.patientId || DEFAULT_PATIENT_ID;
    const { egfr_ml_min, timezone, allergies, dietary_habits, age } = req.body || {};
    const updated = store.updatePatientProfile(patientId, {
      egfr_ml_min: typeof egfr_ml_min === 'number' ? egfr_ml_min : undefined,
      timezone: typeof timezone === 'string' ? timezone : undefined,
      allergies: Array.isArray(allergies) ? allergies : undefined,
      dietary_habits: Array.isArray(dietary_habits) ? dietary_habits : undefined,
      age: typeof age === 'number' ? age : undefined,
    });
    res.json({ patient: updated });
  });

  app.post('/api/patient/reset', (_req, res) => {
    const patient = store.resetDemoPatient();
    res.json({ patient });
  });

  app.get('/api/rxnorm', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({ entries: Object.values(RXNORM_DATABASE) });
      return;
    }
    const match = lookupRxNorm(q);
    res.json({ match });
  });

  app.post('/api/medications', (req, res) => {
    try {
      const {
        patient_id = DEFAULT_PATIENT_ID,
        name,
        dosage_value,
        dosage_unit = 'mg',
        frequency = 'daily',
        times_per_day = 1,
        scheduled_times = ['08:30'],
        instructions = '',
        indication = 'Added by user',
      } = req.body || {};

      if (typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Medication name is required.' });
        return;
      }
      const numericDose = Number(dosage_value);
      if (!Number.isFinite(numericDose) || numericDose <= 0) {
        res.status(400).json({ error: 'Positive dosage_value is required.' });
        return;
      }

      const rx = lookupRxNorm(name);
      const patient = store.addMedication(String(patient_id), {
        name: rx ? titleCase(rx.generic_name) : name.trim(),
        generic_name: rx ? rx.generic_name : name.trim().toLowerCase(),
        rxcui: rx?.rxcui,
        dosage_value: numericDose,
        dosage_unit: String(dosage_unit).toLowerCase(),
        frequency: String(frequency),
        times_per_day: Math.min(6, Math.max(1, Number(times_per_day) || 1)),
        scheduled_times:
          Array.isArray(scheduled_times) && scheduled_times.length > 0
            ? scheduled_times.map(String)
            : ['08:30'],
        instructions: String(instructions || rx?.food_guidance || 'Follow label.'),
        indication: String(indication),
        prescriber: 'Patient Entry',
        source: 'manual_entry',
        verified_by_rxnorm: Boolean(rx),
      });
      res.status(201).json({ patient });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to add medication.' });
    }
  });

  app.delete('/api/medications/:medId', (req, res) => {
    const patientId = String(req.query.patient_id || DEFAULT_PATIENT_ID);
    const patient = store.removeMedication(patientId, req.params.medId);
    res.json({ patient });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const {
        patient_id = DEFAULT_PATIENT_ID,
        query = 'Run full medication safety audit and optimize chronotherapy schedule.',
        proposed_medications = [],
        prescription_text,
        image_base64,
        mime_type,
      } = req.body || {};

      const patient = store.getPatient(String(patient_id));
      const state = await orchestrator.runSwarm({
        patient,
        query: String(query),
        proposedMedications: Array.isArray(proposed_medications)
          ? (proposed_medications as Medication[])
          : [],
        prescriptionText: typeof prescription_text === 'string' ? prescription_text : undefined,
        imageBase64: typeof image_base64 === 'string' ? image_base64 : undefined,
        mimeType: typeof mime_type === 'string' ? mime_type : undefined,
        previousStatuses: store.getPreviousDoseStatuses(String(patient_id)),
      });
      store.saveState(state);
      res.json(state);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Audit failed.' });
    }
  });

  // Live SSE multi-agent trace streaming endpoint
  app.post('/api/stream/analyze', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const {
        patient_id = DEFAULT_PATIENT_ID,
        query = 'Run full medication safety audit and optimize chronotherapy schedule.',
        proposed_medications = [],
        prescription_text,
        image_base64,
        mime_type,
      } = req.body || {};

      const patient = store.getPatient(String(patient_id));
      const state = await orchestrator.runSwarm({
        patient,
        query: String(query),
        proposedMedications: Array.isArray(proposed_medications)
          ? (proposed_medications as Medication[])
          : [],
        prescriptionText: typeof prescription_text === 'string' ? prescription_text : undefined,
        imageBase64: typeof image_base64 === 'string' ? image_base64 : undefined,
        mimeType: typeof mime_type === 'string' ? mime_type : undefined,
        previousStatuses: store.getPreviousDoseStatuses(String(patient_id)),
        paceMs: 260,
        onTrace: (ev) => writeEvent('trace', ev),
      });
      store.saveState(state);
      writeEvent('complete', state);
    } catch (err) {
      writeEvent('error', { error: err instanceof Error ? err.message : 'Stream failed.' });
    } finally {
      res.end();
    }
  });

  app.post('/api/prescription/ocr', async (req, res) => {
    try {
      const {
        patient_id = DEFAULT_PATIENT_ID,
        raw_text,
        image_base64,
        mime_type = 'image/jpeg',
        auto_apply = false,
      } = req.body || {};

      if (!raw_text && !image_base64) {
        res.status(400).json({ error: 'Provide prescription text or an uploaded prescription image.' });
        return;
      }

      const outcome = await extractPrescriptionWithGeminiOrFallback(
        typeof raw_text === 'string' ? raw_text : undefined,
        typeof image_base64 === 'string' ? image_base64 : undefined,
        typeof mime_type === 'string' ? mime_type : 'image/jpeg',
      );

      let patient = store.getPatient(String(patient_id));
      if (auto_apply && outcome.ocr.extracted_medications.length > 0) {
        for (const m of outcome.ocr.extracted_medications) {
          patient = store.addMedication(String(patient_id), m);
        }
      }

      res.json({
        ocr: outcome.ocr,
        provider: outcome.provider,
        fallback_used: outcome.fallbackUsed,
        notice: outcome.error || null,
        patient,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'OCR failed.' });
    }
  });

  app.post('/api/schedule/shift-timezone', async (req, res) => {
    const {
      patient_id = DEFAULT_PATIENT_ID,
      to_timezone = 'America/New_York',
      offset_delta_hours = -5,
    } = req.body || {};
    const delta = Number(offset_delta_hours);
    if (!Number.isFinite(delta) || delta < -14 || delta > 14) {
      res.status(400).json({ error: 'offset_delta_hours must be between -14 and 14.' });
      return;
    }

    let state = store.getLastState(String(patient_id));
    if (!state) {
      const patient = store.getPatient(String(patient_id));
      state = await orchestrator.runSwarm({
        patient,
        query: 'Build initial chronotherapy schedule.',
      });
      store.saveState(state);
    }
    res.json(computeTimezoneShift(state.schedule, delta, String(to_timezone)));
  });

  app.post('/api/schedule/missed-dose', (req, res) => {
    const { medication_name, scheduled_time = '08:30', hours_late = 4 } = req.body || {};
    if (typeof medication_name !== 'string' || !medication_name.trim()) {
      res.status(400).json({ error: 'medication_name is required.' });
      return;
    }
    const hrs = Number(hours_late);
    if (!Number.isFinite(hrs) || hrs < 0 || hrs > 72) {
      res.status(400).json({ error: 'hours_late must be between 0 and 72.' });
      return;
    }
    res.json(resolveMissedDose(medication_name.trim(), String(scheduled_time), hrs));
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const { patient_id = DEFAULT_PATIENT_ID, query } = req.body || {};
      if (typeof query !== 'string' || !query.trim()) {
        res.status(400).json({ error: 'Message text is required.' });
        return;
      }

      const pid = String(patient_id);
      store.addChatMessage(pid, { role: 'user', content: query.trim() });

      const patient = store.getPatient(pid);
      const state = await orchestrator.runSwarm({
        patient,
        query: query.trim(),
        previousStatuses: store.getPreviousDoseStatuses(pid),
      });
      store.saveState(state);

      const assistantMsg = store.addChatMessage(pid, {
        role: 'assistant',
        content: state.guardrail_verdict.sanitized_guidance || state.care_guidance,
        trace_id: state.trace_id,
        risk_band: state.risk_radar.risk_band,
        human_escalation_required: state.guardrail_verdict.human_escalation_required,
        fallback_used: state.trace_events.some((e) => e.fallback_used),
      });

      res.json({
        message: assistantMsg,
        state,
        history: store.getChatHistory(pid),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Chat execution failed.' });
    }
  });

  app.get('/api/chat', (req, res) => {
    const pid = String(req.query.patient_id || DEFAULT_PATIENT_ID);
    res.json({ history: store.getChatHistory(pid) });
  });

  app.post('/api/logs', (req, res) => {
    const { patient_id = DEFAULT_PATIENT_ID, dose_id, action, note = '' } = req.body || {};
    if (typeof dose_id !== 'string' || !dose_id.trim()) {
      res.status(400).json({ error: 'dose_id is required.' });
      return;
    }
    if (!VALID_DOSE_STATUSES.has(action)) {
      res.status(400).json({ error: 'Invalid dose action.' });
      return;
    }
    const entry = store.logDoseAction(String(patient_id), dose_id, action, String(note));
    res.json({ entry, logs: store.getDoseLogs(), last_state: store.getLastState(String(patient_id)) });
  });

  app.get('/api/logs', (_req, res) => {
    res.json({ logs: store.getDoseLogs() });
  });

  app.get('/api/traces', (_req, res) => {
    res.json({ traces: store.getTraces() });
  });

  // Read-only allowlisted Python FastAPI codebase inspector for judges
  app.get('/api/codebase', (_req, res) => {
    const files = ALLOWLISTED_CODEBASE_FILES.map((name) => {
      const resolved = path.resolve(process.cwd(), name);
      const exists = fs.existsSync(resolved);
      const size = exists ? fs.statSync(resolved).size : 0;
      const lines = exists ? fs.readFileSync(resolved, 'utf-8').split(/\r?\n/).length : 0;
      return { name, exists, size, lines };
    });
    res.json({ files });
  });

  app.get('/api/codebase/:filename', (req, res) => {
    const requested = req.params.filename;
    if (!(ALLOWLISTED_CODEBASE_FILES as readonly string[]).includes(requested)) {
      res.status(404).json({ error: 'Requested file is not available.' });
      return;
    }
    const baseDir = path.resolve(process.cwd());
    const resolved = path.resolve(baseDir, requested);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    res.json({ name: requested, content: fs.readFileSync(resolved, 'utf-8') });
  });

  // Static JSON CORS header for Open Agentic Web files
  app.use((req, res, next) => {
    if (req.path.endsWith('.json')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use('/src/assets', express.static(path.resolve(process.cwd(), 'src/assets')));
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { dotfiles: 'ignore' }));
    app.get('*', (req, res) => {
      if (req.path.endsWith('.json') || req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PilloraCare Multi-Agent Server listening on http://0.0.0.0:${PORT}`);
  });
}

function titleCase(str: string): string {
  return str
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
