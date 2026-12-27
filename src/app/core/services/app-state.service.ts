import { computed, inject, Injectable, signal } from '@angular/core';
import { CellCode, RegimeTipo } from '../../domain/enums/regime.enum';
import {
  AbsenceRecord,
  ComparisonScenario,
  Employee,
  Schedule,
  ScheduleCell,
  ScheduleConfig,
  Shift,
  ValidationResult,
} from '../../domain/models/domain.models';
import { generateSchedule, GenerationOutput } from '../../domain/algorithms/schedule-generator';
import { validateSchedule } from '../../domain/validators/schedule-validator';
import { computeEmployeeSummaries } from '../../domain/algorithms/schedule-metrics';
import { resolveRegimeByDate } from '../../domain/rules/regime-resolver';
import { createInitialState, PersistedState, StorageService } from '../storage/storage.service';

export interface EditSnapshot {
  cells: ScheduleCell[];
  label: string;
}

@Injectable({ providedIn: 'root' })
export class AppStateService {
  private readonly storage = inject(StorageService);
  private readonly initial: PersistedState = this.storage.load();

  readonly employees = signal<Employee[]>(this.initial.employees);
  readonly shifts = signal<Shift[]>(this.initial.shifts);
  readonly config = signal<ScheduleConfig>(this.initial.config);
  readonly schedules = signal<Schedule[]>(this.initial.schedules);
  readonly absences = signal<AbsenceRecord[]>(this.initial.absences);
  readonly preferences = signal(this.initial.preferences);
  readonly comparisonScenarios = signal<ComparisonScenario[]>(this.initial.comparisonScenarios);
  readonly storageError = signal<string | null>(this.storage.lastError());
  readonly toast = signal<{ kind: 'success' | 'error' | 'info'; message: string } | null>(null);

  readonly activeEmployees = computed(() => this.employees().filter((e) => e.status === 'ativo'));
  readonly currentSchedule = computed(() => {
    const { month, scenarioKind } = this.config();
    return this.schedules().find((s) => s.config.month === month && s.config.scenarioKind === scenarioKind) ?? null;
  });
  readonly historyCells = computed(() => {
    const month = this.config().month;
    return this.schedules()
      .filter((s) => s.config.month < month && s.config.scenarioKind !== 'comparativo')
      .sort((a, b) => a.config.month.localeCompare(b.config.month))
      .flatMap((s) => s.cells);
  });
  readonly validation = computed<ValidationResult | null>(() => {
    const schedule = this.currentSchedule();
    if (!schedule) return null;
    return validateSchedule({
      schedule,
      employees: this.employees(),
      shifts: this.shifts(),
      absences: this.absences(),
      historyCells: this.historyCells(),
    });
  });
  readonly employeeSummaries = computed(() => {
    const schedule = this.currentSchedule();
    const validation = this.validation();
    if (!schedule || !validation) return [];
    return computeEmployeeSummaries(schedule, this.employees(), this.shifts(), validation);
  });
  readonly applicableRegime = computed(() => resolveRegimeByDate(`${this.config().month}-15`));

  readonly undoStack = signal<EditSnapshot[]>([]);
  readonly redoStack = signal<EditSnapshot[]>([]);

  private persist(): void {
    const state: PersistedState = {
      schemaVersion: 2,
      employees: this.employees(),
      shifts: this.shifts(),
      config: this.config(),
      schedules: this.schedules(),
      absences: this.absences(),
      preferences: this.preferences(),
      comparisonScenarios: this.comparisonScenarios(),
      updatedAt: new Date().toISOString(),
    };
    const ok = this.storage.save(state);
    this.storageError.set(this.storage.lastError());
    if (!ok) this.notify('error', this.storage.lastError() ?? 'Falha ao salvar.');
  }

  notify(kind: 'success' | 'error' | 'info', message: string): void {
    this.toast.set({ kind, message });
  }

  clearToast(): void {
    this.toast.set(null);
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.preferences.update((p) => ({ ...p, theme }));
    document.documentElement.classList.toggle('dark', theme === 'dark');
    this.persist();
  }

  applyTheme(): void {
    document.documentElement.classList.toggle('dark', this.preferences().theme === 'dark');
    document.documentElement.dataset['density'] = this.preferences().density;
  }

  updatePreferences(patch: Partial<PersistedState['preferences']>): void {
    this.preferences.update((p) => ({ ...p, ...patch }));
    this.applyTheme();
    this.persist();
  }

  updateConfig(patch: Partial<ScheduleConfig>): void {
    const before = this.config();
    this.config.set({ ...before, ...patch });
    // Snapshots belong to one schedule: never replay them over another month or scenario.
    if (this.config().month !== before.month || this.config().scenarioKind !== before.scenarioKind) this.clearEditHistory();
    this.persist();
  }

  private clearEditHistory(): void {
    this.undoStack.set([]);
    this.redoStack.set([]);
  }

  // ---- Employees ----
  saveEmployee(employee: Employee): void {
    this.employees.update((list) => {
      const i = list.findIndex((e) => e.id === employee.id);
      if (i < 0) return [...list, employee];
      return list.map((e) => (e.id === employee.id ? employee : e));
    });
    this.persist();
    this.notify('success', 'Funcionário salvo.');
  }

  deleteEmployee(id: string): void {
    this.employees.update((list) => list.filter((e) => e.id !== id));
    this.absences.update((list) => list.filter((a) => a.employeeId !== id));
    this.schedules.update((list) => list.map((s) => ({ ...s, cells: s.cells.filter((c) => c.employeeId !== id) })));
    this.persist();
    this.notify('info', 'Funcionário removido.');
  }

  importEmployees(list: Employee[]): void {
    this.employees.update((existing) => {
      const ids = new Set(existing.map((e) => e.id));
      return [...existing, ...list.filter((e) => !ids.has(e.id))];
    });
    this.persist();
    this.notify('success', `${list.length} funcionário(s) importado(s).`);
  }

  // ---- Shifts ----
  saveShift(shift: Shift): void {
    this.shifts.update((list) => {
      const i = list.findIndex((s) => s.id === shift.id);
      if (i < 0) return [...list, shift];
      return list.map((s) => (s.id === shift.id ? shift : s));
    });
    this.persist();
    this.notify('success', 'Turno salvo.');
  }

  deleteShift(id: string): void {
    this.shifts.update((list) => list.filter((s) => s.id !== id));
    this.config.update((c) => ({
      ...c,
      shiftIds: c.shiftIds.filter((x) => x !== id),
      coverage: c.coverage.filter((r) => r.shiftId !== id),
    }));
    this.persist();
    this.notify('info', 'Turno removido.');
  }

  // ---- Absences ----
  saveAbsence(absence: AbsenceRecord): void {
    this.absences.update((list) => [...list.filter((a) => a.id !== absence.id), absence]);
    this.persist();
  }

  deleteAbsence(id: string): void {
    this.absences.update((list) => list.filter((a) => a.id !== id));
    this.persist();
  }

  readonly lastGeneration = signal<GenerationOutput | null>(null);

  // ---- Generation ----
  generate(regime?: RegimeTipo): GenerationOutput {
    const cfg = { ...this.config(), ...(regime ? { regime } : {}) };
    this.config.set(cfg);
    const result = generateSchedule({
      config: cfg,
      employees: this.activeEmployees(),
      shifts: this.shifts(),
      absences: this.absences(),
      previousSchedule: this.currentSchedule() ?? undefined,
      historyCells: this.historyCells(),
    });
    this.upsertSchedule(result.schedule);
    this.lastGeneration.set(result);
    this.clearEditHistory();
    this.notify(
      { viavel: 'success', parcial: 'info', inviavel: 'error' }[result.schedule.status] as 'success' | 'info' | 'error',
      result.schedule.message ?? 'Escala processada.',
    );
    return result;
  }

  private upsertSchedule(schedule: Schedule): void {
    this.schedules.update((list) => {
      const idx = list.findIndex((s) => s.config.month === schedule.config.month && s.config.scenarioKind === schedule.config.scenarioKind);
      if (idx < 0) return [...list, schedule];
      return list.map((s, i) => (i === idx ? schedule : s));
    });
    this.persist();
  }

  // ---- Manual editing ----
  private pushUndo(label: string): void {
    const current = this.currentSchedule();
    if (!current) return;
    this.undoStack.update((s) => [...s.slice(-24), { cells: structuredClone(current.cells), label }]);
    this.redoStack.set([]);
  }

  editCells(updates: Array<{ employeeId: string; date: string; code?: CellCode; shiftId?: string; locked?: boolean }>, label = 'Edição manual'): void {
    const current = this.currentSchedule();
    if (!current) return;
    this.pushUndo(label);
    const updateMap = new Map(updates.map((u) => [`${u.employeeId}|${u.date}`, u]));
    const employeesById = new Map(this.employees().map((e) => [e.id, e]));
    const cells = current.cells.map((c) => {
      const u = updateMap.get(`${c.employeeId}|${c.date}`);
      if (!u) return c;
      const next: ScheduleCell = { ...c, ...u };
      const emp = employeesById.get(c.employeeId);
      const shift = this.shifts().find((s) => s.id === next.shiftId);
      next.minutes = ['T', 'P', 'HE'].includes(next.code)
        ? next.minutes && u.code === undefined ? next.minutes : shift ? shift.endMinute - shift.startMinute - shift.breakMinutes + (shift.endMinute <= shift.startMinute ? 1440 : 0) : emp?.contractualMinutes ?? 480
        : 0;
      return next;
    });
    this.upsertSchedule({ ...current, cells, generatedAt: new Date().toISOString() });
  }

  toggleLock(employeeId: string, date: string): void {
    const current = this.currentSchedule();
    const cell = current?.cells.find((c) => c.employeeId === employeeId && c.date === date);
    if (!cell) return;
    this.editCells([{ employeeId, date, locked: !cell.locked }], cell.locked ? 'Desbloquear célula' : 'Bloquear célula');
  }

  swapCells(a: { employeeId: string; date: string }, b: { employeeId: string; date: string }): void {
    const current = this.currentSchedule();
    const cellA = current?.cells.find((c) => c.employeeId === a.employeeId && c.date === a.date);
    const cellB = current?.cells.find((c) => c.employeeId === b.employeeId && c.date === b.date);
    if (!cellA || !cellB || cellA.locked || cellB.locked) {
      this.notify('error', 'Não é possível trocar células bloqueadas.');
      return;
    }
    this.editCells([
      { employeeId: a.employeeId, date: a.date, code: cellB.code, shiftId: cellB.shiftId },
      { employeeId: b.employeeId, date: b.date, code: cellA.code, shiftId: cellA.shiftId },
    ], 'Troca de turnos');
  }

  undo(): void {
    const snap = this.undoStack().at(-1);
    const current = this.currentSchedule();
    if (!snap || !current) return;
    this.undoStack.update((s) => s.slice(0, -1));
    this.redoStack.update((s) => [...s, { cells: structuredClone(current.cells), label: snap.label }]);
    this.upsertSchedule({ ...current, cells: snap.cells });
  }

  redo(): void {
    const snap = this.redoStack().at(-1);
    const current = this.currentSchedule();
    if (!snap || !current) return;
    this.redoStack.update((s) => s.slice(0, -1));
    this.undoStack.update((s) => [...s, { cells: structuredClone(current.cells), label: snap.label }]);
    this.upsertSchedule({ ...current, cells: snap.cells });
  }

  deleteSchedule(id: string): void {
    this.schedules.update((list) => list.filter((s) => s.id !== id));
    this.persist();
    this.notify('info', 'Escala excluída do histórico.');
  }

  clearHistory(): void {
    this.schedules.set([]);
    this.comparisonScenarios.set([]);
    this.persist();
    this.notify('info', 'Histórico apagado.');
  }

  saveComparisons(scenarios: ComparisonScenario[]): void {
    this.comparisonScenarios.set(scenarios);
    this.persist();
  }

  restoreState(state: PersistedState): void {
    this.employees.set(state.employees);
    this.shifts.set(state.shifts);
    this.config.set(state.config);
    this.schedules.set(state.schedules);
    this.absences.set(state.absences);
    this.preferences.set(state.preferences);
    this.comparisonScenarios.set(state.comparisonScenarios);
    this.clearEditHistory();
    this.applyTheme();
    this.persist();
    this.notify('success', 'Backup restaurado com sucesso.');
  }

  resetDemo(): void {
    const fresh = createInitialState();
    this.restoreState(fresh);
  }

  exportSnapshot(): PersistedState {
    return {
      schemaVersion: 2,
      employees: this.employees(),
      shifts: this.shifts(),
      config: this.config(),
      schedules: this.schedules(),
      absences: this.absences(),
      preferences: this.preferences(),
      comparisonScenarios: this.comparisonScenarios(),
      updatedAt: new Date().toISOString(),
    };
  }
}
