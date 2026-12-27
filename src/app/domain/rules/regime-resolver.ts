import { RegimeTipo } from '../enums/regime.enum';

export interface RegimePhase {
  regime: RegimeTipo;
  label: string;
  weeklyMinutes: number;
  minWeeklyOffDays: number;
  maxDailyMinutes: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  legalReference: string;
}

export const REGIME_PHASES: RegimePhase[] = [
  {
    regime: '6x1',
    label: '6x1 — 44 horas',
    weeklyMinutes: 44 * 60,
    minWeeklyOffDays: 1,
    maxDailyMinutes: 8 * 60,
    effectiveFrom: '1900-01-01',
    effectiveTo: '2026-12-15',
    legalReference: 'CF Art. 7º, XIII (anterior); CLT Art. 59',
  },
  {
    regime: '5x2-42',
    label: '5x2 — 42 horas (transição)',
    weeklyMinutes: 42 * 60,
    minWeeklyOffDays: 2,
    maxDailyMinutes: 8 * 60 + 24,
    effectiveFrom: '2026-12-16',
    effectiveTo: '2027-12-15',
    legalReference: 'EC nº 141/2026 arts. 1º, 2º e 7º; Decreto nº 13.173/2026; Portaria MTE nº 2.041/2026 art. 2º',
  },
  {
    regime: '5x2-40',
    label: '5x2 — 40 horas (definitivo)',
    weeklyMinutes: 40 * 60,
    minWeeklyOffDays: 2,
    maxDailyMinutes: 8 * 60,
    effectiveFrom: '2027-12-16',
    effectiveTo: null,
    legalReference: 'EC nº 141/2026 arts. 1º, 2º e 6º; CF Art. 7º, XIII e XV',
  },
];

/** Returns the general regime legally applicable on a given ISO date. */
export function resolveRegimeByDate(isoDate: string): RegimePhase {
  const found = REGIME_PHASES.find(
    (p) => isoDate >= p.effectiveFrom && (p.effectiveTo === null || isoDate <= p.effectiveTo),
  );
  return found ?? REGIME_PHASES[REGIME_PHASES.length - 1];
}

/** Returns the regime phase in force for a month: 'misto' when a change happens inside the month. */
export function resolveMonthPhases(month: string): RegimePhase[] {
  const phases: RegimePhase[] = [];
  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${month}-${String(d).padStart(2, '0')}`;
    const phase = resolveRegimeByDate(iso);
    if (phases[phases.length - 1]?.regime !== phase.regime) phases.push(phase);
  }
  return phases;
}

export function isTransitionMonth(month: string): boolean {
  return resolveMonthPhases(month).length > 1;
}

/** Weekly limit applicable to a date for monthly-average calculations (12x36). */
export function weeklyLimitForDate(isoDate: string): number {
  return resolveRegimeByDate(isoDate).weeklyMinutes;
}

/** Effective daily minute duration of a shift, including overnight crossing. */
export function shiftDurationMinutes(startMinute: number, endMinute: number, breakMinutes: number): number {
  const raw = endMinute > startMinute ? endMinute - startMinute : 1440 - startMinute + endMinute;
  return Math.max(0, raw - breakMinutes);
}

/** Absolute interval in minutes between a shift ending on `endDate` and starting on `startDate`. */
export function intervalBetweenShifts(
  endDate: string,
  endMinute: number,
  startDate: string,
  startMinute: number,
): number {
  const startDayOffset = endMinute > startMinute ? 0 : -1; // overnight start adjustment
  const endEpoch = Date.parse(`${endDate}T00:00:00Z`) / 60000 + endMinute;
  const startEpoch = Date.parse(`${startDate}T00:00:00Z`) / 60000 + startMinute + startDayOffset * 1440;
  // If the next shift starts before the previous ends on consecutive days, treat as the following cycle
  return startEpoch - endEpoch + (startEpoch < endEpoch ? 1440 : 0);
}
