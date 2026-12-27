import { Employee, ScheduleConfig, Shift } from '../../domain/models/domain.models';

export const DEFAULT_SHIFTS: Shift[] = [
  {
    id: 'comercial',
    name: 'Comercial 08h–17h',
    startMinute: 8 * 60,
    endMinute: 17 * 60,
    breakMinutes: 60,
    color: '#4F46E5',
    minCoverage: 2,
    operatingDays: [1, 2, 3, 4, 5],
  },
  {
    id: 'manha',
    name: 'Manhã 06h–14h12',
    startMinute: 6 * 60,
    endMinute: 14 * 60 + 12,
    breakMinutes: 60,
    color: '#0EA5E9',
    minCoverage: 1,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    id: 'tarde',
    name: 'Tarde 14h–22h',
    startMinute: 14 * 60,
    endMinute: 22 * 60,
    breakMinutes: 60,
    color: '#F59E0B',
    minCoverage: 1,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    id: 'noite',
    name: 'Noite 22h–06h',
    startMinute: 22 * 60,
    endMinute: 6 * 60,
    breakMinutes: 60,
    color: '#8B5CF6',
    minCoverage: 1,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    isOvernight: true,
  },
  {
    id: 'plantao-12x36',
    name: 'Plantão 12x36 (07h–19h)',
    startMinute: 7 * 60,
    endMinute: 19 * 60,
    breakMinutes: 0,
    color: '#10B981',
    minCoverage: 1,
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
  },
];

const NAMES: Array<[string, 'F' | 'M', string, string]> = [
  ['Ana Beatriz Costa', 'F', 'Analista de Sistemas', 'TI'],
  ['Bruno Henrique Lima', 'M', 'Vendedor', 'Varejo'],
  ['Camila Rodrigues', 'F', 'Atendente', 'Varejo'],
  ['Diego Almeida', 'M', 'Operador de Caixa', 'Varejo'],
  ['Elisa Monteiro', 'F', 'Enfermeira', 'Saúde'],
  ['Felipe Santos', 'M', 'Técnico de Enfermagem', 'Saúde'],
  ['Gabriela Oliveira', 'F', 'Recepcionista', 'Hotelaria'],
  ['Henrique Pereira', 'M', 'Garçom', 'Alimentação'],
  ['Isabela Nogueira', 'F', 'Auxiliar Administrativa', 'Administrativo'],
  ['João Carlos Rocha', 'M', 'Repositor', 'Varejo'],
  ['Karina Barbosa', 'F', 'Caixa', 'Supermercado'],
  ['Lucas Ferreira', 'M', 'Analista de Suporte', 'TI'],
];

export function createDemoEmployees(): Employee[] {
  return NAMES.map(([fullName, sexo, role, department], idx) => ({
    id: `emp-${String(idx + 1).padStart(3, '0')}`,
    fullName,
    sexo,
    role,
    department,
    regime: department === 'Saúde' && idx % 2 === 0 ? '12x36' : '5x2-42',
    contractualMinutes: department === 'Saúde' && idx % 2 === 0 ? 42 * 60 : 42 * 60,
    defaultShiftId: department === 'Saúde' && idx % 2 === 0 ? 'plantao-12x36' : department === 'TI' || department === 'Administrativo' ? 'comercial' : idx % 2 === 0 ? 'manha' : 'tarde',
    admissionDate: '2024-01-15',
    availability: [],
    preferredDaysOff: department === 'TI' ? [6, 0] : idx % 2 === 0 ? [0, 1] : [1, 2],
    status: 'ativo',
    shift12x36Authorized: department === 'Saúde' && idx % 2 === 0 ? false : undefined,
    cycleAnchorDate: department === 'Saúde' && idx % 2 === 0 ? '2026-12-01' : undefined,
  }));
}

export function createDefaultConfig(month: string): ScheduleConfig {
  return {
    id: 'cfg-default',
    name: 'Operação padrão',
    month,
    regime: '5x2-42',
    sector: 'comercio-varejo',
    shiftIds: ['comercial', 'manha', 'tarde'],
    coverage: [
      { shiftId: 'comercial', dayOfWeek: 1, minEmployees: 2 },
      { shiftId: 'comercial', dayOfWeek: 2, minEmployees: 2 },
      { shiftId: 'comercial', dayOfWeek: 3, minEmployees: 2 },
      { shiftId: 'comercial', dayOfWeek: 4, minEmployees: 2 },
      { shiftId: 'comercial', dayOfWeek: 5, minEmployees: 2 },
      { shiftId: 'manha', dayOfWeek: 0, minEmployees: 2 },
      { shiftId: 'manha', dayOfWeek: 6, minEmployees: 2 },
      { shiftId: 'tarde', dayOfWeek: 0, minEmployees: 2 },
      { shiftId: 'tarde', dayOfWeek: 6, minEmployees: 2 },
    ],
    consecutiveDaysOff: 'interleaved',
    sundayRotationFemale: true,
    considerHolidays: true,
    preserveLockedCells: true,
    maxGenerationMs: 1200,
    scenarioKind: 'vigente',
  };
}
