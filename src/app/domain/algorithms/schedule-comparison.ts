import { RegimeTipo } from '../enums/regime.enum';
import {
  AbsenceRecord,
  ComparisonScenario,
  Employee,
  ScheduleConfig,
  Shift,
} from '../models/domain.models';
import { generateSchedule } from './schedule-generator';
import { computeDayCoverage, computeEmployeeSummaries } from './schedule-metrics';
import { REGIME_PHASES } from '../rules/regime-resolver';
import { REGIME_LABELS } from '../enums/regime.enum';

export interface ComparisonInput {
  baseConfig: ScheduleConfig;
  employees: Employee[];
  shifts: Shift[];
  absences?: AbsenceRecord[];
  regimes: RegimeTipo[];
  historyCells?: Array<{ employeeId: string; date: string; code: import('../enums/regime.enum').CellCode; shiftId?: string }>;
}

export interface ComparisonOutput {
  scenarios: ComparisonScenario[];
  deltas: Array<{
    regime: RegimeTipo;
    label: string;
    workedHoursDelta: number;
    workedHoursPercent: number;
    coverageDelta: number;
    hiresDelta: number;
    violationsDelta: number;
  }>;
}

/** Runs the real generator for each regime using the same team, period and operational demand. */
export function compareRegimes(input: ComparisonInput): ComparisonOutput {
  const { baseConfig, employees, shifts, absences = [], regimes, historyCells = [] } = input;
  const scenarios: ComparisonScenario[] = regimes.map((regime) => {
    const phase = REGIME_PHASES.find((p) => p.regime === regime);
    const config: ScheduleConfig = {
      ...baseConfig,
      regime,
      scenarioKind: 'comparativo',
      shiftIds: regime === '12x36'
        ? Array.from(new Set([...baseConfig.shiftIds, 'plantao-12x36']))
        : baseConfig.shiftIds,
    };
    const adaptedEmployees = employees.map((e) => {
      if (e.regime === '12x36' || regime === '12x36' || !phase) return { ...e };
      return { ...e, contractualMinutes: Math.min(e.contractualMinutes, phase.weeklyMinutes) };
    });
    const result = generateSchedule({ config, employees: adaptedEmployees, shifts, absences, historyCells });
    const summaries = computeEmployeeSummaries(result.schedule, adaptedEmployees, shifts, result.validation);
    const coverage = computeDayCoverage(result.schedule, adaptedEmployees, shifts);
    const avgCoverage = coverage.reduce((s, d) => s + d.coveragePercent, 0) / Math.max(1, coverage.length);
    const workedHours = Math.round(summaries.reduce((s, x) => s + x.workedMinutes, 0) / 60);
    const coverageDeficit = 100 - avgCoverage;
    return {
      id: `cmp-${regime}`,
      label: REGIME_LABELS[regime],
      regime,
      summary: {
        workedHours,
        workedDays: summaries.reduce((s, x) => s + x.workedDays, 0),
        daysOff: summaries.reduce((s, x) => s + x.offDays, 0),
        sundaysOff: summaries.reduce((s, x) => s + x.sundayDaysOff, 0),
        overtimeHours: Math.round(summaries.reduce((s, x) => s + x.overtimeMinutes, 0) / 60),
        coveragePercent: Math.round(avgCoverage),
        estimatedHires: Math.round((coverageDeficit / 100) * employees.length * 0.5),
        violations: result.validation.issues.filter((i) => i.severity === 'violacao').length,
        attentions: result.validation.issues.filter((i) => i.severity === 'atencao').length,
        pending: result.validation.issues.filter((i) => i.severity === 'pendente').length,
      },
      perEmployee: summaries,
      validation: result.validation,
      schedule: result.schedule,
    };
  });

  const base = scenarios[0];
  const deltas = scenarios.map((s) => {
    const workedHoursDelta = base ? s.summary.workedHours - base.summary.workedHours : 0;
    return {
      regime: s.regime,
      label: s.label,
      workedHoursDelta,
      workedHoursPercent: base && base.summary.workedHours > 0
        ? Math.round((workedHoursDelta / base.summary.workedHours) * 1000) / 10
        : 0,
      coverageDelta: base ? s.summary.coveragePercent - base.summary.coveragePercent : 0,
      hiresDelta: base ? s.summary.estimatedHires - base.summary.estimatedHires : 0,
      violationsDelta: base ? s.summary.violations - base.summary.violations : 0,
    };
  });

  return { scenarios, deltas };
}
