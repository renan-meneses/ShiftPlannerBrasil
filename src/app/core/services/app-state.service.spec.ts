import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AppStateService } from './app-state.service';
import { STORAGE_KEY } from '../storage/storage.service';
import { makeEmployee } from '../../testing/fixtures';

describe('AppStateService — estado reativo, persistência e edição', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('gera escala, persiste no LocalStorage e restaura ao reiniciar o serviço', () => {
    const state = TestBed.inject(AppStateService);
    state.updateConfig({ month: '2027-02' });
    const out = state.generate();
    expect(out.schedule.cells.length).toBeGreaterThan(0);
    expect(state.currentSchedule()).not.toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toContain('2027-02');

    TestBed.resetTestingModule();
    const restored = TestBed.inject(AppStateService);
    expect(restored.config().month).toBe('2027-02');
    expect(restored.currentSchedule()?.cells.length).toBe(out.schedule.cells.length);
  });

  it('revalida imediatamente edição manual e suporta desfazer/refazer', () => {
    const state = TestBed.inject(AppStateService);
    state.updateConfig({ month: '2027-02' });
    state.generate();
    const first = state.currentSchedule()!.cells.find((c) => c.date === '2027-02-01')!;
    const before = first.code;

    state.editCells([{ employeeId: first.employeeId, date: first.date, code: 'A' }], 'Teste de ausência');
    const edited = state.currentSchedule()!.cells.find((c) => c.employeeId === first.employeeId && c.date === first.date)!;
    expect(edited.code).toBe('A');
    expect(edited.minutes).toBe(0);

    state.undo();
    expect(state.currentSchedule()!.cells.find((c) => c.employeeId === first.employeeId && c.date === first.date)!.code).toBe(before);
    state.redo();
    expect(state.currentSchedule()!.cells.find((c) => c.employeeId === first.employeeId && c.date === first.date)!.code).toBe('A');
  });

  it('descarta o desfazer ao trocar de mês, sem misturar células entre escalas', () => {
    const state = TestBed.inject(AppStateService);
    state.updateConfig({ month: '2027-03' });
    state.generate();
    state.updateConfig({ month: '2027-02' });
    state.generate();
    const cell = state.currentSchedule()!.cells[0];
    state.editCells([{ employeeId: cell.employeeId, date: cell.date, code: 'A' }]);
    state.updateConfig({ month: '2027-03' });
    state.undo();
    expect(state.currentSchedule()!.cells.every((c) => c.date.startsWith('2027-03'))).toBe(true);
  });

  it('bloqueia e troca células sem alterar células bloqueadas', () => {
    const state = TestBed.inject(AppStateService);
    state.updateConfig({ month: '2027-02' });
    state.generate();
    const cells = state.currentSchedule()!.cells;
    const a = cells[0];
    const b = cells[1];
    state.toggleLock(a.employeeId, a.date);
    state.swapCells(a, b);
    expect(state.toast()?.kind).toBe('error');
    state.toggleLock(a.employeeId, a.date);
    state.swapCells(a, b);
    expect(state.currentSchedule()!.cells.find((c) => c.employeeId === a.employeeId && c.date === a.date)!.code).toBe(b.code);
  });

  it('mantém histórico de meses anteriores para validação de continuidade', () => {
    const state = TestBed.inject(AppStateService);
    state.updateConfig({ month: '2027-01' });
    state.generate();
    state.updateConfig({ month: '2027-02' });
    state.generate();
    expect(state.historyCells().length).toBeGreaterThan(0);
    expect(state.schedules().length).toBeGreaterThanOrEqual(2);
  });

  it('permite adicionar, editar e remover funcionários e ausências', () => {
    const state = TestBed.inject(AppStateService);
    const emp = makeEmployee({ id: 'novo', fullName: 'Novo Colaborador' });
    state.saveEmployee(emp);
    expect(state.employees().some((e) => e.id === 'novo')).toBe(true);
    state.saveEmployee({ ...emp, role: 'Líder' });
    expect(state.employees().find((e) => e.id === 'novo')?.role).toBe('Líder');
    state.deleteEmployee('novo');
    expect(state.employees().some((e) => e.id === 'novo')).toBe(false);
  });

  it('restaura snapshot de backup e limpa histórico', () => {
    const state = TestBed.inject(AppStateService);
    state.updateConfig({ month: '2027-02' });
    state.generate();
    const snapshot = state.exportSnapshot();
    state.clearHistory();
    expect(state.schedules()).toEqual([]);
    state.restoreState(snapshot);
    expect(state.currentSchedule()).not.toBeNull();
  });
});
