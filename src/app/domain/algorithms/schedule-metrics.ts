import { CellCode } from '../enums/regime.enum';
import {
  DayCoverageSummary,
  Employee,
  EmployeeScheduleSummary,
  Schedule,
  Shift,
  ValidationResult,
} from '../models/domain.models';
import { isRestCode, isWorkingCode, shiftMinutesForCell } from '../policies/schedule-policies';
import { monthDays, nationalHolidays } from '../../shared/utils/date.utils';

export function computeEmployeeSummaries(
  schedule: Schedule,
  employees: Employee[],
  shifts: Shift[],
  validation: ValidationResult,
): EmployeeScheduleSummary[] {
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const dates = new Set(monthDays(schedule.config.month));
  return employees
    .filter((e) => e.status === 'ativo')
    .map((emp) => {
      const cells = schedule.cells.filter((c) => c.employeeId === emp.id && dates.has(c.date));
      const workedMinutes = cells.reduce(
        (s, c) => s + shiftMinutesForCell(c, shiftById.get(c.shiftId ?? emp.defaultShiftId), emp),
        0,
      );
      const contractualWeekly = Math.min(emp.contractualMinutes, 44 * 60);
      const expected = Math.round((contractualWeekly * dates.size) / 7);
      const overtimeMinutes = Math.max(0, workedMinutes - expected);
      const issues = validation.issues.filter((i) => i.employeeId === emp.id);
      return {
        employeeId: emp.id,
        employeeName: emp.fullName,
        workedMinutes,
        workedDays: cells.filter((c) => isWorkingCode(c.code)).length,
        offDays: cells.filter((c) => isRestCode(c.code)).length,
        sundayDaysOff: cells.filter((c) => c.code === 'FD' || (isRestCode(c.code) && new Date(Date.parse(`${c.date}T00:00:00Z`)).getUTCDay() === 0)).length,
        overtimeMinutes,
        violations: issues.filter((i) => i.severity === 'violacao').length,
        attentions: issues.filter((i) => i.severity === 'atencao').length,
        pending: issues.filter((i) => i.severity === 'pendente').length,
      };
    });
}

export function computeDayCoverage(
  schedule: Schedule,
  employees: Employee[],
  _shifts: Shift[],
): DayCoverageSummary[] {
  const dates = monthDays(schedule.config.month);
  return dates.map((date) => {
    const dow = new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay();
    const reqs = schedule.config.coverage.filter(
      (r) => schedule.config.shiftIds.includes(r.shiftId) && r.dayOfWeek === dow,
    );
    const required = reqs.reduce((s, r) => s + r.minEmployees, 0);
    const shiftSet = new Set(schedule.config.shiftIds);
    const provided = schedule.cells.filter(
      (c) =>
        c.date === date &&
        isWorkingCode(c.code) &&
        shiftSet.has(c.shiftId ?? employees.find((e) => e.id === c.employeeId)?.defaultShiftId ?? ''),
    ).length;
    return {
      date,
      required,
      provided,
      coveragePercent: required > 0 ? Math.round((Math.min(provided, required) / required) * 100) : 100,
    };
  });
}

export function holidayCount(month: string): number {
  return nationalHolidays(Number(month.slice(0, 4))).size;
}

export function cellCodeCounts(schedule: Schedule): Record<CellCode, number> {
  const result: Record<CellCode, number> = { T: 0, F: 0, FD: 0, P: 0, FE: 0, AF: 0, A: 0, HE: 0 };
  for (const c of schedule.cells) result[c.code]++;
  return result;
}
