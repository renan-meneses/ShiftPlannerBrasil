import { RegimeTipo, SectorPreset } from '../enums/regime.enum';
import { CoverageRequirement, ScheduleConfig } from '../models/domain.models';

export interface SectorPresetDefinition {
  id: SectorPreset;
  label: string;
  description: string;
  operatingDays: number[];
  shifts: string[];
  consecutiveDaysOff: ScheduleConfig['consecutiveDaysOff'];
  defaultRegime: RegimeTipo;
  coverageTemplate: CoverageRequirement[];
}

/** Presets suggest operational defaults only — they never override legal rules. */
export const SECTOR_PRESETS: Record<SectorPreset, SectorPresetDefinition> = {
  'ti-escritorio': {
    id: 'ti-escritorio',
    label: 'TI e Escritório',
    description: 'Segunda a sexta, folgas preferencialmente aos fins de semana.',
    operatingDays: [1, 2, 3, 4, 5],
    shifts: ['comercial'],
    consecutiveDaysOff: 'consecutive',
    defaultRegime: '5x2-40',
    coverageTemplate: [{ shiftId: 'comercial', dayOfWeek: 1, minEmployees: 2 }, { shiftId: 'comercial', dayOfWeek: 2, minEmployees: 2 }, { shiftId: 'comercial', dayOfWeek: 3, minEmployees: 2 }, { shiftId: 'comercial', dayOfWeek: 4, minEmployees: 2 }, { shiftId: 'comercial', dayOfWeek: 5, minEmployees: 2 }],
  },
  'comercio-varejo': {
    id: 'comercio-varejo',
    label: 'Comércio e Varejo',
    description: 'Funcionamento diário e folgas rotativas, com rodízio dominical.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['comercial', 'tarde'],
    consecutiveDaysOff: 'interleaved',
    defaultRegime: '5x2-42',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({ shiftId: 'comercial', dayOfWeek: dow, minEmployees: 2 })),
  },
  shopping: {
    id: 'shopping',
    label: 'Shopping Centers',
    description: 'Cobertura variável por dia e turno, incluindo fins de semana.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['manha', 'tarde'],
    consecutiveDaysOff: 'interleaved',
    defaultRegime: '5x2-42',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({
      shiftId: dow >= 5 || dow === 0 ? 'manha' : 'comercial',
      dayOfWeek: dow,
      minEmployees: dow >= 5 || dow === 0 ? 2 : 1,
    })),
  },
  saude: {
    id: 'saude',
    label: 'Saúde',
    description: 'Escala 5x2 e 12x36 conforme função e instrumento coletivo.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['plantao-12x36'],
    consecutiveDaysOff: 'any',
    defaultRegime: '12x36',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({ shiftId: 'plantao-12x36', dayOfWeek: dow, minEmployees: 1 })),
  },
  hotelaria: {
    id: 'hotelaria',
    label: 'Hotelaria e Turismo',
    description: 'Operação contínua e folgas móveis.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['manha', 'tarde', 'noite'],
    consecutiveDaysOff: 'interleaved',
    defaultRegime: '5x2-42',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({ shiftId: 'manha', dayOfWeek: dow, minEmployees: 1 })),
  },
  'bares-restaurantes': {
    id: 'bares-restaurantes',
    label: 'Bares e Restaurantes',
    description: 'Maior demanda nos fins de semana e turnos tardios.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['tarde', 'noite'],
    consecutiveDaysOff: 'interleaved',
    defaultRegime: '5x2-42',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({
      shiftId: dow >= 5 || dow === 0 ? 'noite' : 'tarde',
      dayOfWeek: dow,
      minEmployees: dow >= 5 || dow === 0 ? 2 : 1,
    })),
  },
  industria: {
    id: 'industria',
    label: 'Indústria',
    description: 'Turnos comerciais ou ininterruptos de revezamento.',
    operatingDays: [1, 2, 3, 4, 5],
    shifts: ['manha', 'tarde'],
    consecutiveDaysOff: 'consecutive',
    defaultRegime: '5x2-40',
    coverageTemplate: [1, 2, 3, 4, 5].map((dow) => ({ shiftId: 'manha', dayOfWeek: dow, minEmployees: 2 })),
  },
  seguranca: {
    id: 'seguranca',
    label: 'Segurança Privada',
    description: 'Plantões e controle rígido de descanso.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['plantao-12x36'],
    consecutiveDaysOff: 'any',
    defaultRegime: '12x36',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({ shiftId: 'plantao-12x36', dayOfWeek: dow, minEmployees: 1 })),
  },
  transporte: {
    id: 'transporte',
    label: 'Transporte e Logística',
    description: 'Turnos e jornadas específicas conforme categoria.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['manha', 'noite'],
    consecutiveDaysOff: 'interleaved',
    defaultRegime: '5x2-42',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({ shiftId: 'manha', dayOfWeek: dow, minEmployees: 1 })),
  },
  supermercados: {
    id: 'supermercados',
    label: 'Supermercados',
    description: 'Funcionamento diário e rodízio, inclusive domingos.',
    operatingDays: [0, 1, 2, 3, 4, 5, 6],
    shifts: ['manha', 'tarde'],
    consecutiveDaysOff: 'interleaved',
    defaultRegime: '5x2-42',
    coverageTemplate: Array.from({ length: 7 }, (_, dow) => ({ shiftId: 'manha', dayOfWeek: dow, minEmployees: 2 })),
  },
  'servicos-gerais': {
    id: 'servicos-gerais',
    label: 'Serviços Gerais',
    description: 'Configuração flexível conforme contrato e norma coletiva.',
    operatingDays: [1, 2, 3, 4, 5],
    shifts: ['comercial'],
    consecutiveDaysOff: 'any',
    defaultRegime: '5x2-40',
    coverageTemplate: [1, 2, 3, 4, 5].map((dow) => ({ shiftId: 'comercial', dayOfWeek: dow, minEmployees: 1 })),
  },
  personalizado: {
    id: 'personalizado',
    label: 'Personalizado',
    description: 'Configuração definida integralmente pelo usuário.',
    operatingDays: [1, 2, 3, 4, 5],
    shifts: ['comercial'],
    consecutiveDaysOff: 'any',
    defaultRegime: '5x2-40',
    coverageTemplate: [1, 2, 3, 4, 5].map((dow) => ({ shiftId: 'comercial', dayOfWeek: dow, minEmployees: 1 })),
  },
};
