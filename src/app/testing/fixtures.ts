import { CellCode } from '../domain/enums/regime.enum';
import {
  AbsenceRecord,
  Employee,
  Schedule,
  ScheduleCell,
  ScheduleConfig,
  Shift,
} from '../domain/models/domain.models';
import { DEFAULT_SHIFTS } from '../core/config/seed-data';
import { monthDays } from '../shared/utils/date.utils';

export function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'comercial',
    name: 'Comercial 08h–17h',
    startMinute: 8 * 60,
    endMinute: 17 * 60,
    breakMinutes: 60,
    color: '#4F46E5',
    minCoverage: 1,
    operatingDays: [1, 2, 3, 4, 5],
    ...overrides,
  };
}

export const SHIFTS: Shift[] = [
  ...DEFAULT_SHIFTS,
  makeShift({
    id: 'linear-8h24',
    name: 'Linear 08h00–17h24',
    startMinute: 8 * 60,
    endMinute: 17 * 60 + 24,
    breakMinutes: 60,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
  }),
  makeShift({
    id: 'curto-4h',
    name: 'Reduzido 08h–12h',
    startMinute: 8 * 60,
    endMinute: 12 * 60,
    breakMinutes: 0,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
  }),
  makeShift({
    id: 'sem-pausa',
    name: 'Sem intervalo 08h–16h24',
    startMinute: 8 * 60,
    endMinute: 16 * 60 + 24,
    breakMinutes: 0,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
  }),
];

export function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'e1',
    fullName: 'Maria Silva',
    sexo: 'F',
    role: 'Analista',
    department: 'TI',
    regime: '5x2-42',
    contractualMinutes: 42 * 60,
    defaultShiftId: 'linear-8h24',
    admissionDate: '2024-01-01',
    availability: [],
    preferredDaysOff: [],
    status: 'ativo',
    ...overrides,
  };
}

export function makeConfig(overrides: Partial<ScheduleConfig> = {}): ScheduleConfig {
  return {
    id: 'cfg',
    name: 'Teste',
    month: '2027-01',
    regime: '5x2-42',
    sector: 'ti-escritorio',
    shiftIds: ['linear-8h24'],
    coverage: [],
    consecutiveDaysOff: 'any',
    sundayRotationFemale: true,
    considerHolidays: false,
    preserveLockedCells: true,
    maxGenerationMs: 1500,
    scenarioKind: 'vigente',
    ...overrides,
  };
}

export function makeCells(
  employeeId: string,
  month: string,
  codes: CellCode | Record<string, CellCode>,
  shiftId?: string,
): ScheduleCell[] {
  const days = monthDays(month);
  return days.map((date) => ({
    employeeId,
    date,
    code: typeof codes === 'string' ? codes : (codes[date] ?? 'F'),
    shiftId,
  }));
}

export function makeSchedule(
  config: ScheduleConfig,
  cells: ScheduleCell[],
  overrides: Partial<Schedule> = {},
): Schedule {
  return {
    id: 'sch-1',
    config,
    cells,
    generatedAt: '2027-01-01T00:00:00.000Z',
    status: 'viavel',
    ...overrides,
  };
}

export function makeAbsence(overrides: Partial<AbsenceRecord> = {}): AbsenceRecord {
  return {
    id: 'abs-1',
    employeeId: 'e1',
    type: 'ferias',
    startDate: '2027-01-10',
    endDate: '2027-01-12',
    ...overrides,
  };
}
