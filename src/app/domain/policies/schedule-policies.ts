import { CellCode } from '../enums/regime.enum';
import { Employee, ScheduleCell, Shift } from '../models/domain.models';
import { shiftDurationMinutes } from '../rules/regime-resolver';

export const WORK_CODES: CellCode[] = ['T', 'P', 'HE'];
export const REST_CODES: CellCode[] = ['F', 'FD'];
export const ABSENCE_CODES: CellCode[] = ['FE', 'AF', 'A'];

export function isWorkingCode(code: CellCode): boolean {
  return WORK_CODES.includes(code);
}

export function isRestCode(code: CellCode): boolean {
  return REST_CODES.includes(code);
}

/** Effective minutes for a single cell; absences contribute 0. */
export function shiftMinutesForCell(cell: ScheduleCell, shift?: Shift, employee?: Employee): number {
  if (!isWorkingCode(cell.code)) return 0;
  if (cell.minutes !== undefined) return cell.minutes;
  if (shift) return shiftDurationMinutes(shift.startMinute, shift.endMinute, shift.breakMinutes);
  if (employee?.regime === '12x36') return 12 * 60;
  return Math.round((employee?.contractualMinutes ?? 40 * 60) / 5);
}

export { isoWeekStart, monthDays, nationalHolidays } from '../../shared/utils/date.utils';
