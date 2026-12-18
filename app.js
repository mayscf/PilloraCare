// PilloraCare — Main Browser UI Controller
// Connects DOM, 4-language (EN/AR/FR/ES) & RTL/LTR switching, Place/Section adaptation,
// Smart calm Web Speech API (TTS voice scoring + sentence chunking + STT),
// live countdown hero care card, site-actions.js, and runtime/agent-runtime.js.

import {
  getSnapshot,
  subscribe,
  setConfirmationHandler,
  executeAction,
  resetDemoState,
  setLocaleContext,
  computeAdherenceGuardReport,
} from './site-actions.js';
import {
  PilloraAgentRuntime,
  PROVIDER_PRESETS,
} from './runtime/agent-runtime.js';

const LANG_STORAGE_KEY = 'pilloracare_lang_v1';
const PLACE_STORAGE_KEY = 'pilloracare_place_v1';
const VOICE_STORAGE_KEY = 'pilloracare_voice_enabled_v1';
const VOICE_URI_STORAGE_KEY = 'pilloracare_voice_uri_map_v1';
const RING_CIRCUMFERENCE = 2 * Math.PI * 36; // 226.19467

const PLACE_CONTEXTS = {
  auto: {
    id: 'auto',
    lang: null,
    localeTag: null,
    timeZone: null,
    labels: {
      en: 'System Locale',
      ar: 'إعدادات النظام',
      fr: 'Langue du système',
      es: 'Idioma del sistema',
    },
  },
  home_en: {
    id: 'home_en',
    lang: 'en',
    localeTag: 'en-US',
    timeZone: 'America/New_York',
    labels: {
      en: 'Home Care (US/UK)',
      ar: 'الرعاية المنزلية (إنجليزي)',
      fr: 'Domicile (Anglais)',
      es: 'Hogar (Inglés)',
    },
  },
  jordan_ar: {
    id: 'jordan_ar',
    lang: 'ar',
    localeTag: 'ar-JO',
    timeZone: 'Asia/Amman',
    labels: {
      en: 'Amman, Jordan',
      ar: 'عمّان، الأردن',
      fr: 'Amman, Jordanie',
      es: 'Amán, Jordania',
    },
  },
  france_fr: {
    id: 'france_fr',
    lang: 'fr',
    localeTag: 'fr-FR',
    timeZone: 'Europe/Paris',
    labels: {
      en: 'Paris, France',
      ar: 'باريس، فرنسا',
      fr: 'Paris, France',
      es: 'París, Francia',
    },
  },
  spain_es: {
    id: 'spain_es',
    lang: 'es',
    localeTag: 'es-ES',
    timeZone: 'Europe/Madrid',
    labels: {
      en: 'Madrid, Spain',
      ar: 'مدريد، إسبانيا',
      fr: 'Madrid, Espagne',
      es: 'Madrid, España',
    },
  },
};

const I18N = {
  en: {
    navSchedule: 'Schedule',
    navCaregiver: 'Caregiver',
    navAssistant: 'Companion',
    navSpec: 'Agent Spec',
    patientHeading: 'Layla Al-Mansoor',
    patientSubtitle: 'Caregiver & Medication Companion',
    ageLabel: (age) => `Age ${age}`,
    caregiverLabel: (name) => `Caregiver: ${name}`,
    placeContextLabel: 'Place Context',
    systemDefaultBtn: 'System Default',
    placeOptionAuto: 'Context: System Locale',
    placeOptionHomeEn: 'Place: Home Care (UK/US · EN)',
    placeOptionJordanAr: 'Place: Amman, Jordan (AR)',
    placeOptionFranceFr: 'Place: Paris, France (FR)',
    placeOptionSpainEs: 'Place: Madrid, Spain (ES)',
    voiceOn: 'Calm Voice: On',
    voiceMuted: 'Calm Voice: Muted',
    voicePickerLabel: 'Voice',
    voiceAutoOption: 'Auto (Best Natural Voice)',
    testVoiceBtn: 'Test Voice',
    testVoiceSample:
      'Hello Layla. Your calm medication voice is ready and will guide you gently through today’s doses.',
    readScheduleBtn: 'Read Schedule',
    stopVoiceBtn: 'Stop Voice',
    addMedicationBtn: '+ Add Reminder',
    nextDoseHeroLabel: 'Next Dose & Care Status',
    dailyAdherenceLabel: 'Daily Adherence',
    adherenceSummary: (taken, total) => `${taken} of ${total} doses taken today`,
    breakdownLabel: (taken, due, upcoming) =>
      `${taken} Taken · ${due} Due Now · ${upcoming} Upcoming`,
    dueNowCountdown: (time) => `Due Now · Scheduled ${time}`,
    inHoursMinsCountdown: (h, m, time) =>
      h > 0 ? `In ${h}h ${m}m · Scheduled ${time}` : `In ${m}m · Scheduled ${time}`,
    tomorrowCountdown: (time) => `Next window · Scheduled ${time}`,
    allDoneTitle: 'All Doses Completed',
    allDoneGuidance: 'Every scheduled medication for today has been marked as taken.',
    allDoneCountdown: '100% Complete',
    voiceReadyLabel: 'Calm Voice Ready',
    voiceMutedLabel: 'Calm Voice Muted',
    voiceSpeakingLabel: 'Speaking Calmly',
    voiceListeningLabel: 'Listening',
    voiceIdleHint: 'Tap Test Voice, Read Schedule, or use the microphone inside the companion.',
    voiceMutedHint: 'Voice playback is muted. Toggle Calm Voice On to hear spoken confirmations.',
    scheduleTitle: "Today's Medication Schedule",
    scheduleSubtitle:
      'Direct buttons, voice commands, and the AI companion share the exact same site-actions.js operations.',
    adherenceGuardTitle: 'Smart Adherence & Schedule Guard',
    resetScheduleBtn: 'Reset Demo Day',
    markTakenBtn: 'Mark Taken',
    snoozeBtn: 'Snooze 30m',
    statusTaken: 'Taken',
    statusDue: 'Due Now',
    statusUpcoming: 'Upcoming',
    takenAtLabel: (time) => `Taken at ${time}`,
    snoozedNote: (mins) => `Snoozed +${mins}m`,
    caregiverTitle: 'Caregiver Status & Escalation',
    caregiverSubtitle:
      'Urgent alerts and pharmacy refill delegations are irreversible and always require explicit confirmation before sending.',
    sendAlertBtn: 'Send Caregiver Alert',
    pharmacyRefillBtn: 'Pharmacy Refill',
    primaryCaregiverLabel: 'Primary Caregiver',
    caregiverChannel: 'SMS & Push Escalation',
    caregiverNoteLabel: 'Caregiver Notes',
    recentAlertsLabel: 'Alert Escalation History',
    noAlertsYet: 'No caregiver alerts sent today.',
    peerDelegationLogLabel: 'Care & Peer Delegation Log',
    noPeerDelegationsYet: 'No peer pharmacy delegations approved today.',
    assistantTitle: 'PilloraCare Agent Companion',
    assistantSubtitle: 'Open Agentic Web console · Dispatches website_* tools in your browser.',
    inspectSpecBtn: 'View agent-network.json & Manifest',
    quickPromptsLabel: 'One-Click Agentic Web Prompts',
    promptGuard: 'Check adherence guard & next steps',
    promptRemaining: 'What doses are left today?',
    promptTakeMetformin: 'Mark Metformin as taken',
    promptAddAspirin: 'Add Aspirin 81mg at 09:00 after breakfast',
    promptPharmacyRefill: 'Request pharmacy refill for Metformin',
    promptSendAlert: 'Send urgent alert to caregiver',
    chatInputPlaceholder: 'Ask about doses, mark taken, snooze, or alert caregiver...',
    sendBtn: 'Send',
    modelSettingsTitle: 'AI Model Settings (BYO-LLM)',
    configureBtn: 'Configure',
    hideConfigBtn: 'Hide',
    providerLabel: 'Provider Preset',
    endpointLabel: 'API Base URL',
    modelLabel: 'Model ID',
    apiKeyLabel: 'Visitor API Key (Browser Only)',
    showBtn: 'Show',
    hideBtn: 'Hide',
    clearBtn: 'Clear',
    byoSecurityNotice:
      "Visitor-controlled BYO-LLM: Your provider, model, and API key stay strictly in your browser's localStorage and are never sent in prompts, URLs, tool traces, or peer requests. Always use a key with a spending limit.",
    footerCopy: 'PilloraCare · Caregiver & Medication Companion · Open Agentic Web Challenge (Social Good)',
    addMedModalTitle: 'Add Medication Reminder',
    medNameLabel: 'Medication Name',
    medDosageLabel: 'Dosage',
    medTimeLabel: 'Scheduled Time (24h)',
    medInstructionsLabel: 'Instructions',
    cancelBtn: 'Cancel',
    saveReminderBtn: 'Save Reminder',
    closeBtn: 'Close',
    confirmModalTitle: 'Confirm Irreversible Caregiver Alert',
    confirmModalDesc:
      'This action sends an urgent escalation notice to the primary caregiver and cannot be undone once dispatched.',
    confirmSendAlertBtn: 'Confirm & Send Alert',
    consentModalTitle: 'Visitor Consent Card — Peer Agent Delegation',
    consentModalDesc:
      'PilloraCare wants to delegate this minimal medication request to the linked Community Pharmacy / Clinic Agent. No API keys or private credentials are ever shared.',
    grantConsentBtn: 'Grant Consent & Send',
    declineConsentBtn: 'Decline',
    consentFieldPeer: 'Peer Agent',
    consentFieldNetwork: 'Peer Network',
    consentFieldPayload: 'Minimal Request',
    consentFieldPrivacy: 'Privacy Guard',
    consentPrivacyValue: 'Zero API keys, tokens, or private credentials included',
    specModalTitle: 'Open Agentic Web Inspector',
    specModalSubtitle: 'Live public discovery documents, site-actions.js tool schemas, and runtime trace.',
    copyJsonBtn: 'Copy JSON',
    copiedBtn: 'Copied!',
    doneBtn: 'Done',
    welcomeMessage:
      'Hello, Layla. I am your PilloraCare companion. Ask what doses are left today, run the adherence guard, mark a medication taken, request a pharmacy refill, or send a caregiver alert.',
    youLabel: 'You',
    companionLabel: 'PilloraCare Companion',
    thinkingLabel: 'Checking your medication schedule...',
    micListening: 'Listening calmly now — speak your medication request.',
    micUnsupported: 'Speech recognition is not supported in this browser. Please type your request.',
    voiceUnsupported: 'Spoken voice synthesis is unavailable in this browser.',
    directAlertReason: 'Caregiver check-in requested from PilloraCare dashboard',
    toolExecutedPrefix: 'Tool Executed',
    confirmedBadge: 'Confirmed',
    cancelledBadge: 'Cancelled',
    inspectTraceHint: 'Inspect JSON',
    confirmFieldAction: 'Action',
    confirmFieldEffect: 'Effect',
    confirmFieldRecipient: 'Recipient',
    confirmFieldUrgency: 'Urgency',
    confirmFieldReason: 'Reason',
  },
  ar: {
    navSchedule: 'الجدول',
    navCaregiver: 'مقدم الرعاية',
    navAssistant: 'المساعد',
    navSpec: 'المواصفات',
    patientHeading: 'ليلى المنصور',
    patientSubtitle: 'رفيق الأدوية ومقدم الرعاية',
    ageLabel: (age) => `العمر ${age} عاماً`,
    caregiverLabel: (name) => `مقدم الرعاية: ${name}`,
    placeContextLabel: 'الموقع والسياق',
    systemDefaultBtn: 'لغة النظام',
    placeOptionAuto: 'السياق: لغة النظام',
    placeOptionHomeEn: 'المكان: الرعاية المنزلية (إنجليزي)',
    placeOptionJordanAr: 'المكان: عمّان، الأردن (عربي)',
    placeOptionFranceFr: 'المكان: باريس، فرنسا (فرنسي)',
    placeOptionSpainEs: 'المكان: مدريد، إسبانيا (إسباني)',
    voiceOn: 'الصوت الهادئ: مفعل',
    voiceMuted: 'الصوت الهادئ: مكتوم',
    voicePickerLabel: 'الصوت',
    voiceAutoOption: 'تلقائي (أفضل صوت طبيعي)',
    testVoiceBtn: 'تجربة الصوت',
    testVoiceSample:
      'مرحباً ليلى. الصوت الهادئ لمتابعة أدويتك جاهز الآن وسيتحدث معك بوضوح ولطف.',
    readScheduleBtn: 'قراءة الجدول',
    stopVoiceBtn: 'إيقاف الصوت',
    addMedicationBtn: '+ إضافة تذكير',
    nextDoseHeroLabel: 'الجرعة التالية وحالة الرعاية',
    dailyAdherenceLabel: 'الالتزام اليومي',
    adherenceSummary: (taken, total) => `تم تناول ${taken} من أصل ${total} جرعات اليوم`,
    breakdownLabel: (taken, due, upcoming) =>
      `${taken} تم تناولها · ${due} مستحقة الآن · ${upcoming} قادمة`,
    dueNowCountdown: (time) => `مستحقة الآن · الموعد ${time}`,
    inHoursMinsCountdown: (h, m, time) =>
      h > 0 ? `خلال ${h} س ${m} د · الموعد ${time}` : `خلال ${m} دقيقة · الموعد ${time}`,
    tomorrowCountdown: (time) => `الموعد القادم · ${time}`,
    allDoneTitle: 'اكتملت جميع الجرعات',
    allDoneGuidance: 'تم تسجيل تناول جميع الأدوية المجدولة لهذا اليوم.',
    allDoneCountdown: 'اكتمل 100%',
    voiceReadyLabel: 'الصوت الهادئ جاهز',
    voiceMutedLabel: 'الصوت مكتوم',
    voiceSpeakingLabel: 'يتحدث بهدوء الآن',
    voiceListeningLabel: 'يستمع الآن',
    voiceIdleHint: 'اضغط تجربة الصوت أو قراءة الجدول أو استخدم الميكروفون داخل المساعد.',
    voiceMutedHint: 'تم كتم الصوت. فعّل الصوت الهادئ لسماع التأكيدات المنطوقة.',
    scheduleTitle: 'جدول الأدوية اليومي',
    scheduleSubtitle:
      'الأزرار المباشرة والأوامر الصوتية والمساعد الذكي تشارك نفس عمليات site-actions.js.',
    adherenceGuardTitle: 'حارس الالتزام والجدول الذكي',
    resetScheduleBtn: 'إعادة ضبط اليوم',
    markTakenBtn: 'تم التناول',
    snoozeBtn: 'غفوة 30 د',
    statusTaken: 'تم التناول',
    statusDue: 'مستحقة الآن',
    statusUpcoming: 'قادمة',
    takenAtLabel: (time) => `تم التناول الساعة ${time}`,
    snoozedNote: (mins) => `مؤجلة +${mins} د`,
    caregiverTitle: 'حالة مقدم الرعاية والتنبيهات',
    caregiverSubtitle:
      'التنبيهات العاجلة وطلبات إعادة صرف الصيدلية إجراءات غير قابلة للتراجع وتطلب تأكيداً صريحاً.',
    sendAlertBtn: 'إرسال تنبيه لمقدم الرعاية',
    pharmacyRefillBtn: 'طلب إعادة صرف الصيدلية',
    primaryCaregiverLabel: 'مقدم الرعاية الأساسي',
    caregiverChannel: 'إشعار نصي وفوري',
    caregiverNoteLabel: 'ملاحظات الرعاية',
    recentAlertsLabel: 'سجل التنبيهات المرسلة',
    noAlertsYet: 'لم يتم إرسال أي تنبيهات اليوم.',
    peerDelegationLogLabel: 'سجل تفويض الرعاية والصيدلية',
    noPeerDelegationsYet: 'لم تتم الموافقة على أي تفويض لوكيل الصيدلية اليوم.',
    assistantTitle: 'مساعد بيلورا كير الذكي',
    assistantSubtitle: 'وحدة الويب الوكيل المفتوح · تنفذ أدوات website_* في متصفحك.',
    inspectSpecBtn: 'عرض agent-network.json والملف التعريفي',
    quickPromptsLabel: 'أوامر سريعة بنقرة واحدة',
    promptGuard: 'فحص حارس الالتزام والخطوات التالية',
    promptRemaining: 'ما هي الجرعات المتبقية اليوم؟',
    promptTakeMetformin: 'سجّل تناول ميتفورمين',
    promptAddAspirin: 'أضف أسبرين 81 ملغ الساعة 09:00 بعد الإفطار',
    promptPharmacyRefill: 'اطلب إعادة صرف ميتفورمين من الصيدلية',
    promptSendAlert: 'أرسل تنبيهاً عاجلاً لمقدم الرعاية',
    chatInputPlaceholder: 'اسأل عن الجرعات، سجل التناول، أجّل جرعة، أو نبّه مقدم الرعاية...',
    sendBtn: 'إرسال',
    modelSettingsTitle: 'إعدادات نموذج الذكاء الاصطناعي (BYO-LLM)',
    configureBtn: 'إعداد',
    hideConfigBtn: 'إخفاء',
    providerLabel: 'مزود الخدمة',
    endpointLabel: 'رابط نقطة النهاية (API URL)',
    modelLabel: 'معرف النموذج',
    apiKeyLabel: 'مفتاح API الخاص بالزائر (في المتصفح فقط)',
    showBtn: 'إظهار',
    hideBtn: 'إخفاء',
    clearBtn: 'مسح',
    byoSecurityNotice:
      'تحكم كامل للزائر (BYO-LLM): تبقى إعداداتك ومفتاح API في ذاكرة المتصفح المحلية فقط ولا تُرسل أبداً في الرسائل أو الروابط أو سجلات الأدوات أو طلبات الوكلاء الشركاء.',
    footerCopy: 'PilloraCare · رفيق الأدوية ومقدم الرعاية · تحدي الويب الوكيل المفتوح (للخير الاجتماعي)',
    addMedModalTitle: 'إضافة تذكير دواء جديد',
    medNameLabel: 'اسم الدواء',
    medDosageLabel: 'الجرعة',
    medTimeLabel: 'الوقت المجدول (24 ساعة)',
    medInstructionsLabel: 'تعليمات التناول',
    cancelBtn: 'إلغاء',
    saveReminderBtn: 'حفظ التذكير',
    closeBtn: 'إغلاق',
    confirmModalTitle: 'تأكيد إرسال تنبيه عاجل لمقدم الرعاية',
    confirmModalDesc:
      'يرسل هذا الإجراء تنبيهاً فورياً إلى مقدم الرعاية الأساسي ولا يمكن التراجع عنه بعد الإرسال.',
    confirmSendAlertBtn: 'تأكيد وإرسال التنبيه',
    consentModalTitle: 'بطاقة موافقة الزائر — تفويض وكيل الصيدلية',
    consentModalDesc:
      'يرغب بيلورا كير في تفويض هذا الطلب المختصر إلى وكيل صيدلية المجتمع دون إرسال أي مفاتيح API أو بيانات خاصة.',
    grantConsentBtn: 'منح الموافقة والإرسال',
    declineConsentBtn: 'رفض',
    consentFieldPeer: 'الوكيل الشريك',
    consentFieldNetwork: 'شبكة الوكيل',
    consentFieldPayload: 'الطلب المختصر',
    consentFieldPrivacy: 'حماية الخصوصية',
    consentPrivacyValue: 'لا يتم تضمين أي مفاتيح API أو بيانات اعتماد خاصة',
    specModalTitle: 'مفتش مواصفات الويب الوكيل المفتوح',
    specModalSubtitle: 'وثائق الاكتشاف العامة الحية، مخططات أدوات site-actions.js، وسجل التنفيذ.',
    copyJsonBtn: 'نسخ JSON',
    copiedBtn: 'تم النسخ!',
    doneBtn: 'تم',
    welcomeMessage:
      'مرحباً ليلى. أنا مساعد بيلورا كير. يمكنك سؤالي عن حارس الالتزام، أو تسجيل تناول دواء، أو طلب إعادة صرف من الصيدلية بموافقتك، أو إرسال تنبيه لمقدم الرعاية.',
    youLabel: 'أنت',
    companionLabel: 'مساعد بيلورا كير',
    thinkingLabel: 'جاري مراجعة جدول الأدوية...',
    micListening: 'أستمع إليك الآن — تحدث بهدوء.',
    micUnsupported: 'التعرف الصوتي غير مدعوم في هذا المتصفح. يرجى كتابة طلبك.',
    voiceUnsupported: 'النطق الصوتي غير متاح في هذا المتصفح.',
    directAlertReason: 'طلب متابعة عاجل من لوحة تحكم بيلورا كير',
    toolExecutedPrefix: 'أداة منفذة',
    confirmedBadge: 'مؤكد',
    cancelledBadge: 'ملغى',
    inspectTraceHint: 'عرض JSON',
    confirmFieldAction: 'الإجراء',
    confirmFieldEffect: 'التأثير',
    confirmFieldRecipient: 'المستلم',
    confirmFieldUrgency: 'الأولوية',
    confirmFieldReason: 'السبب',
  },
  fr: {
    navSchedule: 'Planning',
    navCaregiver: 'Aidant',
    navAssistant: 'Assistant',
    navSpec: 'Spécification',
    patientHeading: 'Layla Al-Mansoor',
    patientSubtitle: 'Compagnon Médical & Proche Aidant',
    ageLabel: (age) => `${age} ans`,
    caregiverLabel: (name) => `Aidant : ${name}`,
    placeContextLabel: 'Lieu et contexte',
    systemDefaultBtn: 'Langue système',
    placeOptionAuto: 'Contexte : Langue système',
    placeOptionHomeEn: 'Lieu : Domicile (EN)',
    placeOptionJordanAr: 'Lieu : Amman, Jordanie (AR)',
    placeOptionFranceFr: 'Lieu : Paris, France (FR)',
    placeOptionSpainEs: 'Lieu : Madrid, Espagne (ES)',
    voiceOn: 'Voix calme : Activée',
    voiceMuted: 'Voix calme : Coupée',
    voicePickerLabel: 'Voix',
    voiceAutoOption: 'Auto (Meilleure voix naturelle)',
    testVoiceBtn: 'Tester la voix',
    testVoiceSample:
      'Bonjour Layla. Votre voix calme est prête pour vous accompagner doucement avec vos médicaments.',
    readScheduleBtn: 'Lire le planning',
    stopVoiceBtn: 'Arrêter la voix',
    addMedicationBtn: '+ Ajouter un rappel',
    nextDoseHeroLabel: 'Prochaine prise et suivi',
    dailyAdherenceLabel: 'Observance du jour',
    adherenceSummary: (taken, total) => `${taken} sur ${total} doses prises aujourd’hui`,
    breakdownLabel: (taken, due, upcoming) =>
      `${taken} Prises · ${due} À prendre · ${upcoming} À venir`,
    dueNowCountdown: (time) => `À prendre maintenant · Prévu à ${time}`,
    inHoursMinsCountdown: (h, m, time) =>
      h > 0 ? `Dans ${h}h ${m}m · Prévu à ${time}` : `Dans ${m}m · Prévu à ${time}`,
    tomorrowCountdown: (time) => `Prochaine fenêtre · ${time}`,
    allDoneTitle: 'Toutes les doses sont prises',
    allDoneGuidance: 'Tous les médicaments prévus aujourd’hui ont été enregistrés.',
    allDoneCountdown: '100 % terminé',
    voiceReadyLabel: 'Voix calme prête',
    voiceMutedLabel: 'Voix coupée',
    voiceSpeakingLabel: 'Lecture calme en cours',
    voiceListeningLabel: 'Écoute en cours',
    voiceIdleHint: 'Appuyez sur Tester la voix, Lire le planning ou utilisez le micro.',
    voiceMutedHint: 'La lecture vocale est coupée. Activez la voix calme pour entendre les confirmations.',
    scheduleTitle: 'Programme de médicaments du jour',
    scheduleSubtitle:
      'Boutons directs, commandes vocales et assistant IA utilisent les mêmes actions site-actions.js.',
    adherenceGuardTitle: 'Garde d’observance et planning',
    resetScheduleBtn: 'Réinitialiser la journée',
    markTakenBtn: 'Marquer pris',
    snoozeBtn: 'Reporter 30 min',
    statusTaken: 'Pris',
    statusDue: 'À prendre',
    statusUpcoming: 'À venir',
    takenAtLabel: (time) => `Pris à ${time}`,
    snoozedNote: (mins) => `Reporté +${mins} min`,
    caregiverTitle: 'Statut du proche aidant et alerte',
    caregiverSubtitle:
      'Les alertes urgentes et renouvellements en pharmacie sont irréversibles et exigent une confirmation explicite.',
    sendAlertBtn: 'Alerter l’aidant',
    pharmacyRefillBtn: 'Renouvellement pharmacie',
    primaryCaregiverLabel: 'Proche aidant principal',
    caregiverChannel: 'Notification SMS & Push',
    caregiverNoteLabel: 'Notes de suivi',
    recentAlertsLabel: 'Historique des alertes',
    noAlertsYet: 'Aucune alerte envoyée aujourd’hui.',
    peerDelegationLogLabel: 'Journal de délégation pharmacie',
    noPeerDelegationsYet: 'Aucune délégation pharmacie approuvée aujourd’hui.',
    assistantTitle: 'Compagnon Agent PilloraCare',
    assistantSubtitle: 'Console Open Agentic Web · Exécute les outils website_* dans votre navigateur.',
    inspectSpecBtn: 'Voir agent-network.json & Manifest',
    quickPromptsLabel: 'Commandes rapides en un clic',
    promptGuard: 'Vérifier la garde d’observance',
    promptRemaining: 'Quelles doses restent aujourd’hui ?',
    promptTakeMetformin: 'Marquer Metformine comme prise',
    promptAddAspirin: 'Ajouter Aspirine 81mg à 09:00 après le petit-déjeuner',
    promptPharmacyRefill: 'Demander un renouvellement pharmacie pour Metformine',
    promptSendAlert: 'Envoyer une alerte urgente à l’aidant',
    chatInputPlaceholder: 'Demandez les doses restantes, marquez pris, reportez ou alertez...',
    sendBtn: 'Envoyer',
    modelSettingsTitle: 'Paramètres du modèle IA (BYO-LLM)',
    configureBtn: 'Configurer',
    hideConfigBtn: 'Masquer',
    providerLabel: 'Fournisseur',
    endpointLabel: 'URL de base API',
    modelLabel: 'Identifiant du modèle',
    apiKeyLabel: 'Clé API visiteur (Navigateur uniquement)',
    showBtn: 'Afficher',
    hideBtn: 'Masquer',
    clearBtn: 'Effacer',
    byoSecurityNotice:
      'Contrôle visiteur BYO-LLM : vos réglages et votre clé API restent strictement dans le localStorage du navigateur et ne sont jamais envoyés dans les prompts, URL, traces ou requêtes partenaires.',
    footerCopy: 'PilloraCare · Compagnon Médical & Aidant · Open Agentic Web Challenge (Social Good)',
    addMedModalTitle: 'Ajouter un rappel de médicament',
    medNameLabel: 'Nom du médicament',
    medDosageLabel: 'Dosage',
    medTimeLabel: 'Heure prévue (24h)',
    medInstructionsLabel: 'Instructions',
    cancelBtn: 'Annuler',
    saveReminderBtn: 'Enregistrer',
    closeBtn: 'Fermer',
    confirmModalTitle: 'Confirmer l’alerte irréversible à l’aidant',
    confirmModalDesc:
      'Cette action envoie une alerte urgente au proche aidant principal et ne peut pas être annulée.',
    confirmSendAlertBtn: 'Confirmer et envoyer',
    consentModalTitle: 'Carte de consentement — Agent Pharmacie',
    consentModalDesc:
      'PilloraCare souhaite déléguer cette requête minimale à l’agent pharmacie partenaire. Aucune clé API ni donnée privée n’est partagée.',
    grantConsentBtn: 'Accorder le consentement et envoyer',
    declineConsentBtn: 'Refuser',
    consentFieldPeer: 'Agent partenaire',
    consentFieldNetwork: 'Réseau partenaire',
    consentFieldPayload: 'Requête minimale',
    consentFieldPrivacy: 'Confidentialité',
    consentPrivacyValue: 'Aucune clé API, jeton ou donnée privée inclus',
    specModalTitle: 'Inspecteur Open Agentic Web',
    specModalSubtitle: 'Documents publics de découverte, schémas site-actions.js et journal d’exécution.',
    copyJsonBtn: 'Copier JSON',
    copiedBtn: 'Copié !',
    doneBtn: 'Terminé',
    welcomeMessage:
      'Bonjour Layla. Je suis votre compagnon PilloraCare. Vérifiez l’observance, marquez une prise, demandez un renouvellement pharmacie avec consentement ou alertez votre aidant.',
    youLabel: 'Vous',
    companionLabel: 'Compagnon PilloraCare',
    thinkingLabel: 'Vérification de votre planning...',
    micListening: 'Écoute calme en cours — parlez maintenant.',
    micUnsupported: 'La reconnaissance vocale n’est pas prise en charge par ce navigateur.',
    voiceUnsupported: 'La synthèse vocale est indisponible dans ce navigateur.',
    directAlertReason: 'Demande de vérification envoyée depuis PilloraCare',
    toolExecutedPrefix: 'Outil exécuté',
    confirmedBadge: 'Confirmé',
    cancelledBadge: 'Annulé',
    inspectTraceHint: 'Voir JSON',
    confirmFieldAction: 'Action',
    confirmFieldEffect: 'Effet',
    confirmFieldRecipient: 'Destinataire',
    confirmFieldUrgency: 'Urgence',
    confirmFieldReason: 'Motif',
  },
  es: {
    navSchedule: 'Horario',
    navCaregiver: 'Cuidador',
    navAssistant: 'Asistente',
    navSpec: 'Especificación',
    patientHeading: 'Layla Al-Mansoor',
    patientSubtitle: 'Compañero de Medicación y Cuidador',
    ageLabel: (age) => `${age} años`,
    caregiverLabel: (name) => `Cuidador: ${name}`,
    placeContextLabel: 'Lugar y contexto',
    systemDefaultBtn: 'Idioma del sistema',
    placeOptionAuto: 'Contexto: Idioma del sistema',
    placeOptionHomeEn: 'Lugar: Hogar (EN)',
    placeOptionJordanAr: 'Lugar: Amán, Jordania (AR)',
    placeOptionFranceFr: 'Lugar: París, Francia (FR)',
    placeOptionSpainEs: 'Lugar: Madrid, España (ES)',
    voiceOn: 'Voz tranquila: Activa',
    voiceMuted: 'Voz tranquila: Silenciada',
    voicePickerLabel: 'Voz',
    voiceAutoOption: 'Auto (Mejor voz natural)',
    testVoiceBtn: 'Probar voz',
    testVoiceSample:
      'Hola Layla. Tu voz tranquila está lista para acompañarte con tus medicamentos de hoy.',
    readScheduleBtn: 'Leer horario',
    stopVoiceBtn: 'Detener voz',
    addMedicationBtn: '+ Añadir recordatorio',
    nextDoseHeroLabel: 'Próxima dosis y estado',
    dailyAdherenceLabel: 'Adherencia diaria',
    adherenceSummary: (taken, total) => `${taken} de ${total} dosis tomadas hoy`,
    breakdownLabel: (taken, due, upcoming) =>
      `${taken} Tomadas · ${due} Pendientes · ${upcoming} Próximas`,
    dueNowCountdown: (time) => `Pendiente ahora · Programada ${time}`,
    inHoursMinsCountdown: (h, m, time) =>
      h > 0 ? `En ${h}h ${m}m · Programada ${time}` : `En ${m}m · Programada ${time}`,
    tomorrowCountdown: (time) => `Próxima ventana · ${time}`,
    allDoneTitle: 'Todas las dosis completadas',
    allDoneGuidance: 'Se han registrado todos los medicamentos programados para hoy.',
    allDoneCountdown: '100% Completado',
    voiceReadyLabel: 'Voz tranquila lista',
    voiceMutedLabel: 'Voz silenciada',
    voiceSpeakingLabel: 'Hablando con calma',
    voiceListeningLabel: 'Escuchando',
    voiceIdleHint: 'Pulsa Probar voz, Leer horario o usa el micrófono del asistente.',
    voiceMutedHint: 'La voz está silenciada. Activa la voz tranquila para escuchar confirmaciones.',
    scheduleTitle: 'Horario de medicamentos de hoy',
    scheduleSubtitle:
      'Los botones directos, la voz y el asistente comparten las mismas operaciones de site-actions.js.',
    adherenceGuardTitle: 'Guardia inteligente de adherencia',
    resetScheduleBtn: 'Reiniciar día demo',
    markTakenBtn: 'Marcar tomada',
    snoozeBtn: 'Posponer 30m',
    statusTaken: 'Tomada',
    statusDue: 'Pendiente',
    statusUpcoming: 'Próxima',
    takenAtLabel: (time) => `Tomada a las ${time}`,
    snoozedNote: (mins) => `Pospuesta +${mins}m`,
    caregiverTitle: 'Estado del cuidador y alertas',
    caregiverSubtitle:
      'Las alertas urgentes y solicitudes de reposición son irreversibles y siempre requieren confirmación explícita.',
    sendAlertBtn: 'Enviar alerta al cuidador',
    pharmacyRefillBtn: 'Reposición en farmacia',
    primaryCaregiverLabel: 'Cuidador principal',
    caregiverChannel: 'Aviso SMS y Push',
    caregiverNoteLabel: 'Notas del cuidador',
    recentAlertsLabel: 'Historial de alertas',
    noAlertsYet: 'No se han enviado alertas hoy.',
    peerDelegationLogLabel: 'Registro de delegación en farmacia',
    noPeerDelegationsYet: 'No se han aprobado delegaciones de farmacia hoy.',
    assistantTitle: 'Asistente Agente PilloraCare',
    assistantSubtitle: 'Consola Open Agentic Web · Ejecuta herramientas website_* en tu navegador.',
    inspectSpecBtn: 'Ver agent-network.json y Manifiesto',
    quickPromptsLabel: 'Comandos rápidos con un toque',
    promptGuard: 'Revisar guardia de adherencia y pasos',
    promptRemaining: '¿Qué dosis quedan para hoy?',
    promptTakeMetformin: 'Marcar Metformina como tomada',
    promptAddAspirin: 'Añadir Aspirina 81mg a las 09:00 después del desayuno',
    promptPharmacyRefill: 'Solicitar reposición de Metformina en farmacia',
    promptSendAlert: 'Enviar alerta urgente al cuidador',
    chatInputPlaceholder: 'Pregunta por dosis, marca tomada, pospón o alerta al cuidador...',
    sendBtn: 'Enviar',
    modelSettingsTitle: 'Configuración del modelo IA (BYO-LLM)',
    configureBtn: 'Configurar',
    hideConfigBtn: 'Ocultar',
    providerLabel: 'Proveedor',
    endpointLabel: 'URL base de la API',
    modelLabel: 'ID del modelo',
    apiKeyLabel: 'Clave API del visitante (Solo navegador)',
    showBtn: 'Mostrar',
    hideBtn: 'Ocultar',
    clearBtn: 'Limpiar',
    byoSecurityNotice:
      'Control del visitante BYO-LLM: tus ajustes y clave API permanecen estrictamente en el localStorage del navegador y nunca se envían en prompts, URLs, trazas ni solicitudes a pares.',
    footerCopy: 'PilloraCare · Compañero de Medicación y Cuidador · Open Agentic Web Challenge (Social Good)',
    addMedModalTitle: 'Añadir recordatorio de medicamento',
    medNameLabel: 'Nombre del medicamento',
    medDosageLabel: 'Dosis',
    medTimeLabel: 'Hora programada (24h)',
    medInstructionsLabel: 'Instrucciones',
    cancelBtn: 'Cancelar',
    saveReminderBtn: 'Guardar',
    closeBtn: 'Cerrar',
    confirmModalTitle: 'Confirmar alerta irreversible al cuidador',
    confirmModalDesc:
      'Esta acción envía un aviso urgente al cuidador principal y no se puede deshacer una vez enviada.',
    confirmSendAlertBtn: 'Confirmar y enviar alerta',
    consentModalTitle: 'Tarjeta de consentimiento — Agente de Farmacia',
    consentModalDesc:
      'PilloraCare solicita tu permiso para delegar esta petición mínima al Agente de Farmacia Comunitaria. Nunca se envían claves API ni credenciales privadas.',
    grantConsentBtn: 'Dar consentimiento y enviar',
    declineConsentBtn: 'Rechazar',
    consentFieldPeer: 'Agente par',
    consentFieldNetwork: 'Red del par',
    consentFieldPayload: 'Petición mínima',
    consentFieldPrivacy: 'Privacidad',
    consentPrivacyValue: 'Cero claves API, tokens o credenciales privadas',
    specModalTitle: 'Inspector Open Agentic Web',
    specModalSubtitle: 'Documentos públicos de descubrimiento, esquemas site-actions.js y traza de ejecución.',
    copyJsonBtn: 'Copiar JSON',
    copiedBtn: '¡Copiado!',
    doneBtn: 'Listo',
    welcomeMessage:
      'Hola, Layla. Soy tu compañero PilloraCare. Revisa la guardia de adherencia, marca una toma, solicita una reposición en farmacia con consentimiento o alerta al cuidador.',
    youLabel: 'Tú',
    companionLabel: 'Asistente PilloraCare',
    thinkingLabel: 'Revisando tu horario de medicamentos...',
    micListening: 'Escuchando con calma — habla ahora.',
    micUnsupported: 'El reconocimiento de voz no es compatible con este navegador.',
    voiceUnsupported: 'La síntesis de voz no está disponible en este navegador.',
    directAlertReason: 'Solicitud de seguimiento urgente desde el panel de PilloraCare',
    toolExecutedPrefix: 'Herramienta ejecutada',
    confirmedBadge: 'Confirmada',
    cancelledBadge: 'Cancelada',
    inspectTraceHint: 'Ver JSON',
    confirmFieldAction: 'Acción',
    confirmFieldEffect: 'Efecto',
    confirmFieldRecipient: 'Destinatario',
    confirmFieldUrgency: 'Urgencia',
    confirmFieldReason: 'Motivo',
  },
};

const runtime = new PilloraAgentRuntime();

function detectBrowserLanguage() {
  const navLang = String(navigator.language || navigator.userLanguage || 'en').toLowerCase();
  if (navLang.startsWith('ar')) return 'ar';
  if (navLang.startsWith('fr')) return 'fr';
  if (navLang.startsWith('es')) return 'es';
  return 'en';
}

function loadSavedVoiceMap() {
  try {
    const raw = window.localStorage.getItem(VOICE_URI_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveVoiceMap(map) {
  try {
    window.localStorage.setItem(VOICE_URI_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage issues
  }
}

let currentPlaceId = window.localStorage.getItem(PLACE_STORAGE_KEY) || 'auto';
if (!PLACE_CONTEXTS[currentPlaceId]) currentPlaceId = 'auto';

const savedLang = window.localStorage.getItem(LANG_STORAGE_KEY);
let currentLang =
  savedLang && I18N[savedLang]
    ? savedLang
    : PLACE_CONTEXTS[currentPlaceId]?.lang || detectBrowserLanguage();

let voiceEnabled = window.localStorage.getItem(VOICE_STORAGE_KEY) !== 'false';
let savedVoiceUriMap = loadSavedVoiceMap();
let availableVoices = [];
let chatMessages = [];
let activeSpecTab = 'network';
let isSendingChat = false;
let activeRecognition = null;
let isSpeakingNow = false;
let speechQueueToken = 0;
let activeHeroMedicationId = null;
let activeSection = 'schedule';

function t(key, ...args) {
  const dict = I18N[currentLang] || I18N.en;
  const entry = dict[key] ?? I18N.en[key];
  return typeof entry === 'function' ? entry(...args) : entry;
}

function getEffectiveLocaleTag() {
  const place = PLACE_CONTEXTS[currentPlaceId];
  if (place && place.localeTag && (!savedLang || place.lang === currentLang)) {
    return place.localeTag;
  }
  const defaults = {
    ar: 'ar-JO',
    fr: 'fr-FR',
    es: 'es-ES',
    en: 'en-US',
  };
  return defaults[currentLang] || navigator.language || 'en-US';
}

function getEffectiveTimeZone() {
  const place = PLACE_CONTEXTS[currentPlaceId];
  return place?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function syncLocaleContextToActions() {
  const place = PLACE_CONTEXTS[currentPlaceId] || PLACE_CONTEXTS.auto;
  const placeLabel = place.labels[currentLang] || place.labels.en;
  setLocaleContext({
    language: currentLang,
    localeTag: getEffectiveLocaleTag(),
    placeId: currentPlaceId,
    placeLabel,
    activeSection,
    timeZone: getEffectiveTimeZone(),
  });
}

function getLocalizedMedName(med) {
  if (!med) return '';
  if (currentLang === 'ar') return med.nameAr || med.name;
  if (currentLang === 'fr') return med.nameFr || med.name;
  if (currentLang === 'es') return med.nameEs || med.name;
  return med.name;
}

function getLocalizedMedInstructions(med) {
  if (!med) return '';
  if (currentLang === 'ar') return med.instructionsAr || med.instructions;
  if (currentLang === 'fr') return med.instructionsFr || med.instructions;
  if (currentLang === 'es') return med.instructionsEs || med.instructions;
  return med.instructions;
}

// --- Smart Voice Scoring, Picker & Smooth Sentence-Chunked Speech ---
function scoreVoiceForLanguage(voice, lang) {
  const vLang = (voice.lang || '').toLowerCase();
  const vName = (voice.name || '').toLowerCase();
  let score = 0;

  if (vLang === lang || vLang.startsWith(`${lang}-`)) {
    score += 100;
  } else if (vLang.startsWith(lang)) {
    score += 80;
  } else {
    return -100;
  }

  // Prefer natural / neural / online / warm female voices
  const highQualityHints = [
    'natural',
    'neural',
    'online',
    'google',
    'enhanced',
    'premium',
    'wavenet',
  ];
  for (const hint of highQualityHints) {
    if (vName.includes(hint)) score += 25;
  }

  const warmFemaleHints = [
    'female',
    'samantha',
    'aria',
    'jenny',
    'sonia',
    'libby',
    'ava',
    'allison',
    'karen',
    'moira',
    'salma',
    'leila',
    'laila',
    'mariam',
    'rana',
    'amira',
    'zahra',
    'hortense',
    'denise',
    'amelie',
    'audrey',
    'monica',
    'elena',
    'lucia',
    'paulina',
    'helena',
  ];
  for (const hint of warmFemaleHints) {
    if (vName.includes(hint)) score += 18;
  }

  const lowQualityHints = ['espeak', 'compact', 'festival', 'flite'];
  for (const hint of lowQualityHints) {
    if (vName.includes(hint)) score -= 45;
  }

  if (voice.localService === false) score += 8;
  return score;
}

function getMatchingSortedVoices(lang) {
  return availableVoices
    .map((voice) => ({ voice, score: scoreVoiceForLanguage(voice, lang) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));
}

function selectBestVoice(lang) {
  const manualUri = savedVoiceUriMap[lang];
  if (manualUri) {
    const manualMatch = availableVoices.find((v) => v.voiceURI === manualUri);
    if (manualMatch) return manualMatch;
  }
  const ranked = getMatchingSortedVoices(lang);
  if (ranked.length > 0) return ranked[0].voice;
  return availableVoices[0] || null;
}

function populateVoicePicker() {
  const select = document.getElementById('voice-picker-select');
  if (!select) return;

  const ranked = getMatchingSortedVoices(currentLang);
  const otherVoices = availableVoices.filter(
    (v) => !ranked.some((r) => r.voice.voiceURI === v.voiceURI)
  );

  select.replaceChildren();

  const autoOpt = document.createElement('option');
  autoOpt.value = '';
  autoOpt.textContent =
    ranked.length > 0
      ? `${t('voiceAutoOption')} — ${ranked[0].voice.name}`
      : t('voiceAutoOption');
  select.appendChild(autoOpt);

  for (const { voice } of ranked) {
    const opt = document.createElement('option');
    opt.value = voice.voiceURI;
    opt.textContent = `${voice.name} (${voice.lang})`;
    select.appendChild(opt);
  }

  if (otherVoices.length > 0 && ranked.length === 0) {
    for (const voice of otherVoices.slice(0, 12)) {
      const opt = document.createElement('option');
      opt.value = voice.voiceURI;
      opt.textContent = `${voice.name} (${voice.lang})`;
      select.appendChild(opt);
    }
  }

  const currentChoice = savedVoiceUriMap[currentLang] || '';
  select.value = [...select.options].some((o) => o.value === currentChoice)
    ? currentChoice
    : '';
}

function refreshVoicesList() {
  if (!('speechSynthesis' in window)) return;
  availableVoices = window.speechSynthesis.getVoices() || [];
  populateVoicePicker();
}

function cleanTextForSpeech(rawText) {
  return String(rawText || '')
    .replace(/[*_`#>]/g, ' ')
    .replace(/[•·]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoCalmSentences(cleanText) {
  if (!cleanText) return [];
  const rawParts = cleanText
    .split(/(?<=[.!?\u061F\u061B\n])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks = [];
  for (const part of rawParts) {
    if (part.length <= 140) {
      chunks.push(part);
    } else {
      const subParts = part.split(/,\s+/).filter(Boolean);
      let buffer = '';
      for (const sub of subParts) {
        if ((buffer + ', ' + sub).length > 130 && buffer) {
          chunks.push(buffer);
          buffer = sub;
        } else {
          buffer = buffer ? `${buffer}, ${sub}` : sub;
        }
      }
      if (buffer) chunks.push(buffer);
    }
  }
  return chunks;
}

function updateVoiceBanner(mode = 'idle', customMessage = '') {
  const banner = document.getElementById('voice-status-banner');
  const stateLabel = document.getElementById('voice-state-label');
  const noteEl = document.getElementById('voice-status-note');
  const stopBtn = document.getElementById('stop-voice-btn');

  if (banner) {
    banner.classList.toggle('is-speaking', mode === 'speaking');
    banner.classList.toggle('is-listening', mode === 'listening');
  }
  if (stopBtn) {
    stopBtn.hidden = mode !== 'speaking';
  }
  if (stateLabel) {
    if (mode === 'speaking') {
      stateLabel.textContent = t('voiceSpeakingLabel');
    } else if (mode === 'listening') {
      stateLabel.textContent = t('voiceListeningLabel');
    } else if (!voiceEnabled) {
      stateLabel.textContent = t('voiceMutedLabel');
    } else {
      stateLabel.textContent = t('voiceReadyLabel');
    }
  }
  if (noteEl) {
    if (customMessage) {
      noteEl.textContent = customMessage;
    } else if (!voiceEnabled) {
      noteEl.textContent = t('voiceMutedHint');
    } else {
      noteEl.textContent = t('voiceIdleHint');
    }
  }
}

function stopSpeaking() {
  speechQueueToken += 1;
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  isSpeakingNow = false;
  updateVoiceBanner('idle');
}

function speakCalmly(text) {
  if (!voiceEnabled || !text) return;
  if (!('speechSynthesis' in window)) {
    updateVoiceBanner('idle', t('voiceUnsupported'));
    return;
  }

  const cleaned = cleanTextForSpeech(text);
  const sentences = splitIntoCalmSentences(cleaned);
  if (sentences.length === 0) return;

  try {
    speechQueueToken += 1;
    const myToken = speechQueueToken;
    window.speechSynthesis.cancel();

    const selectedVoice = selectBestVoice(currentLang);
    const targetLangTag = selectedVoice?.lang || getEffectiveLocaleTag();

    isSpeakingNow = true;
    updateVoiceBanner('speaking', cleaned);

    const speakNext = (index) => {
      if (myToken !== speechQueueToken) return;
      if (index >= sentences.length) {
        isSpeakingNow = false;
        updateVoiceBanner('idle');
        return;
      }

      const utterance = new SpeechSynthesisUtterance(sentences[index]);
      utterance.lang = targetLangTag;
      if (selectedVoice) utterance.voice = selectedVoice;
      utterance.rate = 0.94;
      utterance.pitch = 1.05;
      utterance.volume = 1.0;

      utterance.onend = () => {
        if (myToken !== speechQueueToken) return;
        window.setTimeout(() => speakNext(index + 1), 130);
      };
      utterance.onerror = () => {
        if (myToken !== speechQueueToken) return;
        isSpeakingNow = false;
        updateVoiceBanner('idle');
      };

      window.speechSynthesis.speak(utterance);
    };

    speakNext(0);
  } catch {
    isSpeakingNow = false;
    updateVoiceBanner('idle');
  }
}

function formatCountdownLabel(med) {
  if (!med) return t('allDoneCountdown');
  if (med.status === 'due') return t('dueNowCountdown', med.time);

  const match = /^(\d{1,2}):(\d{2})$/.exec(String(med.time || '').trim());
  if (!match) return t('tomorrowCountdown', med.time);

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const medMinutes = Number(match[1]) * 60 + Number(match[2]);
  const diff = medMinutes - nowMinutes;

  if (diff <= 0) {
    return t('tomorrowCountdown', med.time);
  }

  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  return t('inHoursMinsCountdown', hours, mins, med.time);
}

function showConfirmDialog(details) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const descEl = document.getElementById('confirm-modal-desc');
    const detailsBox = document.getElementById('confirm-modal-details');
    const cancelBtn = document.getElementById('confirm-cancel-btn');
    const approveBtn = document.getElementById('confirm-approve-btn');

    const snapshot = getSnapshot();
    const isPeer = Boolean(details?.isPeerDelegation);

    if (titleEl) {
      titleEl.textContent = isPeer ? t('consentModalTitle') : t('confirmModalTitle');
    }
    if (descEl) {
      descEl.textContent = isPeer ? t('consentModalDesc') : t('confirmModalDesc');
    }
    if (cancelBtn) {
      cancelBtn.textContent = isPeer ? t('declineConsentBtn') : t('cancelBtn');
    }
    if (approveBtn) {
      approveBtn.textContent = isPeer ? t('grantConsentBtn') : t('confirmSendAlertBtn');
      approveBtn.className = isPeer ? 'btn btn-primary' : 'btn btn-danger';
    }

    if (detailsBox) {
      detailsBox.classList.toggle('is-consent', isPeer);
      detailsBox.replaceChildren();
    }
    const rows = isPeer
      ? [
          [t('confirmFieldAction'), details?.toolName || 'website_delegate_pharmacy_care'],
          [t('confirmFieldEffect'), 'irreversible (peer consent)'],
          [t('consentFieldPeer'), details?.peerName || 'Community Pharmacy / Clinic Agent'],
          [t('consentFieldNetwork'), details?.peerNetwork || './peers/community-pharmacy.network.json'],
          [t('consentFieldPayload'), details?.args?.requestText || details?.args?.medicationName || ''],
          [t('consentFieldPrivacy'), t('consentPrivacyValue')],
        ]
      : [
          [t('confirmFieldAction'), details?.toolName || 'website_send_caregiver_alert'],
          [t('confirmFieldEffect'), 'irreversible'],
          [
            t('confirmFieldRecipient'),
            `${details?.args?.recipient || snapshot.patient.caregiverName} (${snapshot.patient.caregiverPhone})`,
          ],
          [t('confirmFieldUrgency'), details?.args?.urgency || 'urgent'],
          [t('confirmFieldReason'), details?.args?.reason || t('directAlertReason')],
        ];

    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'confirm-row';
      const keyEl = document.createElement('span');
      keyEl.className = 'confirm-key';
      keyEl.textContent = k;
      const valEl = document.createElement('span');
      valEl.textContent = String(v);
      row.append(keyEl, valEl);
      detailsBox.appendChild(row);
    }

    modal.hidden = false;
    approveBtn.focus();

    const cleanup = (accepted) => {
      modal.hidden = true;
      cancelBtn.removeEventListener('click', onCancel);
      approveBtn.removeEventListener('click', onApprove);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onEsc);
      resolve(accepted);
    };

    const onCancel = () => cleanup(false);
    const onApprove = () => cleanup(true);
    const onBackdrop = (e) => {
      if (e.target === modal) cleanup(false);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };

    cancelBtn.addEventListener('click', onCancel);
    approveBtn.addEventListener('click', onApprove);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onEsc);
  });
}

function renderPlaceOptionsTranslations() {
  const placeSelect = document.getElementById('place-select');
  if (!placeSelect) return;
  const optionKeys = {
    auto: 'placeOptionAuto',
    home_en: 'placeOptionHomeEn',
    jordan_ar: 'placeOptionJordanAr',
    france_fr: 'placeOptionFranceFr',
    spain_es: 'placeOptionSpainEs',
  };
  for (const opt of placeSelect.options) {
    const key = optionKeys[opt.value];
    if (key) opt.textContent = t(key);
  }
  placeSelect.value = currentPlaceId;
}

function renderStaticTranslations() {
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';

  const langSelect = document.getElementById('lang-select');
  if (langSelect) langSelect.value = currentLang;

  renderPlaceOptionsTranslations();
  populateVoicePicker();

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key && typeof I18N[currentLang][key] === 'string') {
      el.textContent = I18N[currentLang][key];
    }
  });

  const chatInput = document.getElementById('chat-input');
  if (chatInput) chatInput.placeholder = t('chatInputPlaceholder');

  const confirmDesc = document.getElementById('confirm-modal-desc');
  if (confirmDesc) confirmDesc.textContent = t('confirmModalDesc');

  const voiceLabel = document.getElementById('voice-toggle-label');
  if (voiceLabel) voiceLabel.textContent = voiceEnabled ? t('voiceOn') : t('voiceMuted');

  const toggleKeyBtn = document.getElementById('toggle-key-visibility-btn');
  const keyInput = document.getElementById('llm-apikey-input');
  if (toggleKeyBtn && keyInput) {
    toggleKeyBtn.textContent = keyInput.type === 'password' ? t('showBtn') : t('hideBtn');
  }

  const settingsBody = document.getElementById('llm-settings-body');
  const settingsChevron = document.getElementById('settings-chevron');
  if (settingsBody && settingsChevron) {
    settingsChevron.textContent = settingsBody.hidden ? t('configureBtn') : t('hideConfigBtn');
  }

  if (!isSpeakingNow && !activeRecognition) {
    updateVoiceBanner('idle');
  }
}

function renderHeroCard(snapshot) {
  const { medications, adherence } = snapshot;
  const heroCard = document.querySelector('.hero-care-card');
  const countdownEl = document.getElementById('hero-countdown-label');
  const doseTitleEl = document.getElementById('hero-dose-title');
  const doseGuidanceEl = document.getElementById('hero-dose-guidance');
  const doseActionsEl = document.getElementById('hero-dose-actions');

  const nextMed =
    medications.find((m) => m.status === 'due') ||
    medications.find((m) => m.status === 'upcoming') ||
    null;

  activeHeroMedicationId = nextMed ? nextMed.id : null;

  if (heroCard) {
    heroCard.classList.toggle('hero-due', nextMed?.status === 'due');
    heroCard.classList.toggle('hero-complete', !nextMed);
  }

  if (!nextMed) {
    if (countdownEl) countdownEl.textContent = t('allDoneCountdown');
    if (doseTitleEl) doseTitleEl.textContent = t('allDoneTitle');
    if (doseGuidanceEl) doseGuidanceEl.textContent = t('allDoneGuidance');
    if (doseActionsEl) doseActionsEl.hidden = true;
  } else {
    const medName = getLocalizedMedName(nextMed);
    const medInstr = getLocalizedMedInstructions(nextMed);
    if (countdownEl) countdownEl.textContent = formatCountdownLabel(nextMed);
    if (doseTitleEl) doseTitleEl.textContent = `${medName} · ${nextMed.dosage}`;
    if (doseGuidanceEl) doseGuidanceEl.textContent = medInstr;
    if (doseActionsEl) doseActionsEl.hidden = false;
  }

  const ringCircle = document.getElementById('adherence-ring-circle');
  const ringPct = document.getElementById('adherence-ring-pct');
  const adherenceText = document.getElementById('adherence-summary-text');
  const breakdownText = document.getElementById('adherence-breakdown-text');
  const progressBar = document.getElementById('adherence-progress-bar');
  const progressFill = document.getElementById('adherence-progress-fill');

  if (ringCircle) {
    const offset = RING_CIRCUMFERENCE * (1 - adherence.percent / 100);
    ringCircle.setAttribute('stroke-dasharray', RING_CIRCUMFERENCE.toFixed(2));
    ringCircle.setAttribute('stroke-dashoffset', offset.toFixed(2));
  }
  if (ringPct) ringPct.textContent = `${adherence.percent}%`;
  if (adherenceText) {
    adherenceText.textContent = t('adherenceSummary', adherence.taken, adherence.total);
  }
  if (breakdownText) {
    breakdownText.textContent = t(
      'breakdownLabel',
      adherence.taken,
      adherence.due,
      adherence.upcoming
    );
  }
  if (progressBar) progressBar.setAttribute('aria-valuenow', String(adherence.percent));
  if (progressFill) progressFill.style.width = `${adherence.percent}%`;
}

function renderState(snapshot = getSnapshot()) {
  const { patient, medications, alerts, context } = snapshot;

  const heading = document.getElementById('patient-heading');
  const ageLabel = document.getElementById('patient-age-label');
  const caregiverLabel = document.getElementById('patient-caregiver-label');
  const avatar = document.getElementById('patient-avatar');
  const placeTimeEl = document.getElementById('place-time-display');

  if (heading) heading.textContent = currentLang === 'ar' ? patient.nameAr : patient.name;
  if (ageLabel) ageLabel.textContent = t('ageLabel', patient.age);
  if (caregiverLabel) {
    caregiverLabel.textContent = t(
      'caregiverLabel',
      currentLang === 'ar' ? patient.caregiverNameAr : patient.caregiverName
    );
  }
  if (avatar) avatar.textContent = currentLang === 'ar' ? 'لم' : 'LA';
  if (placeTimeEl && context) {
    placeTimeEl.textContent = `${context.placeLabel} · ${context.localDateFormatted} ${context.localTimeFormatted}`;
  }

  renderHeroCard(snapshot);

  // Adherence & Schedule Guard insight strip
  const guardStepsEl = document.getElementById('adherence-guard-steps');
  const guardCtxEl = document.getElementById('adherence-guard-context');
  if (guardStepsEl) {
    const guardReport = computeAdherenceGuardReport(snapshot);
    if (guardCtxEl) {
      guardCtxEl.textContent = `${guardReport.contextSummary} · ${guardReport.adherence.percent}%`;
    }
    guardStepsEl.replaceChildren();
    for (const step of guardReport.actionableNextSteps) {
      const li = document.createElement('li');
      li.textContent = step;
      guardStepsEl.appendChild(li);
    }
  }

  // Medication list
  const medList = document.getElementById('medication-list');
  if (medList) {
    medList.replaceChildren();
    for (const med of medications) {
      const item = document.createElement('article');
      item.className = `med-item status-${med.status}`;

      const head = document.createElement('div');
      head.className = 'med-head';

      const titleGroup = document.createElement('div');
      titleGroup.className = 'med-title-group';

      const nameEl = document.createElement('h3');
      nameEl.className = 'med-name';
      nameEl.textContent = getLocalizedMedName(med);

      const metaEl = document.createElement('div');
      metaEl.className = 'med-meta';

      const timeEl = document.createElement('span');
      timeEl.className = 'med-time tabular-nums';
      timeEl.textContent = med.time;

      const sep1 = document.createElement('span');
      sep1.className = 'meta-sep';
      sep1.setAttribute('aria-hidden', 'true');
      sep1.textContent = '·';

      const dosageEl = document.createElement('span');
      dosageEl.textContent = med.dosage;

      metaEl.append(timeEl, sep1, dosageEl);

      if (med.snoozedMinutes > 0 && med.status !== 'taken') {
        const sep2 = document.createElement('span');
        sep2.className = 'meta-sep';
        sep2.setAttribute('aria-hidden', 'true');
        sep2.textContent = '·';
        const snoozeEl = document.createElement('span');
        snoozeEl.textContent = t('snoozedNote', med.snoozedMinutes);
        metaEl.append(sep2, snoozeEl);
      }

      titleGroup.append(nameEl, metaEl);

      const badge = document.createElement('span');
      badge.className = `status-badge ${med.status}`;
      badge.textContent =
        med.status === 'taken'
          ? `✓ ${t('statusTaken')}`
          : med.status === 'due'
          ? `! ${t('statusDue')}`
          : t('statusUpcoming');

      head.append(titleGroup, badge);

      const instrEl = document.createElement('p');
      instrEl.className = 'med-instructions';
      instrEl.textContent = getLocalizedMedInstructions(med);

      item.append(head, instrEl);

      if (med.status === 'taken') {
        const stamp = document.createElement('div');
        stamp.className = 'med-taken-stamp tabular-nums';
        stamp.textContent = t('takenAtLabel', med.takenAt || med.time);
        item.appendChild(stamp);
      } else {
        const actionsRow = document.createElement('div');
        actionsRow.className = 'med-actions';

        const takeBtn = document.createElement('button');
        takeBtn.type = 'button';
        takeBtn.className = med.status === 'due' ? 'btn btn-primary' : 'btn btn-soft';
        const takeLabel = document.createElement('span');
        takeLabel.textContent = t('markTakenBtn');
        const takeEffect = document.createElement('span');
        takeEffect.className = med.status === 'due' ? 'effect-tag on-dark' : 'effect-tag write';
        takeEffect.textContent = 'write';
        takeBtn.append(takeLabel, takeEffect);
        takeBtn.addEventListener('click', async () => {
          const res = await executeAction('mark_dose_taken', { medicationId: med.id });
          if (res.ok) {
            const label = getLocalizedMedName(med);
            const spokenMap = {
              ar: `تم تسجيل جرعة ${label}.`,
              fr: `${label} enregistré comme pris.`,
              es: `${label} marcado como tomado.`,
              en: `Marked ${label} as taken.`,
            };
            const spoken = spokenMap[currentLang] || spokenMap.en;
            updateVoiceBanner('idle', spoken);
            speakCalmly(spoken);
          }
        });

        const snoozeBtn = document.createElement('button');
        snoozeBtn.type = 'button';
        snoozeBtn.className = 'btn btn-secondary';
        const snoozeLabel = document.createElement('span');
        snoozeLabel.textContent = t('snoozeBtn');
        const snoozeEffect = document.createElement('span');
        snoozeEffect.className = 'effect-tag write';
        snoozeEffect.textContent = 'write';
        snoozeBtn.append(snoozeLabel, snoozeEffect);
        snoozeBtn.addEventListener('click', async () => {
          const res = await executeAction('snooze_dose', {
            medicationId: med.id,
            minutes: 30,
          });
          if (res.ok) {
            const label = getLocalizedMedName(med);
            const spokenMap = {
              ar: `تم تأجيل ${label} إلى الساعة ${res.updatedMedication.time}.`,
              fr: `${label} reporté de 30 minutes à ${res.updatedMedication.time}.`,
              es: `${label} pospuesto 30 minutos a las ${res.updatedMedication.time}.`,
              en: `Snoozed ${label} by 30 minutes to ${res.updatedMedication.time}.`,
            };
            const spoken = spokenMap[currentLang] || spokenMap.en;
            updateVoiceBanner('idle', spoken);
            speakCalmly(spoken);
          }
        });

        actionsRow.append(takeBtn, snoozeBtn);
        item.appendChild(actionsRow);
      }

      medList.appendChild(item);
    }
  }

  // Caregiver contact & alert log
  const cgName = document.getElementById('caregiver-contact-name');
  const cgPhone = document.getElementById('caregiver-phone');
  const cgNote = document.getElementById('caregiver-note-text');
  const alertLogEl = document.getElementById('caregiver-alert-log');

  if (cgName) {
    const nameVal = currentLang === 'ar' ? patient.caregiverNameAr : patient.caregiverName;
    const relVal =
      currentLang === 'ar'
        ? patient.caregiverRelationAr
        : currentLang === 'fr'
        ? patient.caregiverRelationFr
        : currentLang === 'es'
        ? patient.caregiverRelationEs
        : patient.caregiverRelation;
    cgName.textContent = `${nameVal} (${relVal})`;
  }
  if (cgPhone) cgPhone.textContent = patient.caregiverPhone;
  if (cgNote) {
    cgNote.textContent =
      currentLang === 'ar'
        ? patient.caregiverNotesAr
        : currentLang === 'fr'
        ? patient.caregiverNotesFr
        : currentLang === 'es'
        ? patient.caregiverNotesEs
        : patient.caregiverNotes;
  }

  if (alertLogEl) {
    alertLogEl.replaceChildren();
    if (!alerts || alerts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent = t('noAlertsYet');
      alertLogEl.appendChild(empty);
    } else {
      for (const alert of alerts) {
        const entry = document.createElement('div');
        entry.className = 'alert-log-item';
        entry.textContent = `[${alert.sentAt}] ${alert.recipient} — ${alert.reason}`;
        alertLogEl.appendChild(entry);
      }
    }
  }

  const peerLogEl = document.getElementById('peer-delegation-log');
  if (peerLogEl) {
    const peerLogs = snapshot.peerLogs || [];
    peerLogEl.replaceChildren();
    if (peerLogs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-note';
      empty.textContent = t('noPeerDelegationsYet');
      peerLogEl.appendChild(empty);
    } else {
      for (const log of peerLogs) {
        const entry = document.createElement('div');
        entry.className = 'peer-log-item';
        const pharmacyInfo = log.pharmacyName ? ` · ${log.pharmacyName}` : '';
        const statusInfo = log.estimatedReady ? ` (${log.estimatedReady})` : '';
        entry.textContent = `[${log.timestamp}] ${log.peerAgent}${pharmacyInfo} (${log.ticketId}) — ${log.minimalRequestText}${statusInfo}`;
        peerLogEl.appendChild(entry);
      }
    }
  }
}

function renderChat() {
  const stream = document.getElementById('chat-stream');
  if (!stream) return;
  stream.replaceChildren();

  for (const msg of chatMessages) {
    const wrapper = document.createElement('div');
    wrapper.className = `chat-msg ${msg.role}`;

    const sender = document.createElement('div');
    sender.className = 'chat-sender';
    sender.textContent = msg.role === 'user' ? t('youLabel') : t('companionLabel');
    wrapper.appendChild(sender);

    if (Array.isArray(msg.toolTraces) && msg.toolTraces.length > 0) {
      const traceList = document.createElement('div');
      traceList.className = 'tool-trace-list';

      for (const trace of msg.toolTraces) {
        const card = document.createElement('div');
        card.className = 'tool-trace-card';

        const summaryBtn = document.createElement('button');
        summaryBtn.type = 'button';
        summaryBtn.className = 'tool-trace-summary';
        summaryBtn.setAttribute('aria-expanded', 'false');

        const left = document.createElement('span');
        left.className = 'tool-trace-left';

        const prefixTag = document.createElement('span');
        prefixTag.className = 'tool-exec-prefix';
        prefixTag.textContent = t('toolExecutedPrefix');

        const toolTag = document.createElement('span');
        toolTag.className = 'tool-name-tag';
        toolTag.textContent = trace.toolName;

        const effTag = document.createElement('span');
        effTag.className = `effect-tag ${trace.effect}`;
        effTag.textContent = trace.effect;

        left.append(prefixTag, toolTag, effTag);

        if (trace.confirmationRequired) {
          const confTag = document.createElement('span');
          confTag.className = `confirm-status-tag ${trace.confirmed ? 'confirmed' : 'cancelled'}`;
          confTag.textContent = trace.confirmed ? t('confirmedBadge') : t('cancelledBadge');
          left.appendChild(confTag);
        }

        const right = document.createElement('span');
        right.className = 'tool-trace-right';

        const timing = document.createElement('span');
        timing.className = 'mono';
        timing.textContent = `${trace.durationMs}ms`;

        const inspectLabel = document.createElement('span');
        inspectLabel.textContent = t('inspectTraceHint');

        right.append(timing, inspectLabel);
        summaryBtn.append(left, right);

        const detail = document.createElement('pre');
        detail.className = 'tool-trace-detail';
        detail.hidden = true;
        detail.textContent = JSON.stringify(
          {
            tool: trace.toolName,
            effect: trace.effect,
            args: trace.args,
            confirmationRequired: trace.confirmationRequired,
            confirmed: trace.confirmed,
            result: trace.result,
          },
          null,
          2
        );

        summaryBtn.addEventListener('click', () => {
          const nextHidden = !detail.hidden;
          detail.hidden = nextHidden;
          summaryBtn.setAttribute('aria-expanded', String(!nextHidden));
        });

        card.append(summaryBtn, detail);
        traceList.appendChild(card);
      }

      wrapper.appendChild(traceList);
    }

    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    bubble.textContent = msg.content;
    wrapper.appendChild(bubble);

    stream.appendChild(wrapper);
  }

  stream.scrollTop = stream.scrollHeight;
}

async function handleSendMessage(rawText) {
  const userMessage = String(rawText || '').trim();
  if (!userMessage || isSendingChat) return;

  isSendingChat = true;
  const sendBtn = document.getElementById('chat-send-btn');
  const inputEl = document.getElementById('chat-input');
  if (sendBtn) sendBtn.disabled = true;

  chatMessages.push({ role: 'user', content: userMessage });
  renderChat();
  if (inputEl) inputEl.value = '';

  const pendingMsg = {
    role: 'assistant',
    content: t('thinkingLabel'),
    toolTraces: [],
  };
  chatMessages.push(pendingMsg);
  renderChat();

  try {
    const historyForModel = chatMessages.slice(0, -1);
    const response = await runtime.runTurn({
      userMessage,
      history: historyForModel,
      language: currentLang,
    });

    pendingMsg.content = response.text;
    pendingMsg.toolTraces = response.toolTraces || [];
    renderChat();
    speakCalmly(response.text);
  } catch (err) {
    pendingMsg.content = `Error: ${err instanceof Error ? err.message : String(err)}`;
    renderChat();
  } finally {
    isSendingChat = false;
    if (sendBtn) sendBtn.disabled = false;
  }
}

function applyLanguageAndContext({ lang, placeId, persist = true }) {
  if (placeId && PLACE_CONTEXTS[placeId]) {
    currentPlaceId = placeId;
    if (persist) window.localStorage.setItem(PLACE_STORAGE_KEY, currentPlaceId);
  }

  if (lang && I18N[lang]) {
    currentLang = lang;
    if (persist) window.localStorage.setItem(LANG_STORAGE_KEY, currentLang);
  }

  if (chatMessages.length === 1 && chatMessages[0].role === 'assistant') {
    chatMessages[0].content = t('welcomeMessage');
  }

  syncLocaleContextToActions();
  renderStaticTranslations();
  renderState();
  renderChat();
}

function handleNavigationContextFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const queryPlace = params.get('place');
  const queryLang = params.get('lang');
  const hash = window.location.hash || '';

  if (hash.includes('caregiver')) activeSection = 'caregiver';
  else if (hash.includes('assistant')) activeSection = 'assistant';
  else if (hash.includes('schedule')) activeSection = 'schedule';

  let nextPlace = null;
  let nextLang = null;

  if (queryPlace && PLACE_CONTEXTS[queryPlace]) {
    nextPlace = queryPlace;
    nextLang = PLACE_CONTEXTS[queryPlace].lang || currentLang;
  }
  if (queryLang && I18N[queryLang]) {
    nextLang = queryLang;
  }

  if (hash.startsWith('#place=')) {
    const p = hash.replace('#place=', '').trim();
    if (PLACE_CONTEXTS[p]) {
      nextPlace = p;
      nextLang = PLACE_CONTEXTS[p].lang || currentLang;
    }
  }

  if (nextPlace || nextLang) {
    applyLanguageAndContext({
      placeId: nextPlace || currentPlaceId,
      lang: nextLang || currentLang,
      persist: true,
    });
  } else {
    syncLocaleContextToActions();
    renderState();
  }
}

function syncSettingsUi() {
  const settings = runtime.settings;
  const providerSelect = document.getElementById('llm-provider-select');
  const byoContainer = document.getElementById('byo-fields-container');
  const endpointInput = document.getElementById('llm-endpoint-input');
  const modelInput = document.getElementById('llm-model-input');
  const apiKeyInput = document.getElementById('llm-apikey-input');
  const summaryEl = document.getElementById('active-provider-summary');

  if (providerSelect) providerSelect.value = settings.provider;
  if (byoContainer) byoContainer.hidden = settings.provider === 'demo';
  if (endpointInput) endpointInput.value = settings.baseUrl;
  if (modelInput) modelInput.value = settings.model;
  if (apiKeyInput) apiKeyInput.value = settings.apiKey;

  if (summaryEl) {
    const preset = PROVIDER_PRESETS[settings.provider] || PROVIDER_PRESETS.demo;
    summaryEl.textContent =
      settings.provider === 'demo'
        ? preset.label
        : `${preset.label} · ${settings.model || preset.defaultModel}`;
  }
}

function renderSpecViewer() {
  const viewer = document.getElementById('spec-code-viewer');
  if (!viewer) return;

  let payload;
  if (activeSpecTab === 'network') {
    payload = runtime.network;
  } else if (activeSpecTab === 'manifest') {
    payload = runtime.manifest;
  } else if (activeSpecTab === 'peer') {
    payload = runtime.peerNetworks?.community_pharmacy_agent || {};
  } else if (activeSpecTab === 'agentNetwork') {
    payload = runtime.getResolvedAgentNetworkDoc();
  } else {
    payload = runtime.traceLog;
  }

  viewer.textContent = JSON.stringify(payload, null, 2);
}

function openSpecModal() {
  renderSpecViewer();
  const modal = document.getElementById('spec-modal');
  if (modal) modal.hidden = false;
}

function setupVoiceRecognition() {
  const micBtn = document.getElementById('mic-btn');
  if (!micBtn) return;

  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition || null;

  micBtn.addEventListener('click', () => {
    if (!SpeechRecognition) {
      updateVoiceBanner('idle', t('micUnsupported'));
      return;
    }

    if (activeRecognition) {
      activeRecognition.stop();
      activeRecognition = null;
      micBtn.classList.remove('listening');
      updateVoiceBanner('idle');
      return;
    }

    stopSpeaking();

    const recognition = new SpeechRecognition();
    recognition.lang = getEffectiveLocaleTag();
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    activeRecognition = recognition;
    micBtn.classList.add('listening');
    updateVoiceBanner('listening', t('micListening'));

    recognition.onresult = (event) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        const input = document.getElementById('chat-input');
        if (input) input.value = transcript;
        updateVoiceBanner('idle');
        handleSendMessage(transcript);
      }
    };

    recognition.onerror = () => {
      updateVoiceBanner('idle');
    };

    recognition.onend = () => {
      activeRecognition = null;
      micBtn.classList.remove('listening');
      if (!isSpeakingNow) {
        updateVoiceBanner('idle');
      }
    };

    recognition.start();
  });
}

async function bootstrap() {
  setConfirmationHandler(showConfirmDialog);
  runtime.setConfirmHandler(showConfirmDialog);

  await runtime.init();

  if ('speechSynthesis' in window) {
    refreshVoicesList();
    window.speechSynthesis.addEventListener('voiceschanged', refreshVoicesList);
  }

  syncLocaleContextToActions();

  chatMessages = [
    {
      role: 'assistant',
      content: t('welcomeMessage'),
      toolTraces: [],
    },
  ];

  subscribe((snapshot) => renderState(snapshot));
  handleNavigationContextFromUrl();
  renderStaticTranslations();
  renderState();
  renderChat();
  syncSettingsUi();
  setupVoiceRecognition();

  window.addEventListener('hashchange', handleNavigationContextFromUrl);
  window.addEventListener('popstate', handleNavigationContextFromUrl);

  // Refresh live countdown & localized clock every 30 seconds
  window.setInterval(() => {
    renderState(getSnapshot());
  }, 30000);

  // Header Language Select (4 languages)
  document.getElementById('lang-select')?.addEventListener('change', (e) => {
    const nextLang = e.target.value;
    applyLanguageAndContext({ lang: nextLang, placeId: currentPlaceId, persist: true });
  });

  // Place / Region Context Switcher
  document.getElementById('place-select')?.addEventListener('change', (e) => {
    const nextPlaceId = e.target.value;
    const placeCfg = PLACE_CONTEXTS[nextPlaceId] || PLACE_CONTEXTS.auto;
    const nextLang = placeCfg.lang || detectBrowserLanguage();
    applyLanguageAndContext({ lang: nextLang, placeId: nextPlaceId, persist: true });
  });

  // Reset to System Default Locale
  document.getElementById('reset-locale-btn')?.addEventListener('click', () => {
    window.localStorage.removeItem(LANG_STORAGE_KEY);
    window.localStorage.removeItem(PLACE_STORAGE_KEY);
    const sysLang = detectBrowserLanguage();
    applyLanguageAndContext({ lang: sysLang, placeId: 'auto', persist: false });
  });

  // Voice Picker Select
  document.getElementById('voice-picker-select')?.addEventListener('change', (e) => {
    const uri = e.target.value;
    if (uri) {
      savedVoiceUriMap[currentLang] = uri;
    } else {
      delete savedVoiceUriMap[currentLang];
    }
    saveVoiceMap(savedVoiceUriMap);
  });

  // Test Voice Button
  document.getElementById('test-voice-btn')?.addEventListener('click', () => {
    if (!voiceEnabled) {
      voiceEnabled = true;
      window.localStorage.setItem(VOICE_STORAGE_KEY, 'true');
      renderStaticTranslations();
    }
    speakCalmly(t('testVoiceSample'));
  });

  // Hero Next Dose quick actions
  document.getElementById('hero-mark-taken-btn')?.addEventListener('click', async () => {
    if (!activeHeroMedicationId) return;
    const res = await executeAction('mark_dose_taken', { medicationId: activeHeroMedicationId });
    if (res.ok) {
      const label = getLocalizedMedName(res.updatedMedication);
      const spokenMap = {
        ar: `تم تسجيل جرعة ${label}.`,
        fr: `${label} enregistré comme pris.`,
        es: `${label} marcado como tomado.`,
        en: `Marked ${label} as taken.`,
      };
      const spoken = spokenMap[currentLang] || spokenMap.en;
      updateVoiceBanner('idle', spoken);
      speakCalmly(spoken);
    }
  });

  document.getElementById('hero-snooze-btn')?.addEventListener('click', async () => {
    if (!activeHeroMedicationId) return;
    const res = await executeAction('snooze_dose', {
      medicationId: activeHeroMedicationId,
      minutes: 30,
    });
    if (res.ok) {
      const label = getLocalizedMedName(res.updatedMedication);
      const spokenMap = {
        ar: `تم تأجيل ${label} إلى الساعة ${res.updatedMedication.time}.`,
        fr: `${label} reporté de 30 minutes à ${res.updatedMedication.time}.`,
        es: `${label} pospuesto 30 minutos a las ${res.updatedMedication.time}.`,
        en: `Snoozed ${label} by 30 minutes to ${res.updatedMedication.time}.`,
      };
      const spoken = spokenMap[currentLang] || spokenMap.en;
      updateVoiceBanner('idle', spoken);
      speakCalmly(spoken);
    }
  });

  // Calm Voice Mute / Unmute
  document.getElementById('voice-toggle-btn')?.addEventListener('click', () => {
    voiceEnabled = !voiceEnabled;
    window.localStorage.setItem(VOICE_STORAGE_KEY, String(voiceEnabled));
    if (!voiceEnabled) {
      stopSpeaking();
    }
    renderStaticTranslations();
    if (voiceEnabled) {
      speakCalmly(t('testVoiceSample'));
    }
  });

  document.getElementById('stop-voice-btn')?.addEventListener('click', () => {
    stopSpeaking();
  });

  // Read Schedule Aloud
  document.getElementById('read-schedule-btn')?.addEventListener('click', async () => {
    const stateRes = await executeAction('get_medication_state', {});
    const meds = stateRes.medications || [];
    const summary = meds
      .map((m) => {
        const name = getLocalizedMedName(m);
        if (currentLang === 'ar') {
          const st = m.status === 'taken' ? 'تم تناوله' : m.status === 'due' ? 'مستحق الآن' : 'قادم';
          return `${name}، ${m.dosage}، الساعة ${m.time}، ${st}.`;
        }
        if (currentLang === 'fr') {
          const st = m.status === 'taken' ? 'déjà pris' : m.status === 'due' ? 'à prendre maintenant' : 'à venir';
          return `${name}, ${m.dosage} à ${m.time}, ${st}.`;
        }
        if (currentLang === 'es') {
          const st = m.status === 'taken' ? 'ya tomado' : m.status === 'due' ? 'pendiente ahora' : 'próximo';
          return `${name}, ${m.dosage} a las ${m.time}, ${st}.`;
        }
        const st = m.status === 'taken' ? 'already taken' : m.status === 'due' ? 'due now' : 'upcoming';
        return `${name}, ${m.dosage} at ${m.time}, ${st}.`;
      })
      .join(' ');

    if (!voiceEnabled) {
      voiceEnabled = true;
      window.localStorage.setItem(VOICE_STORAGE_KEY, 'true');
      renderStaticTranslations();
    }
    updateVoiceBanner('idle', summary);
    speakCalmly(summary);
  });

  // Reset Demo Day
  document.getElementById('reset-demo-btn')?.addEventListener('click', () => {
    resetDemoState();
    stopSpeaking();
  });

  // Direct Caregiver Alert Button
  document.getElementById('direct-alert-btn')?.addEventListener('click', async () => {
    const res = await executeAction('send_caregiver_alert', {
      reason: t('directAlertReason'),
      urgency: 'urgent',
    });
    if (res.ok) {
      const msgMap = {
        ar: `تم إرسال تنبيه عاجل إلى ${res.alert.recipient}.`,
        fr: `Alerte urgente envoyée à ${res.alert.recipient}.`,
        es: `Alerta urgente enviada a ${res.alert.recipient}.`,
        en: `Urgent caregiver alert sent to ${res.alert.recipient}.`,
      };
      const msg = msgMap[currentLang] || msgMap.en;
      updateVoiceBanner('idle', msg);
      speakCalmly(msg);
    }
  });

  // Direct Pharmacy Refill Peer Delegation Button (requires Visitor Consent Card)
  document.getElementById('direct-pharmacy-btn')?.addEventListener('click', async () => {
    const snap = getSnapshot();
    const targetMed =
      snap.medications.find((m) => m.status === 'due') || snap.medications[0];
    const medName = targetMed?.name || 'Metformin';
    const res = await executeAction('delegate_pharmacy_care', {
      taskType: 'request_refill',
      medicationName: medName,
      note: `Request demo refill for ${medName}`,
    });
    if (res.ok) {
      const ticket = res.peerResponse?.ticketId || 'RX-DEMO';
      const msgMap = {
        ar: `تمت الموافقة وإرسال طلب إعادة صرف ${medName} إلى وكيل الصيدلية (${ticket}).`,
        fr: `Consentement accordé : demande de renouvellement pour ${medName} transmise (${ticket}).`,
        es: `Consentimiento otorgado: solicitud de reposición para ${medName} enviada (${ticket}).`,
        en: `Consent granted: demo refill request for ${medName} sent to Community Pharmacy Agent (${ticket}).`,
      };
      const msg = msgMap[currentLang] || msgMap.en;
      updateVoiceBanner('idle', msg);
      speakCalmly(msg);
    }
  });

  // Add Medication Modal
  document.getElementById('open-add-med-btn')?.addEventListener('click', () => {
    const modal = document.getElementById('add-med-modal');
    if (modal) modal.hidden = false;
    document.getElementById('med-name-input')?.focus();
  });

  document.getElementById('add-med-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('med-name-input').value;
    const dosage = document.getElementById('med-dosage-input').value;
    const time = document.getElementById('med-time-input').value;
    const instructions = document.getElementById('med-instructions-input').value;

    const res = await executeAction('add_medication_reminder', {
      name,
      dosage,
      time,
      instructions,
    });
    if (res.ok) {
      e.target.reset();
      document.getElementById('med-time-input').value = '09:00';
      document.getElementById('add-med-modal').hidden = true;
      const msgMap = {
        ar: `تمت إضافة تذكير ${res.addedMedication.name} الساعة ${res.addedMedication.time}.`,
        fr: `Rappel ajouté pour ${res.addedMedication.name} à ${res.addedMedication.time}.`,
        es: `Recordatorio añadido para ${res.addedMedication.name} a las ${res.addedMedication.time}.`,
        en: `Added reminder for ${res.addedMedication.name} at ${res.addedMedication.time}.`,
      };
      const msg = msgMap[currentLang] || msgMap.en;
      updateVoiceBanner('idle', msg);
      speakCalmly(msg);
    }
  });

  // One-Click Agentic Web Prompt Cards
  document.querySelectorAll('.prompt-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSection = 'assistant';
      syncLocaleContextToActions();
      const titleEl = btn.querySelector('.prompt-card-title');
      handleSendMessage(titleEl ? titleEl.textContent : btn.textContent);
    });
  });

  // Chat Form Submit
  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    activeSection = 'assistant';
    syncLocaleContextToActions();
    const input = document.getElementById('chat-input');
    handleSendMessage(input?.value || '');
  });

  // BYO-LLM Settings Panel
  const settingsToggleBtn = document.getElementById('settings-toggle-btn');
  const settingsBody = document.getElementById('llm-settings-body');
  const settingsChevron = document.getElementById('settings-chevron');
  settingsToggleBtn?.addEventListener('click', () => {
    const nextHidden = !settingsBody.hidden;
    settingsBody.hidden = nextHidden;
    settingsToggleBtn.setAttribute('aria-expanded', String(!nextHidden));
    if (settingsChevron) {
      settingsChevron.textContent = nextHidden ? t('configureBtn') : t('hideConfigBtn');
    }
  });

  document.getElementById('llm-provider-select')?.addEventListener('change', (e) => {
    const provider = e.target.value;
    const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.demo;
    runtime.saveSettings({
      ...runtime.settings,
      provider,
      baseUrl: preset.baseUrl || runtime.settings.baseUrl,
      model: preset.defaultModel || runtime.settings.model,
    });
    syncSettingsUi();
  });

  const saveFieldChanges = () => {
    runtime.saveSettings({
      provider: document.getElementById('llm-provider-select').value,
      baseUrl: document.getElementById('llm-endpoint-input').value,
      model: document.getElementById('llm-model-input').value,
      apiKey: document.getElementById('llm-apikey-input').value,
    });
    syncSettingsUi();
  };

  document.getElementById('llm-endpoint-input')?.addEventListener('change', saveFieldChanges);
  document.getElementById('llm-model-input')?.addEventListener('change', saveFieldChanges);
  document.getElementById('llm-apikey-input')?.addEventListener('input', saveFieldChanges);

  document.getElementById('toggle-key-visibility-btn')?.addEventListener('click', () => {
    const input = document.getElementById('llm-apikey-input');
    input.type = input.type === 'password' ? 'text' : 'password';
    renderStaticTranslations();
  });

  document.getElementById('clear-key-btn')?.addEventListener('click', () => {
    runtime.saveSettings({ ...runtime.settings, apiKey: '' });
    syncSettingsUi();
  });

  // Spec & Network Inspector Triggers
  document.getElementById('inspect-spec-btn')?.addEventListener('click', openSpecModal);
  document.getElementById('mobile-spec-btn')?.addEventListener('click', openSpecModal);
  document.getElementById('nav-spec-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    openSpecModal();
  });

  document.querySelectorAll('.spec-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeSpecTab = tabBtn.getAttribute('data-spec-tab') || 'network';
      document.querySelectorAll('.spec-tab').forEach((b) => {
        const isActive = b === tabBtn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', String(isActive));
      });
      renderSpecViewer();
    });
  });

  document.getElementById('copy-spec-btn')?.addEventListener('click', async () => {
    const viewer = document.getElementById('spec-code-viewer');
    const copyBtn = document.getElementById('copy-spec-btn');
    if (!viewer || !navigator.clipboard) return;
    await navigator.clipboard.writeText(viewer.textContent || '');
    copyBtn.textContent = t('copiedBtn');
    setTimeout(() => {
      copyBtn.textContent = t('copyJsonBtn');
    }, 1600);
  });

  // Close Modals
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close-modal');
      const modal = document.getElementById(id);
      if (modal) modal.hidden = true;
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && backdrop.id !== 'confirm-modal') {
        backdrop.hidden = true;
      }
    });
  });
}

bootstrap();
