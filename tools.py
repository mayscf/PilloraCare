"""
PilloraCare — Clinical Knowledge Tools & Deterministic Verification Engines.

Provides verifiable tool wrappers for:
  1. RxNorm & FDA Reference Database Simulator (canonical CUI normalization, CYP pathways)
  2. Drug-Drug, Food-Drug & Contraindication Interaction Checker
  3. Optical Prescription Parser (OCR text & structured regex/clinical lexicon parser)
  4. Chronotherapy Schedule Generator, Conflict Resolver, Timezone Shifter & Missed-Dose Policy
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple

from config import get_settings
from models import (
    ContraindicationAlert,
    DoseStatus,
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
)

# ── 1. RxNorm / FDA Reference Knowledge Base ─────────────────────────────────

RXNORM_DATABASE: Dict[str, RxNormEntry] = {
    "warfarin": RxNormEntry(
        rxcui="11289",
        generic_name="warfarin",
        brand_names=["Coumadin", "Jantoven"],
        drug_class="Vitamin K Antagonist (Anticoagulant)",
        fda_boxed_warning="Major or fatal bleeding risk. Routine INR monitoring required.",
        cyp_pathways=["CYP2C9", "CYP3A4", "CYP1A2"],
        chronotherapy_window="evening",
        food_guidance="consistent_vitamin_k",
        narrow_therapeutic_index=True,
        half_life_hours=40.0,
    ),
    "metformin": RxNormEntry(
        rxcui="6809",
        generic_name="metformin",
        brand_names=["Glucophage", "Glumetza"],
        drug_class="Biguanide (Antidiabetic)",
        fda_boxed_warning="Lactic acidosis risk in severe renal impairment (eGFR < 30 mL/min).",
        cyp_pathways=[],
        chronotherapy_window="meals",
        food_guidance="take_with_food",
        half_life_hours=6.2,
    ),
    "lisinopril": RxNormEntry(
        rxcui="29046",
        generic_name="lisinopril",
        brand_names=["Prinivil", "Zestril"],
        drug_class="ACE Inhibitor",
        fda_boxed_warning="Fetal toxicity; avoid in pregnancy.",
        cyp_pathways=[],
        chronotherapy_window="morning",
        food_guidance="with_or_without_food",
        half_life_hours=12.0,
    ),
    "atorvastatin": RxNormEntry(
        rxcui="83367",
        generic_name="atorvastatin",
        brand_names=["Lipitor"],
        drug_class="HMG-CoA Reductase Inhibitor (Statin)",
        cyp_pathways=["CYP3A4"],
        chronotherapy_window="evening",
        food_guidance="avoid_grapefruit",
        half_life_hours=14.0,
    ),
    "levothyroxine": RxNormEntry(
        rxcui="10582",
        generic_name="levothyroxine",
        brand_names=["Synthroid", "Euthyrox"],
        drug_class="Thyroid Hormone",
        fda_boxed_warning="Not for treatment of obesity or weight loss.",
        cyp_pathways=[],
        chronotherapy_window="fasting_am",
        food_guidance="empty_stomach_30_60m",
        narrow_therapeutic_index=True,
        half_life_hours=168.0,
    ),
    "aspirin": RxNormEntry(
        rxcui="1191",
        generic_name="aspirin",
        brand_names=["Bayer", "Ecotrin"],
        drug_class="Salicylate / Antiplatelet",
        cyp_pathways=[],
        chronotherapy_window="morning",
        food_guidance="take_with_food",
        half_life_hours=3.5,
    ),
    "ibuprofen": RxNormEntry(
        rxcui="5640",
        generic_name="ibuprofen",
        brand_names=["Advil", "Motrin"],
        drug_class="NSAID",
        fda_boxed_warning="Increased cardiovascular thrombotic and GI bleeding risk.",
        cyp_pathways=["CYP2C9"],
        chronotherapy_window="flexible",
        food_guidance="take_with_food",
        half_life_hours=2.0,
    ),
    "clarithromycin": RxNormEntry(
        rxcui="21212",
        generic_name="clarithromycin",
        brand_names=["Biaxin"],
        drug_class="Macrolide Antibiotic",
        cyp_pathways=["CYP3A4_inhibitor"],
        chronotherapy_window="meals",
        food_guidance="with_or_without_food",
        half_life_hours=4.0,
    ),
    "amiodarone": RxNormEntry(
        rxcui="703",
        generic_name="amiodarone",
        brand_names=["Cordarone", "Pacerone"],
        drug_class="Class III Antiarrhythmic",
        fda_boxed_warning="Pulmonary toxicity, hepatotoxicity, and proarrhythmia.",
        cyp_pathways=["CYP3A4", "CYP2C8"],
        chronotherapy_window="evening",
        food_guidance="take_with_food_avoid_grapefruit",
        narrow_therapeutic_index=True,
        half_life_hours=1200.0,
    ),
    "calcium carbonate": RxNormEntry(
        rxcui="1897",
        generic_name="calcium carbonate",
        brand_names=["Caltrate", "Tums"],
        drug_class="Mineral Supplement / Antacid",
        cyp_pathways=[],
        chronotherapy_window="midday",
        food_guidance="take_with_food",
        half_life_hours=6.0,
    ),
    "potassium chloride": RxNormEntry(
        rxcui="8591",
        generic_name="potassium chloride",
        brand_names=["Klor-Con", "K-Dur"],
        drug_class="Electrolyte Supplement",
        cyp_pathways=[],
        chronotherapy_window="meals",
        food_guidance="take_with_food_and_water",
        half_life_hours=4.0,
    ),
    "metoprolol": RxNormEntry(
        rxcui="6918",
        generic_name="metoprolol",
        brand_names=["Lopressor", "Toprol-XL"],
        drug_class="Cardioselective Beta-Blocker",
        fda_boxed_warning="Do not abruptly discontinue; risk of rebound angina/tachycardia.",
        cyp_pathways=["CYP2D6"],
        chronotherapy_window="morning",
        food_guidance="take_with_food",
        half_life_hours=7.0,
    ),
    "omeprazole": RxNormEntry(
        rxcui="7646",
        generic_name="omeprazole",
        brand_names=["Prilosec"],
        drug_class="Proton Pump Inhibitor",
        cyp_pathways=["CYP2C19"],
        chronotherapy_window="fasting_am",
        food_guidance="empty_stomach_30m",
        half_life_hours=1.5,
    ),
    "fluoxetine": RxNormEntry(
        rxcui="4493",
        generic_name="fluoxetine",
        brand_names=["Prozac"],
        drug_class="SSRI Antidepressant",
        fda_boxed_warning="Monitor for suicidality in young patients.",
        cyp_pathways=["CYP2D6", "CYP2C19"],
        chronotherapy_window="morning",
        food_guidance="with_or_without_food",
        half_life_hours=96.0,
    ),
    "tramadol": RxNormEntry(
        rxcui="10689",
        generic_name="tramadol",
        brand_names=["Ultram"],
        drug_class="Opioid Analgesic",
        fda_boxed_warning="Addiction, respiratory depression, and seizure/serotonin risk.",
        cyp_pathways=["CYP2D6", "CYP3A4"],
        chronotherapy_window="flexible",
        food_guidance="with_or_without_food",
        half_life_hours=6.3,
    ),
    "digoxin": RxNormEntry(
        rxcui="3407",
        generic_name="digoxin",
        brand_names=["Lanoxin"],
        drug_class="Cardiac Glycoside",
        cyp_pathways=["P-gp"],
        chronotherapy_window="morning",
        food_guidance="consistent_timing_low_fiber_gap",
        narrow_therapeutic_index=True,
        half_life_hours=36.0,
    ),
    "acetaminophen": RxNormEntry(
        rxcui="161",
        generic_name="acetaminophen",
        brand_names=["Tylenol", "Paracetamol"],
        drug_class="Analgesic / Antipyretic",
        fda_boxed_warning="Acute liver injury risk above 4000 mg/day.",
        cyp_pathways=["CYP2E1"],
        chronotherapy_window="flexible",
        food_guidance="with_or_without_food",
        half_life_hours=3.0,
    ),
}

# Build brand -> generic lookup map
BRAND_TO_GENERIC: Dict[str, str] = {}
for _generic, _entry in RXNORM_DATABASE.items():
    BRAND_TO_GENERIC[_generic] = _generic
    for _brand in _entry.brand_names:
        BRAND_TO_GENERIC[_brand.lower()] = _generic
BRAND_TO_GENERIC["paracetamol"] = "acetaminophen"
BRAND_TO_GENERIC["tylenol"] = "acetaminophen"
BRAND_TO_GENERIC["calcium"] = "calcium carbonate"
BRAND_TO_GENERIC["potassium"] = "potassium chloride"


# ── 2. Evidence-Based Drug-Drug & Food-Drug Interaction Rules ────────────────

PAIRWISE_DDI_RULES: List[Dict] = [
    {
        "pair": {"warfarin", "ibuprofen"},
        "severity": SeverityLevel.MAJOR,
        "mechanism": "CYP2C9 inhibition + gastric mucosal injury & platelet inhibition",
        "effect": "Markedly elevated risk of severe gastrointestinal and systemic bleeding.",
        "recommendation": "Avoid concomitant NSAID use; consult clinician about safer alternatives (e.g., low-dose acetaminophen with INR monitoring).",
        "score": 42.0,
    },
    {
        "pair": {"warfarin", "aspirin"},
        "severity": SeverityLevel.MAJOR,
        "mechanism": "Additive antithrombotic/antiplatelet effect & GI mucosal irritation",
        "effect": "Substantially increased risk of major hemorrhage without clear indication.",
        "recommendation": "Confirm dual therapy is explicitly prescribed by cardiology; monitor INR closely and watch for bruising or dark stools.",
        "score": 38.0,
    },
    {
        "pair": {"warfarin", "amiodarone"},
        "severity": SeverityLevel.CONTRAINDICATED,
        "mechanism": "Potent CYP2C9 & CYP3A4 inhibition reducing warfarin clearance",
        "effect": "Severe INR elevation and life-threatening bleeding risk persisting weeks after dose changes.",
        "recommendation": "Urgent prescriber review required; typical management lowers warfarin dose by 30-50% with frequent INR checks.",
        "score": 55.0,
    },
    {
        "pair": {"warfarin", "clarithromycin"},
        "severity": SeverityLevel.MAJOR,
        "mechanism": "CYP3A4 inhibition and alteration of gut vitamin K flora",
        "effect": "Rapid spike in INR and bleeding risk within 3-5 days.",
        "recommendation": "Request alternative antibiotic or schedule urgent INR check within 48-72 hours.",
        "score": 40.0,
    },
    {
        "pair": {"atorvastatin", "clarithromycin"},
        "severity": SeverityLevel.CONTRAINDICATED,
        "mechanism": "Strong CYP3A4 inhibition increases statin systemic exposure >4x",
        "effect": "Elevated risk of severe myopathy and rhabdomyolysis.",
        "recommendation": "Temporarily hold atorvastatin during clarithromycin course or switch antibiotic after clinician confirmation.",
        "score": 48.0,
    },
    {
        "pair": {"lisinopril", "potassium chloride"},
        "severity": SeverityLevel.MAJOR,
        "mechanism": "Aldosterone suppression causes additive renal potassium retention",
        "effect": "Risk of dangerous hyperkalemia leading to cardiac arrhythmias.",
        "recommendation": "Monitor serum potassium and renal function closely; confirm supplementation is clinically warranted.",
        "score": 36.0,
    },
    {
        "pair": {"lisinopril", "ibuprofen"},
        "severity": SeverityLevel.MODERATE,
        "mechanism": "NSAID-mediated afferent arteriolar vasoconstriction ('triple whammy' risk)",
        "effect": "Reduced antihypertensive effect and increased risk of acute kidney injury.",
        "recommendation": "Avoid regular NSAID use; monitor blood pressure, hydration, and creatinine/eGFR.",
        "score": 26.0,
    },
    {
        "pair": {"levothyroxine", "calcium carbonate"},
        "severity": SeverityLevel.MODERATE,
        "mechanism": "Chelation and adsorption in the GI tract",
        "effect": "Reduces levothyroxine absorption by 20-40%, risking subtherapeutic TSH control.",
        "recommendation": "Separate doses by at least 4 hours (e.g., levothyroxine 06:30 fasting, calcium at 12:30 lunch).",
        "score": 22.0,
    },
    {
        "pair": {"levothyroxine", "omeprazole"},
        "severity": SeverityLevel.MINOR,
        "mechanism": "Increased gastric pH reduces tablet dissolution",
        "effect": "Mildly decreased levothyroxine bioavailability over long-term therapy.",
        "recommendation": "Keep dosing times consistent and recheck TSH if PPI therapy starts or changes.",
        "score": 12.0,
    },
    {
        "pair": {"fluoxetine", "tramadol"},
        "severity": SeverityLevel.MAJOR,
        "mechanism": "Additive serotonergic activity + CYP2D6 inhibition reducing tramadol activation",
        "effect": "Risk of serotonin syndrome, lowered seizure threshold, and poor analgesia.",
        "recommendation": "Flag for clinician review; consider non-serotonergic pain option.",
        "score": 39.0,
    },
    {
        "pair": {"amiodarone", "digoxin"},
        "severity": SeverityLevel.CONTRAINDICATED,
        "mechanism": "P-glycoprotein inhibition doubles serum digoxin concentration",
        "effect": "High risk of digoxin toxicity (bradycardia, nausea, visual halos, arrhythmias).",
        "recommendation": "Urgent cardiology review; typically reduce digoxin dose by 50% and check serum levels.",
        "score": 52.0,
    },
    {
        "pair": {"aspirin", "ibuprofen"},
        "severity": SeverityLevel.MODERATE,
        "mechanism": "Competitive COX-1 binding blocks cardioprotective aspirin acetylation",
        "effect": "Increases GI bleeding risk and diminishes aspirin heart protection.",
        "recommendation": "Avoid routine combination; discuss timing separation or alternative analgesic.",
        "score": 24.0,
    },
    {
        "pair": {"metoprolol", "fluoxetine"},
        "severity": SeverityLevel.MODERATE,
        "mechanism": "CYP2D6 inhibition reduces metoprolol clearance",
        "effect": "Potentiated beta-blockade with possible bradycardia or dizziness.",
        "recommendation": "Monitor resting heart rate and orthostatic blood pressure.",
        "score": 20.0,
    },
    {
        "pair": {"warfarin", "acetaminophen"},
        "severity": SeverityLevel.MINOR,
        "mechanism": "Prolonged high-dose acetaminophen metabolites may inhibit vitamin K cycle",
        "effect": "Mild INR elevation at doses >2000 mg/day for several consecutive days.",
        "recommendation": "Limit acetaminophen intake and monitor INR if used regularly for >3 days.",
        "score": 11.0,
    },
]

FOOD_RULES: Dict[str, List[Tuple[str, str, SeverityLevel, str, str, float]]] = {
    "warfarin": [
        (
            "vitamin k",
            "Leafy Greens / Vitamin K Fluctuations",
            SeverityLevel.MODERATE,
            "Sudden spikes or drops in vitamin K intake directly destabilize INR control.",
            "Keep daily intake of spinach, kale, and broccoli consistent rather than avoiding completely.",
            18.0,
        ),
        (
            "alcohol",
            "Alcohol",
            SeverityLevel.MAJOR,
            "Acute alcohol use elevates INR and increases gastric bleeding risk.",
            "Avoid binge drinking and limit alcohol strictly per prescriber advice.",
            28.0,
        ),
    ],
    "atorvastatin": [
        (
            "grapefruit",
            "Grapefruit / Grapefruit Juice",
            SeverityLevel.MODERATE,
            "Inhibits intestinal CYP3A4, elevating statin blood levels and muscle-pain risk.",
            "Avoid grapefruit juice or switch to a non-CYP3A4 statin with your prescriber.",
            20.0,
        ),
    ],
    "amiodarone": [
        (
            "grapefruit",
            "Grapefruit / Grapefruit Juice",
            SeverityLevel.MAJOR,
            "Substantially raises amiodarone concentration and arrhythmia risk.",
            "Strictly avoid grapefruit products while taking amiodarone.",
            32.0,
        ),
    ],
    "metformin": [
        (
            "alcohol",
            "Alcohol",
            SeverityLevel.MODERATE,
            "Increases risk of lactic acidosis and hypoglycemia during fasting.",
            "Always take metformin with meals and avoid excess alcohol.",
            16.0,
        ),
    ],
    "levothyroxine": [
        (
            "coffee",
            "Morning Coffee / Dairy / High-Fiber Meals",
            SeverityLevel.MINOR,
            "Reduces intestinal absorption of levothyroxine.",
            "Take with plain water 30-60 minutes before coffee, breakfast, or supplements.",
            12.0,
        ),
    ],
}


# ── 3. Tool Functions ────────────────────────────────────────────────────────

def lookup_rxnorm(medication_name: str) -> Optional[RxNormEntry]:
    """Resolve brand or generic medication name to canonical RxNorm metadata."""
    cleaned = medication_name.strip().lower()
    if cleaned in BRAND_TO_GENERIC:
        return RXNORM_DATABASE[BRAND_TO_GENERIC[cleaned]]
    # Substring fallback match
    for key, generic in BRAND_TO_GENERIC.items():
        if key in cleaned or cleaned in key:
            return RXNORM_DATABASE[generic]
    return None


def check_interactions_and_risk(
    patient: PatientRecord,
    extra_meds: Optional[List[Medication]] = None,
) -> Tuple[
    Dict[str, RxNormEntry],
    List[DrugInteraction],
    List[FoodInteraction],
    List[ContraindicationAlert],
    RiskRadarScores,
]:
    """Evaluate RxNorm mappings, DDIs, food interactions, renal/allergy alerts, and 6-axis risk."""
    settings = get_settings()
    all_meds = list(patient.medications) + list(extra_meds or [])

    rx_map: Dict[str, RxNormEntry] = {}
    canonical_list: List[str] = []

    for med in all_meds:
        entry = lookup_rxnorm(med.generic_name or med.name)
        if entry:
            rx_map[entry.generic_name] = entry
            med.generic_name = entry.generic_name
            med.rxcui = entry.rxcui
            med.verified_by_rxnorm = True
            canonical_list.append(entry.generic_name)
        else:
            canonical_list.append(med.name.strip().lower())

    unique_canon = sorted(set(canonical_list))

    # Pairwise Drug-Drug Interactions
    ddis: List[DrugInteraction] = []
    for i in range(len(unique_canon)):
        for j in range(i + 1, len(unique_canon)):
            pair = {unique_canon[i], unique_canon[j]}
            for rule in PAIRWISE_DDI_RULES:
                if rule["pair"] == pair:
                    ddis.append(
                        DrugInteraction(
                            drug_a=unique_canon[i].title(),
                            drug_b=unique_canon[j].title(),
                            severity=rule["severity"],
                            mechanism=rule["mechanism"],
                            clinical_effect=rule["effect"],
                            recommendation=rule["recommendation"],
                            risk_contribution=rule["score"],
                        )
                    )

    # Food-Drug Interactions
    food_hits: List[FoodInteraction] = []
    diet_lower = " ".join(patient.dietary_habits).lower()
    for drug in unique_canon:
        for keyword, label, sev, eff, rec, score in FOOD_RULES.get(drug, []):
            matched_habit = keyword in diet_lower
            # Surface key high-signal dietary guidance even if habit not yet recorded (scaled lower)
            if matched_habit or sev in {SeverityLevel.MAJOR, SeverityLevel.MODERATE}:
                food_hits.append(
                    FoodInteraction(
                        drug=drug.title(),
                        food_or_beverage=label,
                        severity=sev if matched_habit else SeverityLevel.MINOR,
                        clinical_effect=eff,
                        recommendation=rec,
                        risk_contribution=score if matched_habit else round(score * 0.45, 1),
                    )
                )

    # Contraindications: Allergies, Renal eGFR, Duplicate Therapy, Age BeERs-style cues
    contras: List[ContraindicationAlert] = []
    allergy_lower = [a.strip().lower() for a in patient.allergies]
    seen_counts: Dict[str, int] = {}
    for med in all_meds:
        cname = (med.generic_name or med.name).strip().lower()
        seen_counts[cname] = seen_counts.get(cname, 0) + 1
        for allergy in allergy_lower:
            if allergy and (allergy in cname or (allergy == "nsaid" and cname == "ibuprofen")):
                contras.append(
                    ContraindicationAlert(
                        drug=cname.title(),
                        reason=f"Patient record lists allergy/intolerance to '{allergy}'.",
                        severity=SeverityLevel.CONTRAINDICATED,
                        trigger_type="allergy",
                        recommendation="Do not administer; verify allergy reaction history with prescriber immediately.",
                    )
                )

    for cname, count in seen_counts.items():
        if count > 1:
            contras.append(
                ContraindicationAlert(
                    drug=cname.title(),
                    reason=f"Duplicate active entries detected ({count}x) — unintentional double-dosing risk.",
                    severity=SeverityLevel.MAJOR,
                    trigger_type="duplicate",
                    recommendation="Reconcile medication list to ensure only one active prescription order remains.",
                )
            )

    renal_risk = 0.0
    if "metformin" in unique_canon:
        if patient.egfr_ml_min < 30:
            contras.append(
                ContraindicationAlert(
                    drug="Metformin",
                    reason=f"eGFR {patient.egfr_ml_min} mL/min is below the 30 mL/min safety floor (lactic acidosis risk).",
                    severity=SeverityLevel.CONTRAINDICATED,
                    trigger_type="renal",
                    recommendation="Urgent clinician review to discontinue metformin.",
                )
            )
            renal_risk = max(renal_risk, 90.0)
        elif patient.egfr_ml_min < 45:
            contras.append(
                ContraindicationAlert(
                    drug="Metformin",
                    reason=f"Reduced renal function (eGFR {patient.egfr_ml_min} mL/min); dose reduction typically required.",
                    severity=SeverityLevel.MODERATE,
                    trigger_type="renal",
                    recommendation="Discuss maximum daily dose review (<=1000 mg/day) with physician.",
                )
            )
            renal_risk = max(renal_risk, 55.0)
        else:
            renal_risk = max(renal_risk, 18.0)

    if "lisinopril" in unique_canon and patient.egfr_ml_min < 45:
        renal_risk = max(renal_risk, 48.0)
    if "ibuprofen" in unique_canon and patient.egfr_ml_min < 60:
        renal_risk = max(renal_risk, 62.0)
    if patient.age >= 65 and "ibuprofen" in unique_canon:
        contras.append(
            ContraindicationAlert(
                drug="Ibuprofen",
                reason="Age >= 65 increases GI bleed, blood pressure, and renal risks from systemic NSAIDs (Beers criteria cue).",
                severity=SeverityLevel.MODERATE,
                trigger_type="age",
                recommendation="Prefer lowest effective duration or consult clinician for safer analgesia.",
            )
        )

    # Dosage risk calculation
    dosage_risk = 10.0
    for med in all_meds:
        cname = (med.generic_name or med.name).strip().lower()
        if cname in settings.dosage_ceilings_mg_per_day:
            ceiling, _ = settings.dosage_ceilings_mg_per_day[cname]
            ratio = med.daily_dose_mg / ceiling if ceiling > 0 else 0.0
            if ratio > 1.0:
                dosage_risk = max(dosage_risk, 96.0)
            elif ratio > 0.8:
                dosage_risk = max(dosage_risk, 68.0)
            elif ratio > 0.5:
                dosage_risk = max(dosage_risk, 32.0)

    ddi_risk = min(100.0, sum(d.risk_contribution for d in ddis))
    food_risk = min(100.0, sum(f.risk_contribution for f in food_hits))
    adherence_complexity = min(100.0, round(len(all_meds) * 11.5 + len(rx_map) * 2.5, 1))

    # Weighted composite (boosted if contraindication present)
    composite = min(
        100.0,
        round(
            ddi_risk * 0.36
            + food_risk * 0.14
            + dosage_risk * 0.18
            + renal_risk * 0.14
            + adherence_complexity * 0.08
            + (22.0 if any(c.severity == SeverityLevel.CONTRAINDICATED for c in contras) else 0.0),
            1,
        ),
    )

    radar = RiskRadarScores(
        drug_drug_risk=round(ddi_risk, 1),
        food_drug_risk=round(food_risk, 1),
        dosage_risk=round(dosage_risk, 1),
        renal_hepatic_risk=round(renal_risk, 1),
        chronotherapy_conflict=0.0,  # Populated by ChronoScheduleAgent
        adherence_complexity=adherence_complexity,
        composite_score=composite,
        risk_band=settings.classify_risk_band(composite).value,
    )

    return rx_map, ddis, food_hits, contras, radar


# ── 4. Optical Prescription Parser (OCR Tool) ────────────────────────────────

_RX_LINE_RE = re.compile(
    r"(?P<name>[A-Za-z][A-Za-z\s\-]{2,32}?)\s+(?P<dose>\d+(?:\.\d+)?)\s*(?P<unit>mg|mcg|g|mEq|units?)\b(?P<rest>.*)",
    re.IGNORECASE,
)


def parse_prescription_text(raw_text: str) -> OCRResult:
    """Extract structured Medication objects from OCR / pasted prescription text."""
    extracted: List[Medication] = []
    warnings: List[str] = []

    for line in raw_text.splitlines():
        clean = line.strip()
        if not clean:
            continue
        match = _RX_LINE_RE.search(clean)
        if not match:
            continue

        raw_name = re.sub(r"^\d+[\.\)]\s*", "", match.group("name")).strip()
        entry = lookup_rxnorm(raw_name)
        canonical = entry.generic_name if entry else raw_name.lower()
        dose_val = float(match.group("dose"))
        unit = match.group("unit").lower()
        rest = match.group("rest").lower()

        times_per_day = 1
        scheduled_times = ["08:00"]
        if any(k in rest for k in ["twice", "bid", "2x", "two times"]):
            times_per_day = 2
            scheduled_times = ["08:00", "20:00"]
        elif any(k in rest for k in ["three", "tid", "3x"]):
            times_per_day = 3
            scheduled_times = ["08:00", "14:00", "20:00"]
        elif any(k in rest for k in ["bedtime", "evening", "qhs", "night"]):
            scheduled_times = ["21:00"]
        elif "fasting" in rest or "empty stomach" in rest:
            scheduled_times = ["06:30"]
        elif "lunch" in rest or "midday" in rest:
            scheduled_times = ["12:30"]

        if not entry:
            warnings.append(
                f"'{raw_name}' was not found in the local RxNorm subset — manual pharmacist verification recommended."
            )

        extracted.append(
            Medication(
                name=canonical.title(),
                generic_name=canonical,
                rxcui=entry.rxcui if entry else None,
                dosage_value=dose_val,
                dosage_unit=unit,
                frequency=f"{times_per_day}x daily",
                times_per_day=times_per_day,
                scheduled_times=scheduled_times,
                instructions=match.group("rest").strip(" -:,") or "Follow prescriber label.",
                source="ocr_parser",
                verified_by_rxnorm=entry is not None,
            )
        )

    confidence = 0.94 if extracted and not warnings else (0.76 if extracted else 0.0)
    if not extracted:
        warnings.append("No structured drug + dosage lines detected. Provide lines like 'Warfarin 5mg daily'.")

    return OCRResult(
        raw_text=raw_text,
        extracted_medications=extracted,
        confidence=confidence,
        source_type="text_ocr",
        warnings=warnings,
    )


# ── 5. Chronotherapy Scheduler & Conflict Resolver ───────────────────────────

def _to_minutes(hhmm: str) -> int:
    try:
        h, m = hhmm.split(":")
        return int(h) * 60 + int(m)
    except Exception:
        return 8 * 60


def _to_hhmm(minutes: int) -> str:
    wrapped = minutes % (24 * 60)
    return f"{wrapped // 60:02d}:{wrapped % 60:02d}"


def _window_for_minute(minute: int) -> str:
    h = (minute // 60) % 24
    if h < 7:
        return "Fasting AM"
    if h < 11:
        return "Morning"
    if h < 16:
        return "Midday"
    if h < 20:
        return "Evening"
    return "Bedtime"


def build_chronotherapy_schedule(
    patient: PatientRecord,
    rx_map: Dict[str, RxNormEntry],
) -> Tuple[List[ScheduleDose], List[ScheduleConflict]]:
    """Assign optimal chronotherapy slots and resolve mineral/thyroid spacing conflicts."""
    settings = get_settings()
    doses: List[ScheduleDose] = []
    conflicts: List[ScheduleConflict] = []

    for med in patient.medications:
        cname = (med.generic_name or med.name).strip().lower()
        entry = rx_map.get(cname) or lookup_rxnorm(cname)
        base_times = list(med.scheduled_times)

        # Optimize single-dose medications to their chronotherapy window
        if med.times_per_day == 1 and entry:
            if entry.chronotherapy_window == "fasting_am":
                base_times = ["06:30"]
                rationale = "Optimal empty-stomach absorption 30-60 min before food/coffee."
            elif entry.chronotherapy_window == "morning":
                base_times = ["08:30"]
                rationale = "Morning dosing aligns with daytime blood pressure & sympathetic rhythm."
            elif entry.chronotherapy_window == "midday":
                if not base_times or base_times[0] == "12:30":
                    base_times = ["12:30"]
                rationale = "Midday slot avoids chelation with morning fasting thyroid/GI meds."
            elif entry.chronotherapy_window == "evening":
                base_times = ["20:30"]
                rationale = "Evening dosing aligns with peak hepatic lipid synthesis / consistent INR rhythm."
            else:
                rationale = "Flexible window spaced to minimize pill burden."
        elif med.times_per_day == 2:
            base_times = ["08:30", "19:30"]
            rationale = "Twice-daily meal-paired dosing reduces GI upset and stabilizes plasma levels."
        else:
            rationale = "Distributed evenly across waking hours."

        food_rule = (
            entry.food_guidance.replace("_", " ").capitalize()
            if entry
            else (med.instructions or "Follow label")
        )

        for idx, t in enumerate(base_times):
            mins = _to_minutes(t)
            doses.append(
                ScheduleDose(
                    id=f"dose_{med.id}_{idx}",
                    medication_id=med.id,
                    medication_name=med.name,
                    dosage_label=f"{med.dosage_value:g} {med.dosage_unit}",
                    time_local=t,
                    timezone=patient.timezone,
                    window_label=_window_for_minute(mins),
                    food_rule=food_rule,
                    rationale=rationale,
                    status=DoseStatus.TAKEN if mins < 8 * 60 else (DoseStatus.DUE_NOW if 8 * 60 <= mins <= 13 * 60 else DoseStatus.SCHEDULED),
                    reminder_channels=["push", "caregiver_digest"] if not (entry and entry.narrow_therapeutic_index) else ["push", "sms", "caregiver_escalation"],
                )
            )

    # Resolve Levothyroxine <-> Calcium Carbonate 4-hour separation rule
    thyroid_doses = [d for d in doses if "levothyroxine" in d.medication_name.lower()]
    mineral_doses = [d for d in doses if "calcium" in d.medication_name.lower() or "iron" in d.medication_name.lower()]
    required_gap = settings.safety.thyroid_mineral_separation_minutes

    for td in thyroid_doses:
        t_min = _to_minutes(td.time_local)
        for md in mineral_doses:
            m_min = _to_minutes(md.time_local)
            gap = abs(m_min - t_min)
            if gap < required_gap:
                new_min = t_min + required_gap
                resolved = _to_hhmm(new_min)
                conflicts.append(
                    ScheduleConflict(
                        drug_a=td.medication_name,
                        drug_b=md.medication_name,
                        original_gap_minutes=gap,
                        required_gap_minutes=required_gap,
                        resolution=f"Moved {md.medication_name} to {resolved} to enforce a 4-hour separation from {td.medication_name}.",
                        resolved_time_drug_b=resolved,
                    )
                )
                md.time_local = resolved
                md.window_label = _window_for_minute(new_min)
                md.conflict_note = f"Auto-shifted +{required_gap - gap} min to prevent absorption interference with {td.medication_name}."

    doses.sort(key=lambda d: _to_minutes(d.time_local))
    return doses, conflicts


def compute_timezone_shift(
    schedule: List[ScheduleDose],
    delta_hours: float,
    to_timezone: str,
) -> Dict:
    """Safely calculate gradual chronotherapy timezone adjustment."""
    settings = get_settings()
    max_step = settings.safety.max_timezone_shift_single_step_hours
    days_needed = max(1, int(abs(delta_hours) / max_step + 0.999))
    step_hours = round(delta_hours / days_needed, 2)

    adjusted_preview = []
    for dose in schedule:
        orig_min = _to_minutes(dose.time_local)
        day1_min = orig_min + int(step_hours * 60)
        final_min = orig_min + int(delta_hours * 60)
        adjusted_preview.append(
            {
                "medication": dose.medication_name,
                "original_time": dose.time_local,
                "day_1_bridge_time": _to_hhmm(day1_min),
                "target_local_time": _to_hhmm(final_min),
                "target_timezone": to_timezone,
            }
        )

    return {
        "delta_hours": delta_hours,
        "to_timezone": to_timezone,
        "days_to_acclimate": days_needed,
        "daily_step_hours": step_hours,
        "guidance": (
            f"Shift doses gradually by {step_hours:+}h/day over {days_needed} day(s) to protect narrow-therapeutic-index drugs."
            if days_needed > 1
            else f"Direct {delta_hours:+}h shift into {to_timezone} is within safe single-day tolerance."
        ),
        "adjusted_doses": adjusted_preview,
    }


def resolve_missed_dose(medication_name: str, scheduled_time: str, hours_late: float) -> Dict:
    """Apply safe clinical missed-dose policy (never advise double-dosing)."""
    settings = get_settings()
    entry = lookup_rxnorm(medication_name)
    interval_hours = 24.0
    if entry and entry.generic_name == "metformin":
        interval_hours = 12.0

    cutoff = interval_hours * settings.safety.max_missed_dose_recovery_ratio
    if entry and entry.generic_name == "warfarin":
        if hours_late <= 12:
            return {
                "action": "take_now",
                "recommendation": "Take the missed warfarin dose as soon as remembered on the same day, then resume normal schedule tomorrow. Never double dose.",
                "requires_clinician_notice": False,
            }
        return {
            "action": "skip_and_notify",
            "recommendation": "Skip the missed warfarin dose and note the date for your INR clinic. Do NOT double your next dose.",
            "requires_clinician_notice": True,
        }

    if hours_late <= cutoff:
        return {
            "action": "take_now",
            "recommendation": f"Within safe recovery window ({hours_late:.1f}h late <= {cutoff:.1f}h). Take {medication_name} now and resume regular timing.",
            "requires_clinician_notice": False,
        }
    return {
        "action": "skip_safe",
        "recommendation": f"Past the safe half-interval cutoff ({hours_late:.1f}h late). Skip this missed dose and take the next scheduled dose at {scheduled_time}. Never double dose.",
        "requires_clinician_notice": bool(entry and entry.narrow_therapeutic_index),
    }
