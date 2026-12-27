import { RegimeTipo } from '../enums/regime.enum';
import { AbsenceRecord, Employee, Schedule, ScheduleConfig, Shift, WorkforceEstimate } from '../models/domain.models';
import { shiftDurationMinutes, weeklyLimitForDate } from '../rules/regime-resolver';
import { diffDays, monthDays, WEEKDAY_SHORT } from '../../shared/utils/date.utils';

export interface WorkforceInput {
  config: ScheduleConfig;
  employees: Employee[];
  shifts: Shift[];
  absences?: AbsenceRecord[];
  /** When present, the estimate is backed by an actually generated schedule. */
  provenSchedule?: Schedule;
}

/** Initial sizing estimate; explicitly marked as unproven unless a generated schedule is provided. */
export function calculateWorkforce(input: WorkforceInput): WorkforceEstimate {
  const { config, employees, shifts, absences = [], provenSchedule } = input;
  const active = employees.filter((e) => e.status === 'ativo');
  const dates = monthDays(config.month);
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const allowed = new Set(config.shiftIds);

  const demandedMinutes = dates.reduce((sum, date) => {
    const dow = new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay();
    return (
      sum +
      config.coverage
        .filter((r) => allowed.has(r.shiftId) && r.dayOfWeek === dow)
        .reduce((s, r) => {
          const sh = shiftById.get(r.shiftId);
          if (sh && !sh.operatingDays.includes(dow)) return s;
          return s + r.minEmployees * (sh ? shiftDurationMinutes(sh.startMinute, sh.endMinute, sh.breakMinutes) : 480);
        }, 0)
    );
  }, 0);

  const absenceDays = absences
    .filter((a) => a.startDate <= dates[dates.length - 1] && a.endDate >= dates[0])
    .reduce((s, a) => {
      const from = a.startDate > dates[0] ? a.startDate : dates[0];
      const to = a.endDate < dates[dates.length - 1] ? a.endDate : dates[dates.length - 1];
      return s + (to >= from ? diffDays(from, to) + 1 : 0);
    }, 0);

  const avgWeekly = Math.min(
    ...active.map((e) => e.contractualMinutes),
    weeklyLimitForDate(dates[Math.floor(dates.length / 2)]),
  );
  const capacityPerEmployee = (avgWeekly * dates.length) / 7;
  const availableMinutes = Math.max(0, active.length * capacityPerEmployee - absenceDays * 480);
  const estimatedRequired = capacityPerEmployee > 0 ? Math.ceil(demandedMinutes / capacityPerEmployee) : 0;
  const deficit = Math.max(0, estimatedRequired - active.length);
  const surplus = Math.max(0, active.length - estimatedRequired);
  const coveragePercent = demandedMinutes > 0 ? Math.min(100, Math.round((availableMinutes / demandedMinutes) * 100)) : 100;

  const provenByGenerator = !!provenSchedule;

  const recommendations: string[] = [];
  if (deficit > 0) {
    recommendations.push(`Estimativa inicial indica déficit de ${deficit} profissional(is) para a demanda configurada.`);
    recommendations.push('Valide o dimensionamento gerando uma escala antes de formalizar contratações.');
  }
  if (surplus > 0) {
    recommendations.push(`Excedente estimado de ${surplus} profissional(is); considere redistribuir turnos ou reduzir horas extras.`);
  }
  const impact = compareMigrationImpact(config.regime, active, demandedMinutes, dates.length);
  recommendations.push(...impact);
  if (!allowed.size || !config.coverage.some((r) => r.minEmployees > 0)) {
    recommendations.push('Configure pelo menos um turno e cobertura mínima para obter uma estimativa útil.');
  }

  return {
    availableEmployees: active.length,
    estimatedRequired,
    deficit,
    surplus,
    availableHours: Math.round(availableMinutes / 60),
    demandedHours: Math.round(demandedMinutes / 60),
    coveragePercent,
    provenByGenerator,
    recommendations,
  };
}

function compareMigrationImpact(
  regime: RegimeTipo,
  employees: Employee[],
  demandedMinutes: number,
  daysCount: number,
): string[] {
  const oldCapacity = employees.length * (44 * 60 * daysCount) / 7;
  const newLimit = regime === '5x2-42' ? 42 * 60 : regime === '5x2-40' ? 40 * 60 : regime === '6x1' ? 44 * 60 : 40 * 60;
  const newCapacity = employees.length * (newLimit * daysCount) / 7;
  const oldGap = Math.max(0, Math.ceil((demandedMinutes - oldCapacity) / (44 * 60 * daysCount / 7)));
  const newGap = Math.max(0, Math.ceil((demandedMinutes - newCapacity) / (newLimit * daysCount / 7)));
  if (newGap > oldGap) {
    return [`Migração 6x1 → 5x2: manter a mesma operação pode exigir +${newGap - oldGap} profissional(is) adicional(is), considerando o limite de ${newLimit / 60}h semanais.`];
  }
  if (regime === '6x1') {
    return ['Regime 6x1 é histórico (até 15/12/2026). Simule o impacto da transição para 5x2 — 42h e 5x2 — 40h.'];
  }
  return ['Capacidade contratual da equipe atual é compatível com a demanda estimada no regime selecionado.'];
}

export function shiftDemandLabel(config: ScheduleConfig, shifts: Shift[]): string {
  return config.coverage
    .filter((r) => r.minEmployees > 0)
    .map((r) => `${shifts.find((s) => s.id === r.shiftId)?.name ?? r.shiftId}: ${r.minEmployees}/dia`)
    .join(' · ') || 'Sem cobertura mínima configurada';
}

export function weekdaysLabel(days: number[]): string {
  return days.length === 7 ? 'Todos os dias' : days.map((d) => WEEKDAY_SHORT[d]).join(', ');
}
