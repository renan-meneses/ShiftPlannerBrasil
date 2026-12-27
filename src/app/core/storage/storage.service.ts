import { Injectable, signal } from '@angular/core';
import {
  AbsenceRecord,
  ComparisonScenario,
  Employee,
  Schedule,
  ScheduleConfig,
  Shift,
} from '../../domain/models/domain.models';
import { createDefaultConfig, createDemoEmployees, DEFAULT_SHIFTS } from '../config/seed-data';

export const SCHEMA_VERSION = 2;
export const STORAGE_KEY = 'shift-planner-brasil:state';
export const THEME_KEY = 'shift-planner-brasil:theme';

export interface UserPreferences {
  theme: 'light' | 'dark';
  density: 'compact' | 'comfortable';
  lastMonth: string;
  dismissedDisclaimer: boolean;
}

export interface PersistedState {
  schemaVersion: number;
  employees: Employee[];
  shifts: Shift[];
  config: ScheduleConfig;
  schedules: Schedule[];
  absences: AbsenceRecord[];
  preferences: UserPreferences;
  comparisonScenarios: ComparisonScenario[];
  updatedAt: string;
}

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function createInitialState(): PersistedState {
  return {
    schemaVersion: SCHEMA_VERSION,
    employees: createDemoEmployees(),
    shifts: DEFAULT_SHIFTS.map((s) => ({ ...s })),
    config: createDefaultConfig(currentMonth()),
    schedules: [],
    absences: [],
    preferences: {
      theme: 'light',
      density: 'comfortable',
      lastMonth: currentMonth(),
      dismissedDisclaimer: false,
    },
    comparisonScenarios: [],
    updatedAt: new Date().toISOString(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Migrates older schemas and sanitises malformed fields. */
export function migrateState(raw: unknown): PersistedState {
  if (!isRecord(raw)) throw new Error('Estrutura de backup inválida.');
  const initial = createInitialState();
  let version = typeof raw['schemaVersion'] === 'number' ? raw['schemaVersion'] : 1;
  if (version > SCHEMA_VERSION) throw new Error(`Backup de versão futura (${version}) não suportado.`);

  const data: Record<string, unknown> = { ...raw };
  // v1 -> v2: add absences, preferences and comparisonScenarios.
  if (version < 2) {
    data['absences'] = Array.isArray(raw['absences']) ? raw['absences'] : [];
    data['preferences'] = isRecord(raw['preferences']) ? raw['preferences'] : initial.preferences;
    data['comparisonScenarios'] = Array.isArray(raw['comparisonScenarios']) ? raw['comparisonScenarios'] : [];
    version = 2;
  }

  const employees = Array.isArray(data['employees']) ? (data['employees'] as Employee[]) : initial.employees;
  const shifts = Array.isArray(data['shifts']) ? (data['shifts'] as Shift[]) : initial.shifts;
  const config = isRecord(data['config']) ? (data['config'] as unknown as ScheduleConfig) : initial.config;
  const schedules = Array.isArray(data['schedules']) ? (data['schedules'] as Schedule[]) : [];
  const absences = Array.isArray(data['absences']) ? (data['absences'] as AbsenceRecord[]) : [];
  const preferences = isRecord(data['preferences'])
    ? { ...initial.preferences, ...(data['preferences'] as Partial<UserPreferences>) }
    : initial.preferences;

  if (!config.month || !/^\d{4}-\d{2}$/.test(config.month)) {
    config.month = currentMonth();
  }
  if (!Array.isArray(config.coverage)) config.coverage = [];
  if (!Array.isArray(config.shiftIds)) config.shiftIds = shifts.map((s) => s.id);

  return {
    schemaVersion: SCHEMA_VERSION,
    employees,
    shifts,
    config,
    schedules,
    absences,
    preferences,
    comparisonScenarios: Array.isArray(data['comparisonScenarios']) ? (data['comparisonScenarios'] as ComparisonScenario[]) : [],
    updatedAt: typeof data['updatedAt'] === 'string' ? data['updatedAt'] : new Date().toISOString(),
  };
}

@Injectable({ providedIn: 'root' })
export class StorageService {
  readonly lastError = signal<string | null>(null);
  readonly storageAvailable = signal<boolean>(true);

  load(): PersistedState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createInitialState();
      const parsed: unknown = JSON.parse(raw);
      return migrateState(parsed);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';
      this.lastError.set(`Armazenamento local corrompido (${message}). Dados de demonstração restaurados.`);
      try {
        localStorage.setItem(`${STORAGE_KEY}:corrupt-${Date.now()}`, localStorage.getItem(STORAGE_KEY) ?? '');
      } catch {
        // ignore secondary failure
      }
      return createInitialState();
    }
  }

  save(state: PersistedState): boolean {
    try {
      const payload: PersistedState = { ...state, schemaVersion: SCHEMA_VERSION, updatedAt: new Date().toISOString() };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      localStorage.setItem(THEME_KEY, payload.preferences.theme);
      this.lastError.set(null);
      this.storageAvailable.set(true);
      return true;
    } catch (error) {
      const quota = error instanceof DOMException && error.name === 'QuotaExceededError';
      this.lastError.set(
        quota
          ? 'Limite de armazenamento do navegador atingido. Exporte um backup e remova escalas antigas.'
          : 'Não foi possível salvar no navegador. Verifique se o armazenamento está habilitado.',
      );
      this.storageAvailable.set(false);
      return false;
    }
  }

  exportBackup(state: PersistedState): string {
    return JSON.stringify({ ...state, schemaVersion: SCHEMA_VERSION, exportedAt: new Date().toISOString() }, null, 2);
  }

  parseBackup(text: string): PersistedState {
    const parsed: unknown = JSON.parse(text);
    const state = migrateState(parsed);
    if (!Array.isArray(parsed) && isRecord(parsed) && !Array.isArray(parsed['employees'])) {
      throw new Error('Backup sem lista de funcionários.');
    }
    return state;
  }

  clear(): void {
    localStorage.removeItem(STORAGE_KEY);
  }
}
