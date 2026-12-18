// PilloraCare — Browser Agent Runtime (Open Agentic Web / agentify-website)
// Loads agent-manifest.json, pilloracare.network.json, and allowed_peers,
// dispatches website_* tool calls against site-actions.js, enforces irreversible/peer consent dialogs,
// redacts any credential-like strings from traces, and adapts to active language & place context.

import {
  SITE_ACTIONS,
  getActionByToolName,
  getOpenAITools,
  executeAction,
  getLocaleContext,
} from '../site-actions.js';

const SETTINGS_STORAGE_KEY = 'pilloracare_llm_settings_v1';

export const PROVIDER_PRESETS = {
  demo: {
    id: 'demo',
    label: 'Demo Mode (No API Key)',
    baseUrl: '',
    defaultModel: 'local-demo-agent',
  },
  otari: {
    id: 'otari',
    label: 'Otari',
    baseUrl: 'https://api.otari.ai/api/v1',
    defaultModel: 'alibaba/qwen3.8-flash',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    baseUrl: '',
    defaultModel: '',
  },
};

function sanitizeTraceValue(value, activeApiKey = '') {
  if (typeof value === 'string') {
    let sanitized = value
      .replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
      .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
      .replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED_TOKEN]');
    if (activeApiKey && activeApiKey.length >= 4 && sanitized.includes(activeApiKey)) {
      sanitized = sanitized.split(activeApiKey).join('[REDACTED_KEY]');
    }
    return sanitized;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeTraceValue(item, activeApiKey));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/api.?key|secret|token|authorization|password/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeTraceValue(v, activeApiKey);
      }
    }
    return out;
  }
  return value;
}

function getLocalizedMedName(med, lang) {
  if (!med) return '';
  if (lang === 'ar') return med.nameAr || med.name;
  if (lang === 'fr') return med.nameFr || med.name;
  if (lang === 'es') return med.nameEs || med.name;
  return med.name;
}

function getLocalizedMedInstructions(med, lang) {
  if (!med) return '';
  if (lang === 'ar') return med.instructionsAr || med.instructions;
  if (lang === 'fr') return med.instructionsFr || med.instructions;
  if (lang === 'es') return med.instructionsEs || med.instructions;
  return med.instructions;
}

function detectResponseLanguage(text, activeLang) {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  return ['en', 'ar', 'fr', 'es'].includes(activeLang) ? activeLang : 'en';
}

export class PilloraAgentRuntime {
  constructor() {
    this.manifest = null;
    this.network = null;
    this.peerNetworks = {};
    this.traceLog = [];
    this.confirmHandler = null;
    this.settings = this.loadSettings();
  }

  setConfirmHandler(handler) {
    this.confirmHandler = handler;
  }

  loadSettings() {
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) {
        return {
          provider: 'demo',
          baseUrl: '',
          model: 'local-demo-agent',
          apiKey: '',
        };
      }
      const parsed = JSON.parse(raw);
      return {
        provider: parsed.provider || 'demo',
        baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
        model: typeof parsed.model === 'string' ? parsed.model : 'alibaba/qwen3.8-flash',
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      };
    } catch {
      return {
        provider: 'demo',
        baseUrl: '',
        model: 'local-demo-agent',
        apiKey: '',
      };
    }
  }

  saveSettings(nextSettings) {
    this.settings = {
      provider: nextSettings.provider || 'demo',
      baseUrl: (nextSettings.baseUrl || '').trim(),
      model: (nextSettings.model || '').trim(),
      apiKey: (nextSettings.apiKey || '').trim(),
    };
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage failures
    }
    return { ...this.settings };
  }

  async init() {
    const [manifestRes, networkRes, pharmacyRes] = await Promise.allSettled([
      fetch('./agent-manifest.json', { cache: 'no-store' }),
      fetch('./pilloracare.network.json', { cache: 'no-store' }),
      fetch('./peers/community-pharmacy.network.json', { cache: 'no-store' }),
    ]);

    if (manifestRes.status === 'fulfilled' && manifestRes.value.ok) {
      this.manifest = await manifestRes.value.json();
    } else {
      this.manifest = {
        name: 'pilloracare_network',
        front_man: 'pilloracare_assistant',
        hocon: './pilloracare.network.json',
        allowed_peers: [
          {
            name: 'community_pharmacy_agent',
            network: './peers/community-pharmacy.network.json',
          },
        ],
        actions: SITE_ACTIONS.map((a) => ({
          name: a.name,
          toolName: a.toolName,
          description: a.description,
          effect: a.effect,
          inputSchema: a.inputSchema,
        })),
      };
    }

    if (networkRes.status === 'fulfilled' && networkRes.value.ok) {
      this.network = await networkRes.value.json();
    } else {
      this.network = {
        metadata: {
          description:
            'Ask about daily medication schedules, run adherence guard, mark doses taken, snooze doses, add reminders, delegate pharmacy checks, or trigger a caregiver alert in PilloraCare.',
        },
        tools: [
          {
            name: 'pilloracare_assistant',
            instructions:
              'Ground all facts strictly in website_* tool results and conversation messages.',
            tools: SITE_ACTIONS.map((a) => a.toolName),
          },
        ],
      };
    }

    if (pharmacyRes.status === 'fulfilled' && pharmacyRes.value.ok) {
      this.peerNetworks.community_pharmacy_agent = await pharmacyRes.value.json();
    }

    return { manifest: this.manifest, network: this.network, peerNetworks: this.peerNetworks };
  }

  getResolvedAgentNetworkDoc() {
    return {
      manifest: this.manifest,
      network: this.network,
      allowedPeerNetworks: this.peerNetworks,
      exposedWebsiteTools: getOpenAITools(),
      activeContext: getLocaleContext(),
    };
  }

  async dispatchToolCall(toolName, rawArgs) {
    const started = performance.now();
    const action = getActionByToolName(toolName);

    let args = {};
    if (typeof rawArgs === 'string') {
      try {
        args = rawArgs.trim() ? JSON.parse(rawArgs) : {};
      } catch {
        args = {};
      }
    } else if (rawArgs && typeof rawArgs === 'object') {
      args = rawArgs;
    }

    if (!action) {
      const errorResult = { ok: false, error: `Unknown website tool: ${toolName}` };
      const traceItem = {
        id: `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        toolName,
        actionName: toolName.replace(/^website_/, ''),
        effect: 'unknown',
        args: sanitizeTraceValue(args, this.settings?.apiKey),
        confirmationRequired: false,
        confirmed: null,
        peerTarget: null,
        result: sanitizeTraceValue(errorResult, this.settings?.apiKey),
        timestamp: new Date().toISOString(),
        durationMs: Math.round(performance.now() - started),
      };
      this.traceLog.unshift(traceItem);
      return { result: errorResult, traceItem };
    }

    const confirmationRequired = action.effect === 'irreversible' || action.requiresConfirmation === true;
    const isPeerDelegation = action.name === 'delegate_pharmacy_care';
    let confirmed = null;
    let result;

    if (confirmationRequired) {
      if (typeof this.confirmHandler !== 'function') {
        confirmed = false;
        result = {
          ok: false,
          cancelled: true,
          confirmed: false,
          error: 'Irreversible/consent action blocked: no confirmation dialog handler available.',
        };
      } else {
        const confirmPayload = isPeerDelegation
          ? {
              toolName: action.toolName,
              actionName: action.name,
              effect: action.effect,
              isPeerDelegation: true,
              peerName: 'Community Pharmacy / Clinic Agent',
              peerNetwork: './peers/community-pharmacy.network.json',
              args: {
                taskType: args.taskType === 'check_availability' ? 'check_availability' : 'request_refill',
                medicationName: args.medicationName || 'Metformin',
                regionContext: getLocaleContext().placeLabel,
                requestText:
                  args.note ||
                  `${args.taskType === 'check_availability' ? 'Check stock' : 'Request demo refill'} for ${args.medicationName || 'Metformin'}`,
              },
            }
          : {
              toolName: action.toolName,
              actionName: action.name,
              effect: action.effect,
              isPeerDelegation: false,
              args,
            };

        confirmed = await this.confirmHandler(confirmPayload);
        if (!confirmed) {
          result = {
            ok: false,
            cancelled: true,
            confirmed: false,
            message: isPeerDelegation
              ? 'Visitor declined peer delegation consent card.'
              : 'User declined confirmation for irreversible action.',
          };
        } else {
          result = await executeAction(action.name, args, { confirmedByUser: true });
        }
      }
    } else {
      result = await executeAction(action.name, args, { confirmedByUser: false });
    }

    const traceItem = {
      id: `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      toolName: action.toolName,
      actionName: action.name,
      effect: action.effect,
      args: sanitizeTraceValue(args, this.settings?.apiKey),
      confirmationRequired,
      confirmed,
      peerTarget: isPeerDelegation ? 'community_pharmacy_agent' : null,
      result: sanitizeTraceValue(result, this.settings?.apiKey),
      timestamp: new Date().toISOString(),
      durationMs: Math.round(performance.now() - started),
    };
    this.traceLog.unshift(traceItem);
    return { result, traceItem };
  }

  getAssistantInstructions(language = 'en') {
    const frontMan =
      this.network?.tools?.find((t) => t.name === (this.manifest?.front_man || 'pilloracare_assistant')) ||
      this.network?.tools?.[0];
    const baseInstructions =
      frontMan?.instructions ||
      'You are the PilloraCare companion. Use website_* tools for all medication and caregiver actions.';

    const ctx = getLocaleContext();
    const langMap = {
      ar: 'Respond in calm, warm, respectful Arabic suitable for an older adult and their caregiver.',
      fr: 'Respond in calm, warm, respectful French suitable for an older adult and their caregiver.',
      es: 'Respond in calm, warm, respectful Spanish suitable for an older adult and their caregiver.',
      en: 'Respond in calm, warm, clear English suitable for an older adult and their caregiver.',
    };

    return `${baseInstructions}\n\n${langMap[language] || langMap.en}\nActive context: place="${ctx.placeLabel}" (${ctx.localeTag}), active_section="${ctx.activeSection}", local_time="${ctx.localTimeFormatted}". Never mention or repeat any API keys.`;
  }

  async runTurn({ userMessage, history = [], language = 'en' }) {
    if (this.settings.provider === 'demo' || !this.settings.apiKey) {
      if (this.settings.provider !== 'demo' && !this.settings.apiKey) {
        const missingKeyMsg = {
          ar: 'يرجى إدخال مفتاح API في إعدادات نموذج الذكاء الاصطناعي أو التبديل إلى الوضع التجريبي للاختبار الفوري.',
          fr: 'Veuillez saisir une clé API dans les paramètres du modèle ou passer en mode démo sans clé.',
          es: 'Ingresa una clave API en la configuración del modelo o cambia al Modo Demo sin clave.',
          en: 'Please enter an API key in AI Model Settings or switch to Demo Mode (No API Key) to test immediately.',
        };
        return {
          text: missingKeyMsg[language] || missingKeyMsg.en,
          toolTraces: [],
        };
      }
      return this.runDemoTurn({ userMessage, language });
    }

    return this.runByoLlmTurn({ userMessage, history, language });
  }

  async runByoLlmTurn({ userMessage, history, language }) {
    const baseUrl = (this.settings.baseUrl || PROVIDER_PRESETS[this.settings.provider]?.baseUrl || '').replace(/\/$/, '');
    const model = this.settings.model || PROVIDER_PRESETS[this.settings.provider]?.defaultModel;

    if (!baseUrl || !model) {
      throw new Error('Please specify both an API base URL and a model ID in AI Model Settings.');
    }

    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
    const systemPrompt = this.getAssistantInstructions(language);

    const messages = [
      { role: 'system', content: systemPrompt },
      ...history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-8)
        .map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: userMessage },
    ];

    const tools = getOpenAITools();
    const turnTraces = [];

    for (let step = 0; step < 5; step++) {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.settings.apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          tools,
          tool_choice: 'auto',
          temperature: 0.2,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Provider HTTP ${res.status}: ${errText.slice(0, 200) || res.statusText}`);
      }

      const data = await res.json();
      const msg = data?.choices?.[0]?.message;
      if (!msg) {
        throw new Error('Provider returned an empty response.');
      }

      const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      if (toolCalls.length === 0) {
        return {
          text: msg.content || '',
          toolTraces: turnTraces,
        };
      }

      messages.push({
        role: 'assistant',
        content: msg.content || null,
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        const toolName = tc?.function?.name || '';
        const rawArgs = tc?.function?.arguments || '{}';
        const { result, traceItem } = await this.dispatchToolCall(toolName, rawArgs);
        turnTraces.push(traceItem);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(result),
        });
      }
    }

    const fallbackDone = {
      ar: 'تم تنفيذ الإجراءات المطلوبة. هل هناك أي شيء آخر تود التحقق منه؟',
      fr: 'J’ai effectué les actions demandées. Souhaitez-vous vérifier autre chose ?',
      es: 'He completado las acciones solicitadas. ¿Deseas revisar algo más?',
      en: 'I have completed the requested actions. Is there anything else you would like to check?',
    };
    return {
      text: fallbackDone[language] || fallbackDone.en,
      toolTraces: turnTraces,
    };
  }

  async runDemoTurn({ userMessage, language }) {
    const text = String(userMessage || '').trim();
    const lower = text.toLowerCase();
    const lang = detectResponseLanguage(text, language);
    const turnTraces = [];

    // 1. Out-of-scope clinical boundaries check
    if (
      /\b(diagnose|diagnosis|prescribe|cancer|chest pain emergency|call 911|999|diagnostiquer|diagnosticar|recetar)\b/i.test(lower) ||
      /(تشخيص|وصفة طبية|تغيير الجرعة طبيا|اتصل بالإسعاف)/.test(text)
    ) {
      const boundaryCopy = {
        ar: 'لا أستطيع تقديم تشخيص طبي أو تعديل الوصفات الطبية أو الاتصال بخدمات الطوارئ الخارجية مباشرة. يمكنني مساعدتك في متابعة جدول الأدوية اليومي أو إرسال تنبيه عاجل إلى مقدم الرعاية الأساسي.',
        fr: 'Je ne peux pas poser de diagnostic médical, modifier une ordonnance ni appeler les services d’urgence. Je peux vérifier votre planning, enregistrer une prise ou alerter votre proche aidant.',
        es: 'No puedo ofrecer diagnósticos médicos, cambiar recetas ni llamar a emergencias directamente. Puedo revisar tu horario diario, registrar dosis o enviar una alerta a tu cuidador.',
        en: "I cannot provide medical diagnoses, change prescriptions clinically, or contact external emergency services directly. I can check today's medication schedule, run the adherence guard, update dose statuses, or send an urgent alert to your primary caregiver.",
      };
      return { text: boundaryCopy[lang] || boundaryCopy.en, toolTraces: [] };
    }

    // 2. Peer Pharmacy / Clinic Agent Delegation (requires Visitor Consent Card)
    const wantsPharmacy =
      /\b(pharmacy|refill|stock|availability|clinic|pharmacie|renouvellement|disponibilité|farmacia|reposición|disponibilidad)\b/i.test(lower) ||
      /(صيدلية|إعادة صرف|توافر|عيادة|طلب تجديد)/.test(text);

    if (wantsPharmacy) {
      const stateCheck = await this.dispatchToolCall('website_get_medication_state', {});
      turnTraces.push(stateCheck.traceItem);
      const meds = stateCheck.result.medications || [];
      const matched =
        meds.find(
          (m) =>
            lower.includes(m.name.toLowerCase()) ||
            (m.nameFr && lower.includes(m.nameFr.toLowerCase())) ||
            (m.nameEs && lower.includes(m.nameEs.toLowerCase())) ||
            (m.nameAr && text.includes(m.nameAr))
        ) ||
        meds.find((m) => m.status === 'due') ||
        meds[0];

      const taskType = /\b(stock|available|availability|check|disponibilité|disponibilidad)\b/i.test(lower) || /(توافر|فحص)/.test(text)
        ? 'check_availability'
        : 'request_refill';
      const medLabel = matched?.name || 'Metformin';

      const { result, traceItem } = await this.dispatchToolCall('website_delegate_pharmacy_care', {
        taskType,
        medicationName: medLabel,
        note:
          taskType === 'check_availability'
            ? `Check availability for ${medLabel}`
            : `Request demo refill for ${medLabel}`,
      });
      turnTraces.push(traceItem);

      if (result.cancelled) {
        const declineMap = {
          ar: 'تم رفض التفويض لوكيل الصيدلية في بطاقة موافقة الزائر. لم يتم إرسال أي بيانات خارجية.',
          fr: 'La délégation vers l’agent pharmacie a été refusée sur la carte de consentement. Aucune donnée n’a été transmise.',
          es: 'La delegación al agente de farmacia fue rechazada en la tarjeta de consentimiento. No se envió nada.',
          en: 'Peer delegation to the Community Pharmacy Agent was declined on the Visitor Consent Card. No request was sent.',
        };
        return { text: declineMap[lang] || declineMap.en, toolTraces: turnTraces };
      }

      const ticket = result.peerResponse?.ticketId || 'RX-DEMO';
      const pharmacy = result.peerResponse?.pharmacyName || 'Community Pharmacy';
      const ready = result.peerResponse?.estimatedReady || '';
      const okMap = {
        ar: `بعد موافقتك، تم التفويض إلى وكيل الصيدلية (${pharmacy}) دون إرسال أي مفاتيح أو بيانات خاصة. رقم المتابعة: ${ticket}.`,
        fr: `Avec votre consentement, la demande a été transmise à ${pharmacy} sans clé API ni donnée privée. Référence : ${ticket}.`,
        es: `Con tu consentimiento, la solicitud se envió a ${pharmacy} sin claves API ni credenciales. Referencia: ${ticket}.`,
        en: `With your consent, the minimal request for ${medLabel} was delegated to ${pharmacy} (no API keys or private credentials sent). Status: ${ready} · Reference ${ticket}.`,
      };
      return { text: okMap[lang] || okMap.en, toolTraces: turnTraces };
    }

    // 3. Irreversible Caregiver Alert intent
    const wantsAlertEn =
      /\b(alert|escalate|notify caregiver|urgent|dizzy|fell|help caregiver|caregiver)\b/i.test(lower) &&
      /\b(send|alert|notify|escalate|urgent|help|dizzy|fell|check)\b/i.test(lower);
    const wantsAlertAr = /(تنبيه|أبلغ|إشعار|عاجل).*(مقدم الرعاية|طارق)/.test(text) || (/مقدم الرعاية/.test(text) && /(تنبيه|عاجل|أرسل)/.test(text));
    const wantsAlertFr = /(alerte|prévenir|notifier|urgent).*(aidant|soignant|proche)/i.test(lower);
    const wantsAlertEs = /(alerta|avisar|notificar|urgente).*(cuidador)/i.test(lower);

    if (wantsAlertEn || wantsAlertAr || wantsAlertFr || wantsAlertEs) {
      const reason = text.length > 6 ? text : 'Patient requested urgent caregiver check-in';
      const { result, traceItem } = await this.dispatchToolCall('website_send_caregiver_alert', {
        reason,
        urgency: 'urgent',
      });
      turnTraces.push(traceItem);

      if (result.cancelled) {
        const cancelCopy = {
          ar: 'تم إلغاء التنبيه بناءً على اختيارك. لم يتم إرسال أي إشعار إلى مقدم الرعاية.',
          fr: 'L’alerte au proche aidant a été annulée. Aucune notification n’a été envoyée.',
          es: 'La alerta al cuidador se canceló en la confirmación. No se envió ninguna notificación.',
          en: 'The caregiver alert was cancelled at confirmation. No notification was sent.',
        };
        return { text: cancelCopy[lang] || cancelCopy.en, toolTraces: turnTraces };
      }

      const sentCopy = {
        ar: `تم إرسال تنبيه عاجل إلى مقدم الرعاية (${result.alert.recipient}) عند الساعة ${result.alert.sentAt}.`,
        fr: `Alerte urgente envoyée à ${result.alert.recipient} à ${result.alert.sentAt}.`,
        es: `Alerta urgente enviada a ${result.alert.recipient} a las ${result.alert.sentAt}.`,
        en: `Urgent alert sent to ${result.alert.recipient} at ${result.alert.sentAt}.`,
      };
      return { text: sentCopy[lang] || sentCopy.en, toolTraces: turnTraces };
    }

    // 4. Smart Adherence & Schedule Guard intent
    if (
      /\b(guard|adherence|risk|missed|overdue|meal|next steps|observance|retard|adherencia|retraso)\b/i.test(lower) ||
      /(حارس الالتزام|الالتزام|فائتة|تأخير|الخطوات التالية|وجبة)/.test(text)
    ) {
      const { result, traceItem } = await this.dispatchToolCall('website_analyze_adherence_guard', {});
      turnTraces.push(traceItem);
      const guard = result.guardReport;
      const stepsText = (guard?.actionableNextSteps || []).join('\n• ');
      const guardHeader = {
        ar: `تقرير حارس الالتزام (${guard.contextSummary}) — الالتزام اليوم: ${guard.adherence.percent}%:\n• ${stepsText}`,
        fr: `Analyse d’observance (${guard.contextSummary}) — ${guard.adherence.percent}% aujourd’hui :\n• ${stepsText}`,
        es: `Guardia de adherencia (${guard.contextSummary}) — ${guard.adherence.percent}% hoy:\n• ${stepsText}`,
        en: `Adherence Guard (${guard.contextSummary}) — ${guard.adherence.percent}% today:\n• ${stepsText}`,
      };
      return { text: guardHeader[lang] || guardHeader.en, toolTraces: turnTraces };
    }

    // 5. Add medication reminder intent
    if (
      /\b(add|new|create|remind|ajouter|rappel|añadir|agregar|recordatorio)\b/i.test(lower) ||
      /(أضف|إضافة|تذكير جديد)/.test(text)
    ) {
      const timeMatch = text.match(/\b(\d{1,2}:\d{2})\b/);
      const dosageMatch = text.match(/(\d+\s*(?:mg|mcg|iu|ml|ملغ|وحدة))/i);
      const afterMatch = text.match(/\b(?:after|with|before|après|avec|después|con)\s+([a-zA-ZÀ-ÿ\s]{3,32})/i);

      let medName = 'Aspirin';
      const namedMatch = text.match(/(?:add|remind(?:er)?(?:\s+for)?|ajouter|añadir|agregar|أضف)\s+([A-Za-zÀ-ÿ\u0600-\u06FF]+(?:\s+[A-Za-z0-9]+)?)/i);
      if (namedMatch && namedMatch[1]) {
        medName = namedMatch[1].replace(/\b(at|with|after|before|for|à|avec|a|con|mg|iu)\b/gi, '').trim() || 'Aspirin';
      }

      const time = timeMatch ? timeMatch[1].padStart(5, '0') : '09:00';
      const dosage = dosageMatch ? dosageMatch[1] : '81 mg';
      const defaultInstr = {
        ar: 'يُؤخذ بعد الطعام',
        fr: 'Prendre après le petit-déjeuner',
        es: 'Tomar después del desayuno',
        en: 'Take after breakfast',
      };
      const instructions = afterMatch ? afterMatch[0].trim() : defaultInstr[lang] || defaultInstr.en;

      const { result, traceItem } = await this.dispatchToolCall('website_add_medication_reminder', {
        name: medName,
        dosage,
        time,
        instructions,
      });
      turnTraces.push(traceItem);

      if (!result.ok) {
        return { text: result.error || 'Could not add medication reminder.', toolTraces: turnTraces };
      }

      const addedCopy = {
        ar: `تمت إضافة ${result.addedMedication.name} (${result.addedMedication.dosage}) الساعة ${result.addedMedication.time}. ${result.addedMedication.instructions}.`,
        fr: `${result.addedMedication.name} (${result.addedMedication.dosage}) ajouté à ${result.addedMedication.time}. ${result.addedMedication.instructions}.`,
        es: `Se añadió ${result.addedMedication.name} (${result.addedMedication.dosage}) a las ${result.addedMedication.time}. ${result.addedMedication.instructions}.`,
        en: `Added ${result.addedMedication.name} (${result.addedMedication.dosage}) at ${result.addedMedication.time}. ${result.addedMedication.instructions}.`,
      };
      return { text: addedCopy[lang] || addedCopy.en, toolTraces: turnTraces };
    }

    // 6. Snooze dose intent
    if (
      /\b(snooze|delay|later|postpone|reschedule|reporter|décaler|posponer|aplazar)\b/i.test(lower) ||
      /(غفوة|أجّل|تأجيل)/.test(text)
    ) {
      const stateCheck = await this.dispatchToolCall('website_get_medication_state', {});
      turnTraces.push(stateCheck.traceItem);

      const minsMatch = text.match(/(\d+)\s*(?:min|minutes|m|دقيقة|دقائق)/i);
      const minutes = minsMatch ? Number(minsMatch[1]) : 30;
      const meds = stateCheck.result.medications || [];
      const matched =
        meds.find(
          (m) =>
            lower.includes(m.name.toLowerCase()) ||
            (m.nameFr && lower.includes(m.nameFr.toLowerCase())) ||
            (m.nameEs && lower.includes(m.nameEs.toLowerCase())) ||
            (m.nameAr && text.includes(m.nameAr))
        ) ||
        meds.find((m) => m.status === 'due') ||
        meds.find((m) => m.status === 'upcoming');

      if (!matched) {
        const noneCopy = {
          ar: 'لا توجد جرعات مستحقة أو قادمة يمكن تأجيلها حالياً.',
          fr: 'Aucune dose due ou à venir à reporter pour le moment.',
          es: 'No hay dosis pendientes o próximas para posponer en este momento.',
          en: 'There are no due or upcoming doses available to snooze right now.',
        };
        return { text: noneCopy[lang] || noneCopy.en, toolTraces: turnTraces };
      }

      const { result, traceItem } = await this.dispatchToolCall('website_snooze_dose', {
        medicationId: matched.id,
        minutes,
      });
      turnTraces.push(traceItem);

      const mLabel = getLocalizedMedName(result.updatedMedication, lang);
      const snoozeCopy = {
        ar: `تم تأجيل جرعة ${mLabel} بمقدار ${result.minutesSnoozed} دقيقة إلى الساعة ${result.updatedMedication.time}.`,
        fr: `La dose de ${mLabel} a été reportée de ${result.minutesSnoozed} minutes à ${result.updatedMedication.time}.`,
        es: `Se pospuso ${mLabel} ${result.minutesSnoozed} minutos hasta las ${result.updatedMedication.time}.`,
        en: `Snoozed ${mLabel} by ${result.minutesSnoozed} minutes to ${result.updatedMedication.time}.`,
      };
      return { text: snoozeCopy[lang] || snoozeCopy.en, toolTraces: turnTraces };
    }

    // 7. Mark dose taken intent
    if (
      /\b(mark|take|taken|took|complete|done|marquer|pris|prise|marcar|tomada|tomado)\b/i.test(lower) ||
      /(تم تناول|أخذت|تناولت|تأكيد الجرعة|سجّل تناول)/.test(text)
    ) {
      const stateCheck = await this.dispatchToolCall('website_get_medication_state', {});
      turnTraces.push(stateCheck.traceItem);

      const meds = stateCheck.result.medications || [];
      const matched =
        meds.find(
          (m) =>
            lower.includes(m.name.toLowerCase()) ||
            (m.nameFr && lower.includes(m.nameFr.toLowerCase())) ||
            (m.nameEs && lower.includes(m.nameEs.toLowerCase())) ||
            (m.nameAr && text.includes(m.nameAr))
        ) ||
        meds.find((m) => m.status === 'due') ||
        meds.find((m) => m.status === 'upcoming');

      if (!matched) {
        const allDoneCopy = {
          ar: 'تم تسجيل جميع الجرعات لهذا اليوم بالفعل.',
          fr: 'Toutes les doses prévues aujourd’hui sont déjà enregistrées.',
          es: 'Todas las dosis programadas para hoy ya están registradas.',
          en: 'All scheduled doses for today are already marked as taken.',
        };
        return { text: allDoneCopy[lang] || allDoneCopy.en, toolTraces: turnTraces };
      }

      const { result, traceItem } = await this.dispatchToolCall('website_mark_dose_taken', {
        medicationId: matched.id,
      });
      turnTraces.push(traceItem);

      const mLabel = getLocalizedMedName(result.updatedMedication, lang);
      const takenCopy = {
        ar: `تم تسجيل جرعة ${mLabel} (${result.updatedMedication.dosage}) كمأخوذة عند الساعة ${result.updatedMedication.takenAt}. الالتزام اليوم: ${result.adherence.taken} من ${result.adherence.total}.`,
        fr: `${mLabel} (${result.updatedMedication.dosage}) enregistré comme pris à ${result.updatedMedication.takenAt}. Observance du jour : ${result.adherence.taken} sur ${result.adherence.total}.`,
        es: `${mLabel} (${result.updatedMedication.dosage}) marcado como tomado a las ${result.updatedMedication.takenAt}. Adherencia de hoy: ${result.adherence.taken} de ${result.adherence.total}.`,
        en: `Marked ${mLabel} (${result.updatedMedication.dosage}) as taken at ${result.updatedMedication.takenAt}. Today's adherence is now ${result.adherence.taken} of ${result.adherence.total}.`,
      };
      return { text: takenCopy[lang] || takenCopy.en, toolTraces: turnTraces };
    }

    // 8. Default: Read current medication state + adherence guard and report calmly
    const { result, traceItem } = await this.dispatchToolCall('website_get_medication_state', {});
    turnTraces.push(traceItem);

    const meds = result.medications || [];
    const remaining = meds.filter((m) => m.status !== 'taken');
    const takenCount = result.adherence?.taken ?? 0;
    const totalCount = result.adherence?.total ?? meds.length;
    const placeLabel = result.context?.placeLabel || '';

    if (remaining.length === 0) {
      const completeCopy = {
        ar: `أحسنت! تم أخذ جميع الجرعات المجدولة اليوم (${takenCount} من ${totalCount}).`,
        fr: `Bravo ! Toutes les doses prévues aujourd’hui sont prises (${takenCount} sur ${totalCount}).`,
        es: `¡Excelente! Todas las dosis programadas para hoy están completas (${takenCount} de ${totalCount}).`,
        en: `All scheduled doses for today are complete (${takenCount} of ${totalCount} taken).`,
      };
      return { text: completeCopy[lang] || completeCopy.en, toolTraces: turnTraces };
    }

    if (lang === 'ar') {
      const list = remaining
        .map(
          (m) =>
            `${getLocalizedMedName(m, 'ar')} (${m.dosage}) الساعة ${m.time} — ${
              m.status === 'due' ? 'مستحقة الآن' : 'قادمة'
            }`
        )
        .join('\n');
      return {
        text: `تم أخذ ${takenCount} من أصل ${totalCount} جرعات اليوم${placeLabel ? ` (${placeLabel})` : ''}. الجرعات المتبقية:\n${list}`,
        toolTraces: turnTraces,
      };
    }

    if (lang === 'fr') {
      const list = remaining
        .map(
          (m) =>
            `${getLocalizedMedName(m, 'fr')} (${m.dosage}) à ${m.time} — ${
              m.status === 'due' ? 'À prendre maintenant' : 'À venir'
            } (${getLocalizedMedInstructions(m, 'fr')})`
        )
        .join('\n');
      return {
        text: `${takenCount} doses sur ${totalCount} prises aujourd’hui${placeLabel ? ` (${placeLabel})` : ''}. Doses restantes :\n${list}`,
        toolTraces: turnTraces,
      };
    }

    if (lang === 'es') {
      const list = remaining
        .map(
          (m) =>
            `${getLocalizedMedName(m, 'es')} (${m.dosage}) a las ${m.time} — ${
              m.status === 'due' ? 'Pendiente ahora' : 'Próxima'
            } (${getLocalizedMedInstructions(m, 'es')})`
        )
        .join('\n');
      return {
        text: `${takenCount} de ${totalCount} dosis tomadas hoy${placeLabel ? ` (${placeLabel})` : ''}. Dosis restantes:\n${list}`,
        toolTraces: turnTraces,
      };
    }

    const list = remaining
      .map(
        (m) =>
          `${m.name} (${m.dosage}) at ${m.time} — ${
            m.status === 'due' ? 'Due Now' : 'Upcoming'
          } (${m.instructions})`
      )
      .join('\n');

    return {
      text: `${takenCount} of ${totalCount} doses taken today${placeLabel ? ` (${placeLabel})` : ''}. Remaining doses:\n${list}`,
      toolTraces: turnTraces,
    };
  }
}
