import crypto from 'crypto';
import { classifyRiskBand, DOSAGE_CEILINGS_MG_PER_DAY, SAFETY_THRESHOLDS } from './config.ts';
import type {
  ContraindicationAlert,
  DrugInteraction,
  FoodInteraction,
  Medication,
  OCRResult,
  PatientRecord,
  RiskRadarScores,
  RxNormEntry,
  ScheduleConflict,
  ScheduleDose,
  SeverityLevel,
} from './models.ts';

export const RXNORM_DATABASE: Record<string, RxNormEntry> = {
  warfarin: {
    rxcui: '11289',
    generic_name: 'warfarin',
    brand_names: ['Coumadin', 'Jantoven'],
    drug_class: 'Vitamin K Antagonist (Anticoagulant)',
    fda_boxed_warning: 'Major or fatal bleeding risk. Routine INR monitoring required.',
    cyp_pathways: ['CYP2C9', 'CYP3A4', 'CYP1A2'],
    chronotherapy_window: 'evening',
    food_guidance: 'Keep vitamin K intake consistent daily',
    narrow_therapeutic_index: true,
    half_life_hours: 40,
  },
  metformin: {
    rxcui: '6809',
    generic_name: 'metformin',
    brand_names: ['Glucophage', 'Glumetza'],
    drug_class: 'Biguanide (Antidiabetic)',
    fda_boxed_warning: 'Lactic acidosis risk in severe renal impairment (eGFR < 30 mL/min).',
    cyp_pathways: [],
    chronotherapy_window: 'meals',
    food_guidance: 'Take with meals to reduce GI upset',
    narrow_therapeutic_index: false,
    half_life_hours: 6.2,
  },
  lisinopril: {
    rxcui: '29046',
    generic_name: 'lisinopril',
    brand_names: ['Prinivil', 'Zestril'],
    drug_class: 'ACE Inhibitor',
    fda_boxed_warning: 'Fetal toxicity; avoid in pregnancy.',
    cyp_pathways: [],
    chronotherapy_window: 'morning',
    food_guidance: 'With or without food',
    narrow_therapeutic_index: false,
    half_life_hours: 12,
  },
  atorvastatin: {
    rxcui: '83367',
    generic_name: 'atorvastatin',
    brand_names: ['Lipitor'],
    drug_class: 'HMG-CoA Reductase Inhibitor (Statin)',
    cyp_pathways: ['CYP3A4'],
    chronotherapy_window: 'evening',
    food_guidance: 'Avoid grapefruit juice',
    narrow_therapeutic_index: false,
    half_life_hours: 14,
  },
  levothyroxine: {
    rxcui: '10582',
    generic_name: 'levothyroxine',
    brand_names: ['Synthroid', 'Euthyrox'],
    drug_class: 'Thyroid Hormone',
    fda_boxed_warning: 'Not for treatment of obesity or weight loss.',
    cyp_pathways: [],
    chronotherapy_window: 'fasting_am',
    food_guidance: 'Empty stomach 30–60 min before breakfast or coffee',
    narrow_therapeutic_index: true,
    half_life_hours: 168,
  },
  aspirin: {
    rxcui: '1191',
    generic_name: 'aspirin',
    brand_names: ['Bayer', 'Ecotrin'],
    drug_class: 'Salicylate / Antiplatelet',
    cyp_pathways: [],
    chronotherapy_window: 'morning',
    food_guidance: 'Take with food and water',
    narrow_therapeutic_index: false,
    half_life_hours: 3.5,
  },
  ibuprofen: {
    rxcui: '5640',
    generic_name: 'ibuprofen',
    brand_names: ['Advil', 'Motrin'],
    drug_class: 'NSAID',
    fda_boxed_warning: 'Increased cardiovascular thrombotic and GI bleeding risk.',
    cyp_pathways: ['CYP2C9'],
    chronotherapy_window: 'flexible',
    food_guidance: 'Take with food',
    narrow_therapeutic_index: false,
    half_life_hours: 2,
  },
  clarithromycin: {
    rxcui: '21212',
    generic_name: 'clarithromycin',
    brand_names: ['Biaxin'],
    drug_class: 'Macrolide Antibiotic',
    cyp_pathways: ['CYP3A4_inhibitor'],
    chronotherapy_window: 'meals',
    food_guidance: 'With or without food',
    narrow_therapeutic_index: false,
    half_life_hours: 4,
  },
  amiodarone: {
    rxcui: '703',
    generic_name: 'amiodarone',
    brand_names: ['Cordarone', 'Pacerone'],
    drug_class: 'Class III Antiarrhythmic',
    fda_boxed_warning: 'Pulmonary toxicity, hepatotoxicity, and proarrhythmia.',
    cyp_pathways: ['CYP3A4', 'CYP2C8'],
    chronotherapy_window: 'evening',
    food_guidance: 'Take with food; strictly avoid grapefruit',
    narrow_therapeutic_index: true,
    half_life_hours: 1200,
  },
  'calcium carbonate': {
    rxcui: '1897',
    generic_name: 'calcium carbonate',
    brand_names: ['Caltrate', 'Tums'],
    drug_class: 'Mineral Supplement / Antacid',
    cyp_pathways: [],
    chronotherapy_window: 'midday',
    food_guidance: 'Take with food; keep 4h away from thyroid meds',
    narrow_therapeutic_index: false,
    half_life_hours: 6,
  },
  'potassium chloride': {
    rxcui: '8591',
    generic_name: 'potassium chloride',
    brand_names: ['Klor-Con', 'K-Dur'],
    drug_class: 'Electrolyte Supplement',
    cyp_pathways: [],
    chronotherapy_window: 'meals',
    food_guidance: 'Take with food and a full glass of water',
    narrow_therapeutic_index: false,
    half_life_hours: 4,
  },
  metoprolol: {
    rxcui: '6918',
    generic_name: 'metoprolol',
    brand_names: ['Lopressor', 'Toprol-XL'],
    drug_class: 'Cardioselective Beta-Blocker',
    fda_boxed_warning: 'Do not abruptly discontinue; rebound angina/tachycardia risk.',
    cyp_pathways: ['CYP2D6'],
    chronotherapy_window: 'morning',
    food_guidance: 'Take with food consistently',
    narrow_therapeutic_index: false,
    half_life_hours: 7,
  },
  omeprazole: {
    rxcui: '7646',
    generic_name: 'omeprazole',
    brand_names: ['Prilosec'],
    drug_class: 'Proton Pump Inhibitor',
    cyp_pathways: ['CYP2C19'],
    chronotherapy_window: 'fasting_am',
    food_guidance: 'Empty stomach 30 min before meal',
    narrow_therapeutic_index: false,
    half_life_hours: 1.5,
  },
  fluoxetine: {
    rxcui: '4493',
    generic_name: 'fluoxetine',
    brand_names: ['Prozac'],
    drug_class: 'SSRI Antidepressant',
    fda_boxed_warning: 'Monitor for mood changes or suicidality.',
    cyp_pathways: ['CYP2D6', 'CYP2C19'],
    chronotherapy_window: 'morning',
    food_guidance: 'With or without food',
    narrow_therapeutic_index: false,
    half_life_hours: 96,
  },
  tramadol: {
    rxcui: '10689',
    generic_name: 'tramadol',
    brand_names: ['Ultram'],
    drug_class: 'Opioid Analgesic',
    fda_boxed_warning: 'Respiratory depression, seizure, and serotonin syndrome risk.',
    cyp_pathways: ['CYP2D6', 'CYP3A4'],
    chronotherapy_window: 'flexible',
    food_guidance: 'With or without food',
    narrow_therapeutic_index: false,
    half_life_hours: 6.3,
  },
  digoxin: {
    rxcui: '3407',
    generic_name: 'digoxin',
    brand_names: ['Lanoxin'],
    drug_class: 'Cardiac Glycoside',
    cyp_pathways: ['P-gp'],
    chronotherapy_window: 'morning',
    food_guidance: 'Consistent timing; separate from high-fiber bran',
    narrow_therapeutic_index: true,
    half_life_hours: 36,
  },
  acetaminophen: {
    rxcui: '161',
    generic_name: 'acetaminophen',
    brand_names: ['Tylenol', 'Paracetamol'],
    drug_class: 'Analgesic / Antipyretic',
    fda_boxed_warning: 'Acute liver injury risk above 4000 mg/day.',
    cyp_pathways: ['CYP2E1'],
    chronotherapy_window: 'flexible',
    food_guidance: 'With or without food',
    narrow_therapeutic_index: false,
    half_life_hours: 3,
  },
};

const BRAND_TO_GENERIC: Record<string, string> = {};
for (const [generic, entry] of Object.entries(RXNORM_DATABASE)) {
  BRAND_TO_GENERIC[generic] = generic;
  for (const brand of entry.brand_names) {
    BRAND_TO_GENERIC[brand.toLowerCase()] = generic;
  }
}
BRAND_TO_GENERIC.paracetamol = 'acetaminophen';
BRAND_TO_GENERIC.tylenol = 'acetaminophen';
BRAND_TO_GENERIC.calcium = 'calcium carbonate';
BRAND_TO_GENERIC.potassium = 'potassium chloride';

interface DdiRule {
  a: string;
  b: string;
  severity: SeverityLevel;
  mechanism: string;
  effect: string;
  recommendation: string;
  score: number;
}

const PAIRWISE_DDI_RULES: DdiRule[] = [
  {
    a: 'warfarin',
    b: 'ibuprofen',
    severity: 'major',
    mechanism: 'CYP2C9 inhibition + gastric mucosal injury & platelet inhibition',
    effect: 'Markedly elevated risk of severe gastrointestinal and systemic bleeding.',
    recommendation: 'Avoid concomitant NSAID use; consult clinician about safer alternatives (e.g., low-dose acetaminophen with INR monitoring).',
    score: 42,
  },
  {
    a: 'warfarin',
    b: 'aspirin',
    severity: 'major',
    mechanism: 'Additive antithrombotic/antiplatelet effect & GI mucosal irritation',
    effect: 'Substantially increased risk of major hemorrhage without clear dual indication.',
    recommendation: 'Confirm dual therapy is explicitly prescribed by cardiology; monitor INR closely and watch for bruising or dark stools.',
    score: 38,
  },
  {
    a: 'warfarin',
    b: 'amiodarone',
    severity: 'contraindicated',
    mechanism: 'Potent CYP2C9 & CYP3A4 inhibition reducing warfarin clearance',
    effect: 'Severe INR elevation and life-threatening bleeding risk persisting weeks after changes.',
    recommendation: 'Urgent prescriber review required; typical management lowers warfarin dose by 30–50% with frequent INR checks.',
    score: 55,
  },
  {
    a: 'warfarin',
    b: 'clarithromycin',
    severity: 'major',
    mechanism: 'CYP3A4 inhibition and alteration of gut vitamin K flora',
    effect: 'Rapid spike in INR and bleeding risk within 3–5 days.',
    recommendation: 'Request alternative antibiotic or schedule urgent INR check within 48–72 hours.',
    score: 40,
  },
  {
    a: 'atorvastatin',
    b: 'clarithromycin',
    severity: 'contraindicated',
    mechanism: 'Strong CYP3A4 inhibition increases statin systemic exposure >4x',
    effect: 'Elevated risk of severe myopathy and rhabdomyolysis.',
    recommendation: 'Temporarily hold atorvastatin during clarithromycin course or switch antibiotic after clinician confirmation.',
    score: 48,
  },
  {
    a: 'lisinopril',
    b: 'potassium chloride',
    severity: 'major',
    mechanism: 'Aldosterone suppression causes additive renal potassium retention',
    effect: 'Risk of dangerous hyperkalemia leading to cardiac arrhythmias.',
    recommendation: 'Monitor serum potassium and renal function closely; verify clinical need.',
    score: 36,
  },
  {
    a: 'lisinopril',
    b: 'ibuprofen',
    severity: 'moderate',
    mechanism: "NSAID-mediated afferent arteriolar vasoconstriction ('triple whammy' risk)",
    effect: 'Reduced blood pressure control and increased risk of acute kidney injury.',
    recommendation: 'Avoid regular NSAID use; monitor blood pressure, hydration, and creatinine/eGFR.',
    score: 26,
  },
  {
    a: 'levothyroxine',
    b: 'calcium carbonate',
    severity: 'moderate',
    mechanism: 'Chelation and adsorption in the GI tract',
    effect: 'Reduces levothyroxine absorption by 20–40%, risking subtherapeutic TSH control.',
    recommendation: 'Separate doses by at least 4 hours (e.g., levothyroxine 06:30 fasting, calcium at 12:30 lunch).',
    score: 22,
  },
  {
    a: 'levothyroxine',
    b: 'omeprazole',
    severity: 'minor',
    mechanism: 'Increased gastric pH reduces tablet dissolution',
    effect: 'Mildly decreased levothyroxine bioavailability over long-term therapy.',
    recommendation: 'Keep dosing times consistent and recheck TSH if PPI therapy changes.',
    score: 12,
  },
  {
    a: 'fluoxetine',
    b: 'tramadol',
    severity: 'major',
    mechanism: 'Additive serotonergic activity + CYP2D6 inhibition',
    effect: 'Risk of serotonin syndrome, lowered seizure threshold, and poor analgesia.',
    recommendation: 'Flag for clinician review; consider non-serotonergic pain option.',
    score: 39,
  },
  {
    a: 'amiodarone',
    b: 'digoxin',
    severity: 'contraindicated',
    mechanism: 'P-glycoprotein inhibition doubles serum digoxin concentration',
    effect: 'High risk of digoxin toxicity (bradycardia, nausea, visual halos, arrhythmias).',
    recommendation: 'Urgent cardiology review; typically reduce digoxin dose by 50% and check serum levels.',
    score: 52,
  },
  {
    a: 'aspirin',
    b: 'ibuprofen',
    severity: 'moderate',
    mechanism: 'Competitive COX-1 binding blocks cardioprotective aspirin acetylation',
    effect: 'Increases GI bleeding risk and diminishes aspirin heart protection.',
    recommendation: 'Avoid routine combination; discuss timing separation or alternative analgesic.',
    score: 24,
  },
  {
    a: 'metoprolol',
    b: 'fluoxetine',
    severity: 'moderate',
    mechanism: 'CYP2D6 inhibition reduces metoprolol clearance',
    effect: 'Potentiated beta-blockade with possible bradycardia or dizziness.',
    recommendation: 'Monitor resting heart rate and orthostatic blood pressure.',
    score: 20,
  },
  {
    a: 'warfarin',
    b: 'acetaminophen',
    severity: 'minor',
    mechanism: 'Prolonged high-dose acetaminophen metabolites may inhibit vitamin K cycle',
    effect: 'Mild INR elevation at doses >2000 mg/day for consecutive days.',
    recommendation: 'Limit acetaminophen intake and monitor INR if used regularly for >3 days.',
    score: 11,
  },
];

interface FoodRule {
  keyword: string;
  label: string;
  severity: SeverityLevel;
  effect: string;
  recommendation: string;
  score: number;
}

const FOOD_RULES: Record<string, FoodRule[]> = {
  warfarin: [
    {
      keyword: 'vitamin k',
      label: 'Leafy Greens / Vitamin K Fluctuations',
      severity: 'moderate',
      effect: 'Sudden spikes or drops in vitamin K intake directly destabilize INR control.',
      recommendation: 'Keep daily intake of spinach, kale, and broccoli consistent rather than avoiding completely.',
      score: 18,
    },
    {
      keyword: 'alcohol',
      label: 'Alcohol',
      severity: 'major',
      effect: 'Acute alcohol use elevates INR and increases gastric bleeding risk.',
      recommendation: 'Limit alcohol strictly per prescriber advice and avoid binge intake.',
      score: 28,
    },
  ],
  atorvastatin: [
    {
      keyword: 'grapefruit',
      label: 'Grapefruit / Grapefruit Juice',
      severity: 'moderate',
      effect: 'Inhibits intestinal CYP3A4, elevating statin blood levels and muscle-pain risk.',
      recommendation: 'Avoid grapefruit juice or discuss a non-CYP3A4 statin with your prescriber.',
      score: 20,
    },
  ],
  amiodarone: [
    {
      keyword: 'grapefruit',
      label: 'Grapefruit / Grapefruit Juice',
      severity: 'major',
      effect: 'Substantially raises amiodarone concentration and arrhythmia risk.',
      recommendation: 'Strictly avoid grapefruit products while taking amiodarone.',
      score: 32,
    },
  ],
  metformin: [
    {
      keyword: 'alcohol',
      label: 'Alcohol',
      severity: 'moderate',
      effect: 'Increases risk of lactic acidosis and hypoglycemia during fasting.',
      recommendation: 'Always take metformin with meals and avoid excess alcohol.',
      score: 16,
    },
  ],
  levothyroxine: [
    {
      keyword: 'coffee',
      label: 'Morning Coffee / Dairy / High-Fiber Meals',
      severity: 'minor',
      effect: 'Reduces intestinal absorption of levothyroxine.',
      recommendation: 'Take with plain water 30–60 minutes before coffee, breakfast, or supplements.',
      score: 12,
    },
  ],
};

function shortId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(3).toString('hex')}`;
}

export function dailyDoseMg(med: Medication): number {
  const unit = med.dosage_unit.trim().toLowerCase();
  if (unit === 'mcg') return (med.dosage_value / 1000) * med.times_per_day;
  if (unit === 'g') return med.dosage_value * 1000 * med.times_per_day;
  return med.dosage_value * med.times_per_day;
}

export function lookupRxNorm(medicationName: string): RxNormEntry | null {
  const cleaned = medicationName.trim().toLowerCase();
  if (BRAND_TO_GENERIC[cleaned]) {
    return RXNORM_DATABASE[BRAND_TO_GENERIC[cleaned]];
  }
  for (const [key, generic] of Object.entries(BRAND_TO_GENERIC)) {
    if (cleaned.includes(key) || (cleaned.length >= 4 && key.includes(cleaned))) {
      return RXNORM_DATABASE[generic];
    }
  }
  return null;
}

export function checkInteractionsAndRisk(
  patient: PatientRecord,
  extraMeds: Medication[] = [],
): {
  rxMap: Record<string, RxNormEntry>;
  ddis: DrugInteraction[];
  foodHits: FoodInteraction[];
  contras: ContraindicationAlert[];
  radar: RiskRadarScores;
} {
  const allMeds = [...patient.medications, ...extraMeds];
  const rxMap: Record<string, RxNormEntry> = {};
  const canonicalList: string[] = [];

  for (const med of allMeds) {
    const entry = lookupRxNorm(med.generic_name || med.name);
    if (entry) {
      rxMap[entry.generic_name] = entry;
      med.generic_name = entry.generic_name;
      med.rxcui = entry.rxcui;
      med.verified_by_rxnorm = true;
      canonicalList.push(entry.generic_name);
    } else {
      canonicalList.push(med.name.trim().toLowerCase());
    }
  }

  const uniqueCanon = Array.from(new Set(canonicalList)).sort();

  const ddis: DrugInteraction[] = [];
  for (let i = 0; i < uniqueCanon.length; i++) {
    for (let j = i + 1; j < uniqueCanon.length; j++) {
      const a = uniqueCanon[i];
      const b = uniqueCanon[j];
      for (const rule of PAIRWISE_DDI_RULES) {
        if ((rule.a === a && rule.b === b) || (rule.a === b && rule.b === a)) {
          ddis.push({
            id: shortId('ddi'),
            drug_a: titleCase(a),
            drug_b: titleCase(b),
            severity: rule.severity,
            mechanism: rule.mechanism,
            clinical_effect: rule.effect,
            recommendation: rule.recommendation,
            evidence_level: 'Established',
            risk_contribution: rule.score,
          });
        }
      }
    }
  }

  const foodHits: FoodInteraction[] = [];
  const dietLower = patient.dietary_habits.join(' ').toLowerCase();
  for (const drug of uniqueCanon) {
    const rules = FOOD_RULES[drug] || [];
    for (const r of rules) {
      const matchedHabit = dietLower.includes(r.keyword);
      if (matchedHabit || r.severity === 'major' || r.severity === 'moderate') {
        foodHits.push({
          id: shortId('food'),
          drug: titleCase(drug),
          food_or_beverage: r.label,
          severity: matchedHabit ? r.severity : 'minor',
          clinical_effect: r.effect,
          recommendation: r.recommendation,
          risk_contribution: matchedHabit ? r.score : Number((r.score * 0.45).toFixed(1)),
        });
      }
    }
  }

  const contras: ContraindicationAlert[] = [];
  const allergyLower = patient.allergies.map((a) => a.trim().toLowerCase());
  const seenCounts: Record<string, number> = {};

  for (const med of allMeds) {
    const cname = (med.generic_name || med.name).trim().toLowerCase();
    seenCounts[cname] = (seenCounts[cname] || 0) + 1;
    for (const allergy of allergyLower) {
      if (allergy && (cname.includes(allergy) || (allergy === 'nsaid' && cname === 'ibuprofen'))) {
        contras.push({
          drug: titleCase(cname),
          reason: `Patient record lists allergy/intolerance to '${allergy}'.`,
          severity: 'contraindicated',
          trigger_type: 'allergy',
          recommendation: 'Do not administer; verify allergy reaction history with prescriber immediately.',
        });
      }
    }
  }

  for (const [cname, count] of Object.entries(seenCounts)) {
    if (count > 1) {
      contras.push({
        drug: titleCase(cname),
        reason: `Duplicate active entries detected (${count}x) — unintentional double-dosing risk.`,
        severity: 'major',
        trigger_type: 'duplicate',
        recommendation: 'Reconcile medication list so only one active prescription order remains.',
      });
    }
  }

  let renalRisk = 0;
  if (uniqueCanon.includes('metformin')) {
    if (patient.egfr_ml_min < 30) {
      contras.push({
        drug: 'Metformin',
        reason: `eGFR ${patient.egfr_ml_min} mL/min is below the 30 mL/min safety floor (lactic acidosis risk).`,
        severity: 'contraindicated',
        trigger_type: 'renal',
        recommendation: 'Urgent clinician review to discontinue metformin.',
      });
      renalRisk = Math.max(renalRisk, 90);
    } else if (patient.egfr_ml_min < 45) {
      contras.push({
        drug: 'Metformin',
        reason: `Reduced renal function (eGFR ${patient.egfr_ml_min} mL/min); dose cap review required.`,
        severity: 'moderate',
        trigger_type: 'renal',
        recommendation: 'Discuss maximum daily dose review (<=1000 mg/day) with physician.',
      });
      renalRisk = Math.max(renalRisk, 55);
    } else {
      renalRisk = Math.max(renalRisk, 18);
    }
  }

  if (uniqueCanon.includes('lisinopril') && patient.egfr_ml_min < 45) {
    renalRisk = Math.max(renalRisk, 48);
  }
  if (uniqueCanon.includes('ibuprofen') && patient.egfr_ml_min < 60) {
    renalRisk = Math.max(renalRisk, 62);
  }
  if (patient.age >= 65 && uniqueCanon.includes('ibuprofen')) {
    contras.push({
      drug: 'Ibuprofen',
      reason: 'Age >= 65 increases GI bleed, blood pressure, and renal risks from systemic NSAIDs (Beers criteria cue).',
      severity: 'moderate',
      trigger_type: 'age',
      recommendation: 'Prefer lowest effective duration or consult clinician for safer analgesia.',
    });
  }

  let dosageRisk = 10;
  for (const med of allMeds) {
    const cname = (med.generic_name || med.name).trim().toLowerCase();
    const ceilingInfo = DOSAGE_CEILINGS_MG_PER_DAY[cname];
    if (ceilingInfo) {
      const ratio = dailyDoseMg(med) / ceilingInfo.ceiling;
      if (ratio > 1) dosageRisk = Math.max(dosageRisk, 96);
      else if (ratio > 0.8) dosageRisk = Math.max(dosageRisk, 68);
      else if (ratio > 0.5) dosageRisk = Math.max(dosageRisk, 32);
    }
  }

  const ddiRisk = Math.min(100, ddis.reduce((acc, d) => acc + d.risk_contribution, 0));
  const foodRisk = Math.min(100, foodHits.reduce((acc, f) => acc + f.risk_contribution, 0));
  const adherenceComplexity = Math.min(100, Number((allMeds.length * 11.5 + Object.keys(rxMap).length * 2.5).toFixed(1)));

  const hasContra = contras.some((c) => c.severity === 'contraindicated');
  const composite = Math.min(
    100,
    Number(
      (
        ddiRisk * 0.36 +
        foodRisk * 0.14 +
        dosageRisk * 0.18 +
        renalRisk * 0.14 +
        adherenceComplexity * 0.08 +
        (hasContra ? 22 : 0)
      ).toFixed(1),
    ),
  );

  const radar: RiskRadarScores = {
    drug_drug_risk: Number(ddiRisk.toFixed(1)),
    food_drug_risk: Number(foodRisk.toFixed(1)),
    dosage_risk: Number(dosageRisk.toFixed(1)),
    renal_hepatic_risk: Number(renalRisk.toFixed(1)),
    chronotherapy_conflict: 0,
    adherence_complexity: adherenceComplexity,
    composite_score: composite,
    risk_band: classifyRiskBand(composite),
  };

  return { rxMap, ddis, foodHits, contras, radar };
}

const RX_LINE_RE = /([A-Za-z][A-Za-z\s-]{2,32}?)\s+(\d+(?:\.\d+)?)\s*(mg|mcg|g|mEq|units?)\b(.*)/i;

export function parsePrescriptionText(rawText: string, sourceType = 'text_ocr'): OCRResult {
  const extracted: Medication[] = [];
  const warnings: string[] = [];

  for (const line of rawText.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const m = clean.match(RX_LINE_RE);
    if (!m) continue;

    const rawName = m[1].replace(/^\d+[.)]\s*/, '').trim();
    const entry = lookupRxNorm(rawName);
    const canonical = entry ? entry.generic_name : rawName.toLowerCase();
    const doseVal = Number(m[2]);
    const unit = m[3].toLowerCase();
    const rest = (m[4] || '').toLowerCase();

    let timesPerDay = 1;
    let scheduledTimes = ['08:30'];
    if (/twice|bid|2x|two times/.test(rest)) {
      timesPerDay = 2;
      scheduledTimes = ['08:30', '19:30'];
    } else if (/three|tid|3x/.test(rest)) {
      timesPerDay = 3;
      scheduledTimes = ['08:00', '14:00', '20:00'];
    } else if (/bedtime|evening|qhs|night/.test(rest)) {
      scheduledTimes = ['20:30'];
    } else if (/fasting|empty stomach/.test(rest)) {
      scheduledTimes = ['06:30'];
    } else if (/lunch|midday/.test(rest)) {
      scheduledTimes = ['12:30'];
    }

    if (!entry) {
      warnings.push(`'${rawName}' not matched in local RxNorm subset — pharmacist verification recommended.`);
    }

    extracted.push({
      id: shortId('med'),
      name: titleCase(canonical),
      generic_name: canonical,
      rxcui: entry?.rxcui,
      dosage_value: doseVal,
      dosage_unit: unit,
      frequency: `${timesPerDay}x daily`,
      times_per_day: timesPerDay,
      scheduled_times: scheduledTimes,
      instructions: (m[4] || '').replace(/^[\s\-:,]+/, '').trim() || 'Follow prescriber label.',
      indication: 'Imported from prescription',
      prescriber: 'OCR Import',
      source: sourceType,
      verified_by_rxnorm: Boolean(entry),
    });
  }

  const confidence = extracted.length > 0 && warnings.length === 0 ? 0.94 : extracted.length > 0 ? 0.78 : 0;
  if (extracted.length === 0) {
    warnings.push("No structured medication lines detected. Use lines like 'Warfarin 5mg daily'.");
  }

  return {
    raw_text: rawText,
    extracted_medications: extracted,
    confidence,
    source_type: sourceType,
    warnings,
  };
}

function toMinutes(hhmm: string): number {
  const parts = hhmm.split(':').map(Number);
  if (parts.length !== 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return 8 * 60;
  return parts[0] * 60 + parts[1];
}

function toHhmm(minutes: number): string {
  const wrapped = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function windowLabel(minute: number): string {
  const h = Math.floor(((minute % 1440) + 1440) % 1440 / 60);
  if (h < 7) return 'Fasting AM';
  if (h < 11) return 'Morning';
  if (h < 16) return 'Midday';
  if (h < 20) return 'Evening';
  return 'Bedtime';
}

export function buildChronotherapySchedule(
  patient: PatientRecord,
  rxMap: Record<string, RxNormEntry>,
  previousStatuses: Record<string, { status: ScheduleDose['status']; taken_at?: string }> = {},
): { schedule: ScheduleDose[]; conflicts: ScheduleConflict[] } {
  const doses: ScheduleDose[] = [];
  const conflicts: ScheduleConflict[] = [];

  for (const med of patient.medications) {
    const cname = (med.generic_name || med.name).trim().toLowerCase();
    const entry = rxMap[cname] || lookupRxNorm(cname);
    let baseTimes = [...med.scheduled_times];
    let rationale = 'Spaced evenly across waking hours.';

    if (med.times_per_day === 1 && entry) {
      if (entry.chronotherapy_window === 'fasting_am') {
        baseTimes = ['06:30'];
        rationale = 'Optimal empty-stomach absorption 30–60 min before food or coffee.';
      } else if (entry.chronotherapy_window === 'morning') {
        baseTimes = ['08:30'];
        rationale = 'Morning dosing aligns with daytime blood pressure & sympathetic rhythm.';
      } else if (entry.chronotherapy_window === 'midday') {
        if (!baseTimes.length || baseTimes[0] === '12:30') {
          baseTimes = ['12:30'];
        }
        rationale = 'Midday slot prevents chelation with fasting morning medications.';
      } else if (entry.chronotherapy_window === 'evening') {
        baseTimes = ['20:30'];
        rationale = 'Evening dosing matches peak hepatic lipid synthesis and consistent INR rhythm.';
      }
    } else if (med.times_per_day === 2) {
      baseTimes = ['08:30', '19:30'];
      rationale = 'Twice-daily meal-paired dosing reduces GI upset and stabilizes plasma trough.';
    }

    const foodRule = entry ? entry.food_guidance : med.instructions || 'Follow label';
    baseTimes.forEach((t, idx) => {
      const id = `dose_${med.id}_${idx}`;
      const mins = toMinutes(t);
      const prev = previousStatuses[id];
      const defaultStatus: ScheduleDose['status'] =
        mins < 8 * 60 ? 'taken' : mins <= 13 * 60 ? 'due_now' : 'scheduled';
      doses.push({
        id,
        medication_id: med.id,
        medication_name: med.name,
        dosage_label: `${med.dosage_value} ${med.dosage_unit}`,
        time_local: t,
        timezone: patient.timezone,
        day_offset: 0,
        window_label: windowLabel(mins),
        food_rule: foodRule,
        rationale,
        status: prev?.status ?? defaultStatus,
        taken_at: prev?.taken_at ?? (defaultStatus === 'taken' ? new Date().toISOString() : undefined),
        reminder_channels: entry?.narrow_therapeutic_index
          ? ['push', 'sms', 'caregiver_escalation']
          : ['push', 'caregiver_digest'],
      });
    });
  }

  // Enforce 4-hour separation between Levothyroxine and Calcium/Iron supplements
  const requiredGap = SAFETY_THRESHOLDS.thyroidMineralSeparationMinutes;
  const thyroidDoses = doses.filter((d) => d.medication_name.toLowerCase().includes('levothyroxine'));
  const mineralDoses = doses.filter(
    (d) =>
      d.medication_name.toLowerCase().includes('calcium') ||
      d.medication_name.toLowerCase().includes('iron'),
  );

  for (const td of thyroidDoses) {
    const tMin = toMinutes(td.time_local);
    for (const md of mineralDoses) {
      const mMin = toMinutes(md.time_local);
      const gap = Math.abs(mMin - tMin);
      if (gap < requiredGap) {
        const newMin = tMin + requiredGap;
        const resolved = toHhmm(newMin);
        conflicts.push({
          drug_a: td.medication_name,
          drug_b: md.medication_name,
          original_gap_minutes: gap,
          required_gap_minutes: requiredGap,
          resolution: `Moved ${md.medication_name} from ${md.time_local} to ${resolved} to enforce a 4-hour separation from ${td.medication_name}.`,
          resolved_time_drug_b: resolved,
        });
        md.time_local = resolved;
        md.window_label = windowLabel(newMin);
        md.conflict_note = `Auto-shifted +${requiredGap - gap} min to prevent absorption interference with ${td.medication_name}.`;
      }
    }
  }

  doses.sort((a, b) => toMinutes(a.time_local) - toMinutes(b.time_local));
  return { schedule: doses, conflicts };
}

export function computeTimezoneShift(
  schedule: ScheduleDose[],
  deltaHours: number,
  toTimezone: string,
) {
  const maxStep = SAFETY_THRESHOLDS.maxTimezoneShiftSingleStepHours;
  const daysNeeded = Math.max(1, Math.ceil(Math.abs(deltaHours) / maxStep));
  const stepHours = Number((deltaHours / daysNeeded).toFixed(2));

  return {
    delta_hours: deltaHours,
    to_timezone: toTimezone,
    days_to_acclimate: daysNeeded,
    daily_step_hours: stepHours,
    guidance:
      daysNeeded > 1
        ? `Shift doses gradually by ${stepHours >= 0 ? '+' : ''}${stepHours}h/day over ${daysNeeded} days to protect narrow-therapeutic-index medications.`
        : `Direct ${deltaHours >= 0 ? '+' : ''}${deltaHours}h shift into ${toTimezone} is within safe single-day tolerance.`,
    adjusted_doses: schedule.map((dose) => {
      const origMin = toMinutes(dose.time_local);
      return {
        medication: dose.medication_name,
        dosage_label: dose.dosage_label,
        original_time: dose.time_local,
        day_1_bridge_time: toHhmm(origMin + Math.round(stepHours * 60)),
        target_local_time: toHhmm(origMin + Math.round(deltaHours * 60)),
        target_timezone: toTimezone,
      };
    }),
  };
}

export function resolveMissedDose(medicationName: string, scheduledTime: string, hoursLate: number) {
  const entry = lookupRxNorm(medicationName);
  const intervalHours = entry?.generic_name === 'metformin' ? 12 : 24;
  const cutoff = intervalHours * SAFETY_THRESHOLDS.maxMissedDoseRecoveryRatio;

  if (entry?.generic_name === 'warfarin') {
    if (hoursLate <= 12) {
      return {
        action: 'take_now',
        recommendation:
          'Take the missed warfarin dose as soon as remembered on the same day, then resume your normal evening schedule tomorrow. Never double dose.',
        requires_clinician_notice: false,
      };
    }
    return {
      action: 'skip_and_notify',
      recommendation:
        'Skip the missed warfarin dose and note the date for your INR clinic. Do NOT double your next dose.',
      requires_clinician_notice: true,
    };
  }

  if (hoursLate <= cutoff) {
    return {
      action: 'take_now',
      recommendation: `Within safe recovery window (${hoursLate.toFixed(1)}h late <= ${cutoff.toFixed(1)}h). Take ${medicationName} now and resume regular timing.`,
      requires_clinician_notice: false,
    };
  }

  return {
    action: 'skip_safe',
    recommendation: `Past the safe half-interval cutoff (${hoursLate.toFixed(1)}h late). Skip this missed dose and take the next scheduled dose at ${scheduledTime}. Never double dose.`,
    requires_clinician_notice: Boolean(entry?.narrow_therapeutic_index),
  };
}

function titleCase(str: string): string {
  return str
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}
