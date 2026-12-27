import {
  CellCode,
  EmployeeStatus,
  RegimeTipo,
  SectorPreset,
  Sexo,
  ValidationSeverity,
  RuleCategory,
} from '../enums/regime.enum';

/** All time values are stored as integer minutes to avoid floating-point drift. */
export interface Shift {
  id: string;
  name: string;
  startMinute: number; // 0..1439
  endMinute: number; // 0..1439, may be <= startMinute for overnight shifts
  breakMinutes: number;
  color: string;
  minCoverage: number;
  operatingDays: number[]; // 0=Sunday .. 6=Saturday
  isOvernight?: boolean;
}

export interface AvailabilityRestriction {
  date: string; // YYYY-MM-DD (for a specific day)
  reason: string;
}

export interface AbsenceRecord {
  id: string;
  employeeId: string;
  type: 'ferias' | 'afastamento' | 'ausencia' | 'folga-previa';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD inclusive
  reason?: string;
}

export interface Employee {
  id: string;
  fullName: string;
  sexo: Sexo;
  role: string;
  department: string;
  regime: RegimeTipo;
  contractualMinutes: number; // weekly contractual workload in minutes
  defaultShiftId: string;
  admissionDate: string;
  availability: AvailabilityRestriction[];
  preferredDaysOff: number[]; // 0=Sunday .. 6=Saturday
  status: EmployeeStatus;
  /** For 12x36: reference date/time anchor of the first duty. */
  cycleAnchorDate?: string;
  cycleAnchorStartMinute?: number;
  /** For 12x36: whether the legal/colective authorisation instrument was verified. */
  shift12x36Authorized?: boolean;
  /** For 12x36: whether night shift rules apply. */
  nightShift?: boolean;
  /** Optional collective agreement code for applicable CCT/ACT checks. */
  collectiveAgreement?: string;
}

export interface CoverageRequirement {
  shiftId: string;
  dayOfWeek: number;
  minEmployees: number;
}

export interface ScheduleConfig {
  id: string;
  name: string;
  month: string; // YYYY-MM
  regime: RegimeTipo;
  sector: SectorPreset;
  shiftIds: string[];
  coverage: CoverageRequirement[];
  consecutiveDaysOff: 'consecutive' | 'interleaved' | 'any';
  sundayRotationFemale: boolean;
  considerHolidays: boolean;
  preserveLockedCells: boolean;
  maxGenerationMs: number;
  notes?: string;
  /** Explicitly mark a generation as a historical/comparative scenario. */
  scenarioKind: 'vigente' | 'historico' | 'comparativo';
}

export interface ScheduleCell {
  employeeId: string;
  date: string; // YYYY-MM-DD
  code: CellCode;
  shiftId?: string;
  locked?: boolean;
  minutes?: number; // effective worked minutes (computed when absent)
}

export interface Schedule {
  id: string;
  config: ScheduleConfig;
  cells: ScheduleCell[];
  generatedAt: string;
  status: 'viavel' | 'parcial' | 'inviavel';
  message?: string;
}

export interface RuleVersion {
  id: string;
  version: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  legalReference: string;
  description: string;
  category: RuleCategory;
  severity: Exclude<ValidationSeverity, 'conforme'>;
  parameters: Record<string, number | string | boolean | string[]>;
  applicability: {
    regimes?: RegimeTipo[];
    sectors?: SectorPreset[];
    sexo?: Sexo[];
    minDate?: string;
    maxDate?: string;
  };
  exceptions: string[];
  sourceUrl?: string;
}

export interface ValidationIssue {
  id: string;
  employeeId?: string;
  employeeName?: string;
  date?: string;
  period?: string;
  ruleId: string;
  ruleLabel: string;
  severity: ValidationSeverity;
  category: RuleCategory;
  description: string;
  legalReference: string;
  suggestion: string;
}

export interface ValidationResult {
  status: ValidationSeverity;
  issues: ValidationIssue[];
  checkedRules: string[];
  pendingRules: string[];
  evaluatedAt: string;
}

export interface EmployeeScheduleSummary {
  employeeId: string;
  employeeName: string;
  workedMinutes: number;
  workedDays: number;
  offDays: number;
  sundayDaysOff: number;
  overtimeMinutes: number;
  violations: number;
  attentions: number;
  pending: number;
}

export interface DayCoverageSummary {
  date: string;
  required: number;
  provided: number;
  coveragePercent: number;
}

export interface WorkforceEstimate {
  availableEmployees: number;
  estimatedRequired: number;
  deficit: number;
  surplus: number;
  availableHours: number;
  demandedHours: number;
  coveragePercent: number;
  provenByGenerator: boolean;
  recommendations: string[];
}

export interface ComparisonScenario {
  id: string;
  label: string;
  regime: RegimeTipo;
  summary: {
    workedHours: number;
    workedDays: number;
    daysOff: number;
    sundaysOff: number;
    overtimeHours: number;
    coveragePercent: number;
    estimatedHires: number;
    violations: number;
    attentions: number;
    pending: number;
  };
  perEmployee: EmployeeScheduleSummary[];
  validation: ValidationResult;
  schedule: Schedule;
}

export interface LegalRuleSet {
  id: string;
  version: string;
  publishedAt: string;
  sources: Array<{ label: string; url: string }>;
  rules: RuleVersion[];
  limitations: string[];
}
