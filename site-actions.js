// PilloraCare — Central Source of Truth for Page Operations (Open Agentic Web / agentify-website)
// Shared identically by UI buttons, calm voice commands, and browser agent runtime tools (website_*).

const STORAGE_KEY = 'pilloracare_state_v1';

function createInitialState() {
  return {
    patient: {
      id: 'pat_layla',
      name: 'Layla Al-Mansoor',
      nameAr: 'ليلى المنصور',
      nameFr: 'Layla Al-Mansoor',
      nameEs: 'Layla Al-Mansoor',
      age: 74,
      caregiverName: 'Tariq Al-Mansoor',
      caregiverNameAr: 'طارق المنصور',
      caregiverNameFr: 'Tariq Al-Mansoor',
      caregiverNameEs: 'Tariq Al-Mansoor',
      caregiverRelation: 'Son',
      caregiverRelationAr: 'الابن',
      caregiverRelationFr: 'Fils',
      caregiverRelationEs: 'Hijo',
      caregiverPhone: '+1 (555) 014-8920',
      caregiverNotes: 'Monitor midday hydration with Metformin.',
      caregiverNotesAr: 'مراقبة شرب الماء في منتصف اليوم مع ميتفورمين.',
      caregiverNotesFr: 'Surveiller l’hydratation de midi avec la Metformine.',
      caregiverNotesEs: 'Vigilar la hidratación del mediodía con Metformina.',
    },
    medications: [
      {
        id: 'med_lisinopril',
        name: 'Lisinopril',
        nameAr: 'ليسينوبريل',
        nameFr: 'Lisinopril',
        nameEs: 'Lisinopril',
        dosage: '10 mg',
        time: '08:00',
        instructions: 'Take with a full glass of water',
        instructionsAr: 'يُؤخذ مع كوب كامل من الماء',
        instructionsFr: 'Prendre avec un grand verre d’eau',
        instructionsEs: 'Tomar con un vaso lleno de agua',
        status: 'taken',
        takenAt: '08:06',
        snoozedMinutes: 0,
      },
      {
        id: 'med_metformin',
        name: 'Metformin',
        nameAr: 'ميتفورمين',
        nameFr: 'Metformine',
        nameEs: 'Metformina',
        dosage: '500 mg',
        time: '12:30',
        instructions: 'Take with lunch',
        instructionsAr: 'يُؤخذ مع وجبة الغداء',
        instructionsFr: 'Prendre pendant le déjeuner',
        instructionsEs: 'Tomar con el almuerzo',
        status: 'due',
        takenAt: null,
        snoozedMinutes: 0,
      },
      {
        id: 'med_vitamind',
        name: 'Vitamin D3',
        nameAr: 'فيتامين د3',
        nameFr: 'Vitamine D3',
        nameEs: 'Vitamina D3',
        dosage: '1000 IU',
        time: '14:00',
        instructions: 'Take after midday meal',
        instructionsAr: 'يُؤخذ بعد وجبة منتصف اليوم',
        instructionsFr: 'Prendre après le repas de midi',
        instructionsEs: 'Tomar después de la comida del mediodía',
        status: 'upcoming',
        takenAt: null,
        snoozedMinutes: 0,
      },
      {
        id: 'med_atorvastatin',
        name: 'Atorvastatin',
        nameAr: 'أتورفاستاتين',
        nameFr: 'Atorvastatine',
        nameEs: 'Atorvastatina',
        dosage: '20 mg',
        time: '20:30',
        instructions: 'Take in the evening, with or without food',
        instructionsAr: 'يُؤخذ في المساء، مع أو بدون طعام',
        instructionsFr: 'Prendre le soir, avec ou sans nourriture',
        instructionsEs: 'Tomar por la noche, con o sin alimentos',
        status: 'upcoming',
        takenAt: null,
        snoozedMinutes: 0,
      },
    ],
    alerts: [],
    peerLogs: [],
  };
}

function loadState() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.medications) || !parsed.patient) {
      return createInitialState();
    }
    return {
      patient: { ...createInitialState().patient, ...parsed.patient },
      medications: parsed.medications,
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      peerLogs: Array.isArray(parsed.peerLogs) ? parsed.peerLogs : [],
    };
  } catch {
    return createInitialState();
  }
}

let state = loadState();
let localeContext = {
  language: 'en',
  localeTag: 'en-US',
  placeId: 'auto',
  placeLabel: 'Home Schedule',
  activeSection: 'schedule',
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  localDateFormatted: '',
  localTimeFormatted: '',
};

const listeners = new Set();
let confirmationHandler = null;

export function setLocaleContext(nextContext = {}) {
  localeContext = {
    ...localeContext,
    ...nextContext,
  };
}

export function getLocaleContext() {
  try {
    const now = new Date();
    const locale = localeContext.localeTag || 'en-US';
    const tz = localeContext.timeZone || undefined;
    return {
      ...localeContext,
      localDateFormatted: new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: tz,
      }).format(now),
      localTimeFormatted: new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: tz,
      }).format(now),
    };
  } catch {
    return { ...localeContext };
  }
}

function getCurrentMinutesInContext() {
  try {
    const tz = localeContext.timeZone || undefined;
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: tz,
    }).formatToParts(new Date());
    const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? new Date().getHours());
    const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? new Date().getMinutes());
    return hh * 60 + mm;
  } catch {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }
}

function saveState() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

function notify() {
  saveState();
  const snapshot = getSnapshot();
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore subscriber errors
    }
  }
}

function formatCurrentTime24() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function addMinutesToTime24(timeStr, minutesToAdd) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || '').trim());
  const baseHours = match ? Number(match[1]) : 12;
  const baseMins = match ? Number(match[2]) : 0;
  const total = (baseHours * 60 + baseMins + minutesToAdd) % (24 * 60);
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function sortMedicationsByTime(meds) {
  return [...meds].sort((a, b) => String(a.time).localeCompare(String(b.time)));
}

function computeAdherence(meds) {
  const total = meds.length;
  const taken = meds.filter((m) => m.status === 'taken').length;
  const due = meds.filter((m) => m.status === 'due').length;
  const upcoming = meds.filter((m) => m.status === 'upcoming').length;
  const percent = total > 0 ? Math.round((taken / total) * 100) : 0;
  const nextMed =
    meds.find((m) => m.status === 'due') ||
    meds.find((m) => m.status === 'upcoming') ||
    null;

  return {
    total,
    taken,
    due,
    upcoming,
    percent,
    nextMedication: nextMed
      ? { id: nextMed.id, name: nextMed.name, dosage: nextMed.dosage, time: nextMed.time, status: nextMed.status }
      : null,
  };
}

function localizedMedName(med, lang) {
  if (!med) return '';
  if (lang === 'ar') return med.nameAr || med.name;
  if (lang === 'fr') return med.nameFr || med.name;
  if (lang === 'es') return med.nameEs || med.name;
  return med.name;
}

function localizedMedInstructions(med, lang) {
  if (!med) return '';
  if (lang === 'ar') return med.instructionsAr || med.instructions;
  if (lang === 'fr') return med.instructionsFr || med.instructions;
  if (lang === 'es') return med.instructionsEs || med.instructions;
  return med.instructions;
}

export function computeAdherenceGuardReport(snapshot = getSnapshot()) {
  const ctx = snapshot.context || getLocaleContext();
  const lang = ctx.language || 'en';
  const nowMinutes = getCurrentMinutesInContext();
  const meds = snapshot.medications || [];

  const dueNow = meds.filter((m) => m.status === 'due');
  const overdue = meds.filter((m) => {
    if (m.status !== 'upcoming') return false;
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(m.time || ''));
    if (!match) return false;
    const medMins = Number(match[1]) * 60 + Number(match[2]);
    return medMins < nowMinutes;
  });
  const upcoming = meds.filter((m) => m.status === 'upcoming' && !overdue.includes(m));
  const mealSensitive = meds.filter(
    (m) =>
      m.status !== 'taken' &&
      /(lunch|breakfast|meal|food|غداء|إفطار|طعام|وجبة|déjeuner|repas|almuerzo|comida|desayuno)/i.test(
        `${m.instructions} ${m.instructionsAr || ''} ${m.instructionsFr || ''} ${m.instructionsEs || ''}`
      )
  );

  const nextSteps = [];

  for (const med of dueNow) {
    const name = localizedMedName(med, lang);
    const instr = localizedMedInstructions(med, lang);
    if (lang === 'ar') {
      nextSteps.push(`تناول ${name} (${med.dosage}) الآن — ${instr}.`);
    } else if (lang === 'fr') {
      nextSteps.push(`Prenez ${name} (${med.dosage}) maintenant — ${instr}.`);
    } else if (lang === 'es') {
      nextSteps.push(`Toma ${name} (${med.dosage}) ahora — ${instr}.`);
    } else {
      nextSteps.push(`Take ${name} (${med.dosage}) now — ${instr}.`);
    }
  }

  for (const med of overdue) {
    const name = localizedMedName(med, lang);
    if (lang === 'ar') {
      nextSteps.push(`تنبيه تأخير: فات موعد ${name} (${med.time})، سجّل التناول أو أجّله 30 دقيقة.`);
    } else if (lang === 'fr') {
      nextSteps.push(`Dose en retard : ${name} (${med.time}) est passée — marquez-la prise ou reportez.`);
    } else if (lang === 'es') {
      nextSteps.push(`Dosis retrasada: ${name} (${med.time}) ya pasó — márcala tomada o pospónla.`);
    } else {
      nextSteps.push(`Missed window check: ${name} (${med.time}) passed — mark taken or snooze 30m.`);
    }
  }

  if (nextSteps.length === 0 && upcoming.length > 0) {
    const next = upcoming[0];
    const name = localizedMedName(next, lang);
    const instr = localizedMedInstructions(next, lang);
    if (lang === 'ar') {
      nextSteps.push(`لا توجد جرعات متأخرة. القادمة: ${name} الساعة ${next.time} (${instr}).`);
    } else if (lang === 'fr') {
      nextSteps.push(`Aucun retard. Prochaine prise : ${name} à ${next.time} (${instr}).`);
    } else if (lang === 'es') {
      nextSteps.push(`Sin retrasos. Próxima toma: ${name} a las ${next.time} (${instr}).`);
    } else {
      nextSteps.push(`On track. Next dose: ${name} at ${next.time} (${instr}).`);
    }
  }

  if (mealSensitive.length > 0) {
    const mealNames = mealSensitive.map((m) => localizedMedName(m, lang)).join(', ');
    if (lang === 'ar') {
      nextSteps.push(`ملاحظة الوجبات: ارتبطت أدوية (${mealNames}) بتعليمات الطعام — يُفضل تناولها مع وجبة خفيفة وماء.`);
    } else if (lang === 'fr') {
      nextSteps.push(`Conseil repas : ${mealNames} nécessite une prise avec nourriture et eau.`);
    } else if (lang === 'es') {
      nextSteps.push(`Guía con comidas: ${mealNames} requiere tomarse junto con alimentos y agua.`);
    } else {
      nextSteps.push(`Meal guidance: Pair ${mealNames} with food and water per schedule notes.`);
    }
  }

  if (nextSteps.length === 0) {
    const doneMap = {
      ar: 'تم إنجاز جميع الجرعات المجدولة لهذا اليوم بنجاح.',
      fr: 'Toutes les doses du jour ont été prises conformément au planning.',
      es: 'Todas las dosis programadas para hoy están completadas.',
      en: 'All scheduled doses for today are complete.',
    };
    nextSteps.push(doneMap[lang] || doneMap.en);
  }

  const riskLevel = overdue.length > 0 ? 'attention' : dueNow.length > 0 ? 'due' : 'on_track';

  return {
    riskLevel,
    adherence: snapshot.adherence,
    dueNowCount: dueNow.length,
    overdueCount: overdue.length,
    upcomingCount: upcoming.length,
    mealSensitiveCount: mealSensitive.length,
    dueNow: dueNow.map((m) => ({ id: m.id, name: localizedMedName(m, lang), time: m.time, instructions: localizedMedInstructions(m, lang) })),
    overdue: overdue.map((m) => ({ id: m.id, name: localizedMedName(m, lang), time: m.time })),
    upcoming: upcoming.map((m) => ({ id: m.id, name: localizedMedName(m, lang), time: m.time, instructions: localizedMedInstructions(m, lang) })),
    actionableNextSteps: nextSteps,
    contextSummary: `${ctx.placeLabel} · ${ctx.localDateFormatted} ${ctx.localTimeFormatted}`,
  };
}

function findMedication(args = {}) {
  const idQuery = String(args.medicationId || '').trim().toLowerCase();
  const nameQuery = String(args.medicationName || '').trim().toLowerCase();

  if (idQuery) {
    const byId = state.medications.find((m) => m.id.toLowerCase() === idQuery);
    if (byId) return byId;
  }

  if (nameQuery) {
    const exact = state.medications.find((m) =>
      [m.name, m.nameAr, m.nameFr, m.nameEs]
        .filter(Boolean)
        .some((n) => n.toLowerCase() === nameQuery)
    );
    if (exact) return exact;

    const partial = state.medications.find((m) =>
      [m.name, m.nameAr, m.nameFr, m.nameEs]
        .filter(Boolean)
        .some(
          (n) =>
            n.toLowerCase().includes(nameQuery) ||
            nameQuery.includes(n.toLowerCase())
        )
    );
    if (partial) return partial;
  }

  return null;
}

export function getSnapshot() {
  const medications = sortMedicationsByTime(state.medications).map((m) => ({ ...m }));
  return {
    patient: { ...state.patient },
    medications,
    adherence: computeAdherence(medications),
    alerts: state.alerts.map((a) => ({ ...a })),
    peerLogs: state.peerLogs.map((p) => ({ ...p })),
    context: getLocaleContext(),
  };
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setConfirmationHandler(handler) {
  confirmationHandler = handler;
}

export function resetDemoState() {
  state = createInitialState();
  notify();
  return getSnapshot();
}

export const SITE_ACTIONS = [
  {
    name: 'get_medication_state',
    toolName: 'website_get_medication_state',
    effect: 'read',
    description:
      'Returns current patient profile, daily medications list, adherence status, caregiver contact info, care logs, and the active language and place/section context.',
    inputSchema: {
      type: 'object',
      properties: {
        statusFilter: {
          type: 'string',
          enum: ['all', 'taken', 'due', 'upcoming'],
          description: 'Optional status filter (all, taken, due, or upcoming).',
        },
      },
      additionalProperties: false,
    },
    async execute(args = {}) {
      const snap = getSnapshot();
      const filter = String(args.statusFilter || 'all').toLowerCase();
      const medications =
        filter === 'all'
          ? snap.medications
          : snap.medications.filter((m) => m.status === filter);
      return {
        ok: true,
        context: snap.context,
        patient: snap.patient,
        medications,
        adherence: snap.adherence,
        alerts: snap.alerts,
        peerLogs: snap.peerLogs,
      };
    },
  },
  {
    name: 'analyze_adherence_guard',
    toolName: 'website_analyze_adherence_guard',
    effect: 'read',
    description:
      'Smart Adherence & Schedule Guard that checks due, overdue/missed, and upcoming doses, meal instructions, and adherence status, returning actionable next steps in the active language and region context.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    async execute() {
      const snap = getSnapshot();
      return {
        ok: true,
        context: snap.context,
        guardReport: computeAdherenceGuardReport(snap),
      };
    },
  },
  {
    name: 'mark_dose_taken',
    toolName: 'website_mark_dose_taken',
    effect: 'write',
    description:
      'Marks a medication dose as taken immediately and updates the UI and adherence status.',
    inputSchema: {
      type: 'object',
      properties: {
        medicationId: {
          type: 'string',
          description: 'Unique ID of the medication (e.g., med_metformin).',
        },
        medicationName: {
          type: 'string',
          description: 'Medication name (used when medicationId is not supplied).',
        },
      },
      additionalProperties: false,
    },
    async execute(args = {}) {
      let target = findMedication(args);
      if (!target && !args.medicationId && !args.medicationName) {
        target = state.medications.find((m) => m.status === 'due') || null;
      }
      if (!target) {
        return {
          ok: false,
          error: "Medication not found in today's schedule.",
          availableMedications: state.medications.map((m) => ({
            id: m.id,
            name: m.name,
            status: m.status,
          })),
        };
      }

      const timestamp = formatCurrentTime24();
      target.status = 'taken';
      target.takenAt = timestamp;
      notify();

      const snap = getSnapshot();
      return {
        ok: true,
        context: snap.context,
        updatedMedication: { ...target },
        adherence: snap.adherence,
      };
    },
  },
  {
    name: 'snooze_dose',
    toolName: 'website_snooze_dose',
    effect: 'write',
    description:
      'Reschedules a medication dose forward by a specified number of minutes (default 30) and updates the UI.',
    inputSchema: {
      type: 'object',
      properties: {
        medicationId: {
          type: 'string',
          description: 'Unique ID of the medication.',
        },
        medicationName: {
          type: 'string',
          description: 'Name of the medication.',
        },
        minutes: {
          type: 'integer',
          minimum: 5,
          maximum: 240,
          default: 30,
          description: 'Minutes to snooze/delay the dose (default 30).',
        },
      },
      additionalProperties: false,
    },
    async execute(args = {}) {
      let target = findMedication(args);
      if (!target && !args.medicationId && !args.medicationName) {
        target = state.medications.find((m) => m.status === 'due') || null;
      }
      if (!target) {
        return {
          ok: false,
          error: "Medication not found in today's schedule.",
        };
      }

      const rawMinutes = Number(args.minutes);
      const minutes = Number.isFinite(rawMinutes) && rawMinutes >= 5 ? Math.min(240, Math.round(rawMinutes)) : 30;
      const previousTime = target.time;
      target.time = addMinutesToTime24(target.time, minutes);
      target.snoozedMinutes = (target.snoozedMinutes || 0) + minutes;
      if (target.status === 'due') {
        target.status = 'upcoming';
      }
      notify();

      const snap = getSnapshot();
      return {
        ok: true,
        context: snap.context,
        previousTime,
        minutesSnoozed: minutes,
        updatedMedication: { ...target },
        adherence: snap.adherence,
      };
    },
  },
  {
    name: 'add_medication_reminder',
    toolName: 'website_add_medication_reminder',
    effect: 'write',
    description:
      'Adds a new medication with name, dosage, scheduled time, and instructions to the daily schedule.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Medication name (e.g., Aspirin).',
        },
        dosage: {
          type: 'string',
          description: 'Dosage strength (e.g., 81 mg).',
        },
        time: {
          type: 'string',
          description: 'Scheduled 24-hour time HH:MM (e.g., 09:00).',
        },
        instructions: {
          type: 'string',
          description: 'Care or meal guidance (e.g., Take after breakfast).',
        },
      },
      required: ['name', 'dosage', 'time'],
      additionalProperties: false,
    },
    async execute(args = {}) {
      const name = String(args.name || '').trim();
      const dosage = String(args.dosage || '').trim();
      const timeRaw = String(args.time || '').trim();
      const instructions = String(args.instructions || 'Take as prescribed').trim();

      if (!name || !dosage || !timeRaw) {
        return {
          ok: false,
          error: 'Medication name, dosage, and scheduled time are required.',
        };
      }

      const normalizedTime = /^\d{1,2}:\d{2}$/.test(timeRaw)
        ? timeRaw.padStart(5, '0')
        : '09:00';

      const id = `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const newMed = {
        id,
        name,
        nameAr: name,
        nameFr: name,
        nameEs: name,
        dosage,
        time: normalizedTime,
        instructions,
        instructionsAr: instructions,
        instructionsFr: instructions,
        instructionsEs: instructions,
        status: 'upcoming',
        takenAt: null,
        snoozedMinutes: 0,
      };

      state.medications.push(newMed);
      state.medications = sortMedicationsByTime(state.medications);
      notify();

      const snap = getSnapshot();
      return {
        ok: true,
        context: snap.context,
        addedMedication: { ...newMed },
        adherence: snap.adherence,
      };
    },
  },
  {
    name: 'send_caregiver_alert',
    toolName: 'website_send_caregiver_alert',
    effect: 'irreversible',
    requiresConfirmation: true,
    description:
      'Sends an urgent caregiver alert/escalation. Because its effect is irreversible, it always requires explicit confirmation in a browser dialog before executing.',
    inputSchema: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Reason for alerting the primary caregiver.',
        },
        urgency: {
          type: 'string',
          enum: ['normal', 'urgent'],
          default: 'urgent',
          description: 'Urgency level of the escalation.',
        },
      },
      required: ['reason'],
      additionalProperties: false,
    },
    async execute(args = {}, context = {}) {
      const reason = String(args.reason || '').trim() || 'Patient requested caregiver check-in';
      const urgency = args.urgency === 'normal' ? 'normal' : 'urgent';

      if (context.confirmedByUser !== true) {
        if (typeof confirmationHandler !== 'function') {
          return {
            ok: false,
            cancelled: true,
            confirmed: false,
            error: 'No confirmation dialog handler registered for irreversible action.',
          };
        }
        const confirmed = await confirmationHandler({
          actionName: 'send_caregiver_alert',
          toolName: 'website_send_caregiver_alert',
          effect: 'irreversible',
          isPeerDelegation: false,
          args: { reason, urgency, recipient: state.patient.caregiverName },
        });
        if (!confirmed) {
          return {
            ok: false,
            cancelled: true,
            confirmed: false,
            message: 'Caregiver alert cancelled by user confirmation dialog.',
          };
        }
      }

      const currentContext = getLocaleContext();
      const sentAt =
        currentContext.localTimeFormatted ||
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const alertEntry = {
        id: `alert_${Date.now().toString(36)}`,
        reason,
        urgency,
        recipient: state.patient.caregiverName,
        recipientPhone: state.patient.caregiverPhone,
        placeLabel: currentContext.placeLabel,
        sentAt,
        isoTimestamp: new Date().toISOString(),
      };

      state.alerts.unshift(alertEntry);
      notify();

      return {
        ok: true,
        confirmed: true,
        context: currentContext,
        alert: { ...alertEntry },
      };
    },
  },
  {
    name: 'delegate_pharmacy_care',
    toolName: 'website_delegate_pharmacy_care',
    effect: 'irreversible',
    requiresConfirmation: true,
    peerTarget: 'community_pharmacy_agent',
    description:
      'Delegates a medication availability check or demo prescription refill request to the linked Community Pharmacy / Clinic Agent peer. Displays a Visitor Consent Card first and sends only minimal request text (never API keys or private credentials).',
    inputSchema: {
      type: 'object',
      properties: {
        taskType: {
          type: 'string',
          enum: ['check_availability', 'request_refill'],
          default: 'request_refill',
          description: 'check_availability or request_refill.',
        },
        medicationName: {
          type: 'string',
          description: 'Medication name for the pharmacy request.',
        },
        note: {
          type: 'string',
          description: 'Minimal non-sensitive request text.',
        },
      },
      required: ['taskType', 'medicationName'],
      additionalProperties: false,
    },
    async execute(args = {}, context = {}) {
      const taskType = args.taskType === 'check_availability' ? 'check_availability' : 'request_refill';
      const med = findMedication({ medicationName: args.medicationName }) ||
        state.medications.find((m) => m.status === 'due') ||
        state.medications[0];
      const medicationName = String(args.medicationName || med?.name || 'Metformin').trim();
      const currentContext = getLocaleContext();

      // Strictly minimal payload — zero API keys, zero phone numbers, zero private credentials
      const minimalPayload = {
        taskType,
        medicationName,
        regionContext: currentContext.placeLabel,
        requestText: String(
          args.note ||
            (taskType === 'check_availability'
              ? `Check local stock availability for ${medicationName}`
              : `Request demo prescription refill for ${medicationName}`)
        ).slice(0, 140),
      };

      if (context.confirmedByUser !== true) {
        if (typeof confirmationHandler !== 'function') {
          return {
            ok: false,
            cancelled: true,
            confirmed: false,
            error: 'Visitor consent handler is required before delegating to a peer agent.',
          };
        }
        const confirmed = await confirmationHandler({
          actionName: 'delegate_pharmacy_care',
          toolName: 'website_delegate_pharmacy_care',
          effect: 'irreversible',
          isPeerDelegation: true,
          peerName: 'Community Pharmacy / Clinic Agent',
          peerNetwork: './peers/community-pharmacy.network.json',
          args: minimalPayload,
        });
        if (!confirmed) {
          return {
            ok: false,
            cancelled: true,
            confirmed: false,
            message: 'Peer delegation declined by visitor consent card.',
          };
        }
      }

      // Load peer descriptor to verify alignment (pure static JSON fetch)
      let peerMeta = { name: 'community_pharmacy_agent' };
      try {
        const res = await fetch('./peers/community-pharmacy.network.json', { cache: 'no-store' });
        if (res.ok) {
          const parsed = await res.json();
          if (parsed?.metadata) peerMeta = parsed.metadata;
        }
      } catch {
        // Offline/static fallback
      }

      const ticketId = `RX-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      const timestamp =
        currentContext.localTimeFormatted ||
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const peerResponse =
        taskType === 'check_availability'
          ? {
              status: 'in_stock',
              pharmacyName: 'Al-Shifa Community Pharmacy',
              estimatedReady: 'Available today for pickup',
              ticketId,
            }
          : {
              status: 'refill_queued_demo',
              pharmacyName: 'Al-Shifa Community Pharmacy',
              estimatedReady: 'Ready for caregiver pickup within 2 hours (Demo)',
              ticketId,
            };

      const logEntry = {
        id: `peer_${Date.now().toString(36)}`,
        peerAgent: peerMeta.name || 'community_pharmacy_agent',
        pharmacyName: peerResponse.pharmacyName,
        estimatedReady: peerResponse.estimatedReady,
        taskType,
        medicationName,
        minimalRequestText: minimalPayload.requestText,
        ticketId,
        status: peerResponse.status,
        placeLabel: currentContext.placeLabel,
        timestamp,
      };

      state.peerLogs.unshift(logEntry);
      notify();

      return {
        ok: true,
        confirmed: true,
        peerConsentGranted: true,
        peerAgent: peerMeta.name || 'community_pharmacy_agent',
        minimalPayloadSent: minimalPayload,
        peerResponse,
        careLogEntry: { ...logEntry },
        context: currentContext,
      };
    },
  },
];

export function getActionByName(actionName) {
  return SITE_ACTIONS.find((a) => a.name === actionName) || null;
}

export function getActionByToolName(toolName) {
  return SITE_ACTIONS.find((a) => a.toolName === toolName) || null;
}

export function getOpenAITools() {
  return SITE_ACTIONS.map((action) => ({
    type: 'function',
    function: {
      name: action.toolName,
      description: `${action.description} [effect: ${action.effect}]`,
      parameters: action.inputSchema,
    },
  }));
}

export async function executeAction(actionName, args = {}, context = {}) {
  const action = getActionByName(actionName);
  if (!action) {
    return { ok: false, error: `Unknown action: ${actionName}` };
  }
  return action.execute(args, context);
}
