import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { createInitialState, migrateState, SCHEMA_VERSION, StorageService, STORAGE_KEY } from './storage.service';

describe('StorageService — versão, migração e corrupção', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('salva, carrega e preserva o schema versionado', () => {
    const service = TestBed.inject(StorageService);
    const state = createInitialState();
    state.config.month = '2027-02';
    expect(service.save(state)).toBe(true);
    expect(localStorage.getItem('shift-planner-brasil:theme')).toBe('light');

    const loaded = service.load();
    expect(loaded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.config.month).toBe('2027-02');
    expect(loaded.employees.length).toBeGreaterThan(0);
  });

  it('migra backups v1 para v2 preenchendo campos ausentes', () => {
    const migrated = migrateState({
      schemaVersion: 1,
      employees: [{ id: 'e1', fullName: 'Teste' }],
      config: { month: 'inválido' },
    });
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.absences).toEqual([]);
    expect(migrated.comparisonScenarios).toEqual([]);
    expect(migrated.preferences.theme).toBe('light');
    expect(migrated.config.month).toMatch(/^\d{4}-\d{2}$/);
    expect(migrated.config.coverage).toEqual([]);
  });

  it('rejeita backup de versão futura e dados inválidos', () => {
    expect(() => migrateState({ schemaVersion: 99 })).toThrow(/versão futura/);
    expect(() => migrateState(null)).toThrow(/inválida/);
    const service = TestBed.inject(StorageService);
    expect(() => service.parseBackup('{"schemaVersion":2,"employees":{}}')).toThrow(/funcionários/);
  });

  it('faz backup do estado corrompido e restaura dados de demonstração', () => {
    localStorage.setItem(STORAGE_KEY, '{invalido');
    const service = TestBed.inject(StorageService);
    const state = service.load();
    expect(state.employees.length).toBeGreaterThan(0);
    expect(service.lastError()).toContain('corrompido');
    expect(Object.keys(localStorage).some((k) => k.includes(':corrupt-'))).toBe(true);
  });

  it('exporta e importa backup JSON completo', () => {
    const service = TestBed.inject(StorageService);
    const state = createInitialState();
    state.preferences.theme = 'dark';
    const json = service.exportBackup(state);
    const parsed = service.parseBackup(json);
    expect(parsed.preferences.theme).toBe('dark');
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
  });
});
