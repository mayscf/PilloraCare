import React, { useState } from 'react';
import { Calendar, Check, Clock, Globe } from 'lucide-react';
import type { DoseStatus, Medication, ScheduleConflict, ScheduleDose } from '../types';

interface ScheduleViewProps {
  schedule: ScheduleDose[];
  conflicts: ScheduleConflict[];
  timezone: string;
  medications: Medication[];
  onLogDose: (doseId: string, action: DoseStatus) => Promise<void>;
}

interface ShiftResult {
  delta_hours: number;
  to_timezone: string;
  days_to_acclimate: number;
  daily_step_hours: number;
  guidance: string;
  adjusted_doses: Array<{
    medication: string;
    dosage_label: string;
    original_time: string;
    day_1_bridge_time: string;
    target_local_time: string;
    target_timezone: string;
  }>;
}

interface MissedDoseResult {
  action: string;
  recommendation: string;
  requires_clinician_notice: boolean;
}

const WINDOWS = ['Fasting AM', 'Morning', 'Midday', 'Evening', 'Bedtime'];

function doseStatusLabel(status: DoseStatus): { text: string; cls: string } {
  switch (status) {
    case 'taken':
      return { text: '● Taken', cls: 'text-emerald-400' };
    case 'due_now':
      return { text: '▲ Due now', cls: 'text-amber-400' };
    case 'snoozed':
      return { text: '○ Snoozed', cls: 'text-cyan-300' };
    case 'skipped_safe':
      return { text: '○ Skipped safely', cls: 'text-slate-400' };
    case 'missed':
      return { text: '✖ Missed', cls: 'text-rose-400' };
    default:
      return { text: '○ Scheduled', cls: 'text-slate-400' };
  }
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  schedule,
  conflicts,
  timezone,
  medications,
  onLogDose,
}) => {
  const [targetTz, setTargetTz] = useState('America/New_York');
  const [deltaHours, setDeltaHours] = useState(-5);
  const [shiftResult, setShiftResult] = useState<ShiftResult | null>(null);
  const [shiftLoading, setShiftLoading] = useState(false);

  const [missedMed, setMissedMed] = useState(medications[0]?.name || 'Warfarin');
  const [hoursLate, setHoursLate] = useState(6);
  const [missedResult, setMissedResult] = useState<MissedDoseResult | null>(null);

  const handleShiftSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftLoading(true);
    try {
      const res = await fetch('/api/schedule/shift-timezone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_timezone: targetTz,
          offset_delta_hours: deltaHours,
        }),
      });
      if (res.ok) {
        setShiftResult(await res.json());
      }
    } finally {
      setShiftLoading(false);
    }
  };

  const handleMissedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/schedule/missed-dose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        medication_name: missedMed,
        scheduled_time: '08:30',
        hours_late: hoursLate,
      }),
    });
    if (res.ok) {
      setMissedResult(await res.json());
    }
  };

  const takenCount = schedule.filter((d) => d.status === 'taken').length;
  const pct = schedule.length > 0 ? Math.round((takenCount / schedule.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">
            Chronotherapy Schedule
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Circadian-aligned intake calendar in <span className="font-mono text-slate-200">{timezone}</span> · {takenCount} of {schedule.length} doses taken ({pct}%)
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <Calendar className="h-4 w-4 text-cyan-400" />
          <span className="font-mono-tabular">{conflicts.length} spacing conflict(s) auto-resolved</span>
        </div>
      </div>

      {/* Conflict Resolution Notice */}
      {conflicts.length > 0 && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4">
          <div className="text-xs font-semibold text-amber-300">
            ▲ Chrono-Scheduler Auto-Adjusted Spacing Conflict
          </div>
          <div className="mt-1.5 space-y-1 text-sm text-slate-200">
            {conflicts.map((c, idx) => (
              <p key={idx}>
                {c.resolution} (Required gap:{' '}
                <span className="font-mono-tabular">{c.required_gap_minutes} min</span>, original:{' '}
                <span className="font-mono-tabular">{c.original_gap_minutes} min</span>.)
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Day Window Grid */}
      <div className="space-y-4">
        {WINDOWS.map((win) => {
          const items = schedule.filter((d) => d.window_label === win);
          if (items.length === 0) return null;
          return (
            <section
              key={win}
              className="rounded-lg border border-slate-800 bg-[#0E1623]"
            >
              <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-2.5">
                <h3 className="text-xs font-semibold text-slate-200">{win}</h3>
                <span className="font-mono-tabular text-xs text-slate-500">
                  {items.length} dose(s)
                </span>
              </div>
              <div className="divide-y divide-slate-800/70">
                {items.map((dose) => {
                  const st = doseStatusLabel(dose.status);
                  return (
                    <div
                      key={dose.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
                    >
                      <div className="flex min-w-0 items-start gap-4">
                        <div className="w-16 shrink-0 pt-0.5 font-mono-tabular text-base font-semibold text-cyan-300">
                          {dose.time_local}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="text-sm font-semibold text-slate-100">
                              {dose.medication_name}
                            </span>
                            <span className="font-mono-tabular text-xs text-slate-400">
                              {dose.dosage_label}
                            </span>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className={`text-xs font-medium ${st.cls}`}>{st.text}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {dose.food_rule} · {dose.rationale}
                          </p>
                          {dose.conflict_note && (
                            <p className="mt-1 text-xs text-amber-300">
                              {dose.conflict_note}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {dose.status !== 'taken' && (
                          <button
                            type="button"
                            onClick={() => onLogDose(dose.id, 'taken')}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/25"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Mark Taken
                          </button>
                        )}
                        {dose.status !== 'snoozed' && dose.status !== 'taken' && (
                          <button
                            type="button"
                            onClick={() => onLogDose(dose.id, 'snoozed')}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-slate-100"
                          >
                            <Clock className="h-3.5 w-3.5" />
                            Snooze
                          </button>
                        )}
                        {dose.status === 'taken' && (
                          <button
                            type="button"
                            onClick={() => onLogDose(dose.id, 'scheduled')}
                            className="whitespace-nowrap rounded-md border border-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:border-slate-700 hover:text-slate-200"
                          >
                            Undo
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Timezone Shift & Missed-Dose Safety Calculators */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleShiftSubmit}
          className="rounded-lg border border-slate-800 bg-[#0E1623] p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Globe className="h-4 w-4 text-cyan-400" />
            Timezone Shift Planner
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Gradually adapts dosing schedules across flights to protect narrow-therapeutic-index drugs.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-400">
              Destination Timezone
              <select
                value={targetTz}
                onChange={(e) => {
                  const val = e.target.value;
                  setTargetTz(val);
                  if (val === 'America/New_York') setDeltaHours(-5);
                  if (val === 'Asia/Tokyo') setDeltaHours(9);
                  if (val === 'Europe/Paris') setDeltaHours(1);
                  if (val === 'Asia/Amman') setDeltaHours(3);
                }}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#070C14] px-3 py-2 text-sm text-slate-100"
              >
                <option value="America/New_York">New York (UTC-5)</option>
                <option value="Europe/Paris">Paris (UTC+1)</option>
                <option value="Asia/Amman">Amman (UTC+3)</option>
                <option value="Asia/Tokyo">Tokyo (UTC+9)</option>
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              Offset Delta (Hours)
              <input
                type="number"
                min={-14}
                max={14}
                step={1}
                value={deltaHours}
                onChange={(e) => setDeltaHours(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#070C14] px-3 py-2 font-mono-tabular text-sm text-slate-100"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={shiftLoading}
            className="mt-4 rounded-md bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            {shiftLoading ? 'Calculating…' : 'Calculate Bridge Schedule'}
          </button>

          {shiftResult && (
            <div className="mt-4 border-t border-slate-800 pt-3 text-xs">
              <p className="text-slate-300">{shiftResult.guidance}</p>
              <div className="mt-2.5 divide-y divide-slate-800/70">
                {shiftResult.adjusted_doses.slice(0, 5).map((d, i) => (
                  <div key={i} className="flex items-center justify-between py-1.5 font-mono-tabular">
                    <span className="font-sans text-slate-200">{d.medication}</span>
                    <span className="text-slate-400">
                      {d.original_time} → Day 1: <span className="text-cyan-300">{d.day_1_bridge_time}</span> → Final: {d.target_local_time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        <form
          onSubmit={handleMissedSubmit}
          className="rounded-lg border border-slate-800 bg-[#0E1623] p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Clock className="h-4 w-4 text-amber-400" />
            Missed-Dose Recovery Policy
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Enforces half-interval safety rules and never advises double-dosing.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-400">
              Medication
              <select
                value={missedMed}
                onChange={(e) => setMissedMed(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#070C14] px-3 py-2 text-sm text-slate-100"
              >
                {medications.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              Hours Late
              <input
                type="number"
                min={0.5}
                max={48}
                step={0.5}
                value={hoursLate}
                onChange={(e) => setHoursLate(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-slate-700 bg-[#070C14] px-3 py-2 font-mono-tabular text-sm text-slate-100"
              />
            </label>
          </div>
          <button
            type="submit"
            className="mt-4 rounded-md border border-slate-700 bg-[#131D2D] px-4 py-2 text-xs font-semibold text-slate-100 hover:border-cyan-400"
          >
            Evaluate Safe Action
          </button>

          {missedResult && (
            <div className="mt-4 border-t border-slate-800 pt-3 text-xs">
              <div
                className={`font-semibold ${
                  missedResult.action === 'take_now' ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {missedResult.action === 'take_now'
                  ? '● Safe to take now'
                  : '▲ Skip missed dose'}
                {missedResult.requires_clinician_notice && ' · Notify clinician/INR clinic'}
              </div>
              <p className="mt-1.5 leading-relaxed text-slate-300">
                {missedResult.recommendation}
              </p>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
