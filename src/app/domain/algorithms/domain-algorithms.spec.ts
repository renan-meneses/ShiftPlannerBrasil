import { describe, expect, it } from 'vitest';
import { REGIME_LABELS } from '../enums/regime.enum';
import { SHIFTS, makeAbsence, makeConfig, makeEmployee, makeSchedule, makeCells } from '../../testing/fixtures';
import { compareRegimes } from './schedule-comparison';
import { calculateWorkforce, shiftDemandLabel, weekdaysLabel } from './workforce-calculator';
import { computeDayCoverage, computeEmployeeSummaries, holidayCount } from './schedule-metrics';
import { LEGAL_RULE_SET } from '../policies/legal-rules';
import { SECTOR_PRESETS } from '../policies/sector-presets';
import { isRestCode, isWorkingCode, ABSENCE_CODES, REST_CODES, WORK_CODES } from '../policies/schedule-policies';
import { formatMinutes, isoWeekStart, isLeapYear, nationalHolidays, shiftMonth } from '../../shared/utils/date.utils';
import { validateSchedule } from '../validators/schedule-validator';

describe('compareRegimes — comparação com dados reais do gerador', () => {
  it('gera cenários para 6x1, 5x2-42, 5x2-40 e 12x36 com deltas consistentes', () => {
    const employees = [
      makeEmployee({ id: 'e1', sexo: 'F', regime: '5x2-42', contractualMinutes: 42 * 60 }),
      makeEmployee({ id: 'e2', sexo: 'M', regime: '5x2-42', contractualMinutes: 42 * 60 }),
      makeEmployee({ id: 'e3', sexo: 'F', regime: '5x2-42', contractualMinutes: 42 * 60 }),
      makeEmployee({ id: 'e4', sexo: 'M', regime: '5x2-42', contractualMinutes: 42 * 60 }),
    ];
    const config = makeConfig({
      month: '2027-02',
      shiftIds: ['comercial'],
      coverage: [{ shiftId: 'comercial', dayOfWeek: 1, minEmployees: 1 }],
    });
    const out = compareRegimes({
      baseConfig: config,
      employees,
      shifts: SHIFTS,
      absences: [makeAbsence({ employeeId: 'e1', startDate: '2027-02-10', endDate: '2027-02-11' })],
      regimes: ['6x1', '5x2-42', '5x2-40', '12x36', 'personalizado'],
    });
    expect(out.scenarios).toHaveLength(5);
    expect(out.scenarios.map((s) => s.label)).toEqual([
      REGIME_LABELS['6x1'],
      REGIME_LABELS['5x2-42'],
      REGIME_LABELS['5x2-40'],
      REGIME_LABELS['12x36'],
      REGIME_LABELS['personalizado'],
    ]);
    for (const scenario of out.scenarios) {
      expect(scenario.schedule.cells.length).toBe(28 * employees.length);
      expect(scenario.perEmployee).toHaveLength(employees.length);
      expect(scenario.summary.coveragePercent).toBeGreaterThanOrEqual(0);
    }
    expect(out.deltas[0].workedHoursDelta).toBe(0);
    expect(out.scenarios.every((s) => s.schedule.config.scenarioKind === 'comparativo')).toBe(true);
    expect(out.scenarios[3].schedule.config.scenarioKind).toBe('comparativo');
    expect(out.scenarios[3].schedule.config.shiftIds).toContain('plantao-12x36');
  });
});

describe('calculateWorkforce — estimativa e comprovação por gerador', () => {
  it('calcula demanda, déficit e recomendações sem falsar precisão', () => {
    const employees = [
      makeEmployee({ id: 'e1' }),
      makeEmployee({ id: 'e2' }),
      makeEmployee({ id: 'e3' }),
    ];
    const config = makeConfig({
      month: '2027-02',
      shiftIds: ['linear-8h24'],
      coverage: [{ shiftId: 'linear-8h24', dayOfWeek: 1, minEmployees: 3 }],
    });
    const res = calculateWorkforce({
      config,
      employees,
      shifts: SHIFTS,
      absences: [makeAbsence({ employeeId: 'e1', startDate: '2027-02-08', endDate: '2027-02-10' })],
    });
    expect(res.availableEmployees).toBe(3);
    expect(res.demandedHours).toBeGreaterThan(0);
    expect(res.provenByGenerator).toBe(false);
    expect(res.recommendations.length).toBeGreaterThan(0);

    const proven = calculateWorkforce({
      config,
      employees,
      shifts: SHIFTS,
      provenSchedule: makeSchedule(config, makeCells('e1', '2027-02', 'F')),
    });
    expect(proven.provenByGenerator).toBe(true);
    expect(weekdaysLabel([0, 1, 2, 3, 4, 5, 6])).toBe('Todos os dias');
    expect(weekdaysLabel([1, 3])).toBe('Seg, Qua');
    expect(shiftDemandLabel(config, SHIFTS)).toContain('3/dia');
  });

  it('aponta déficit e o impacto da migração quando a demanda supera a equipe', () => {
    const config = makeConfig({
      month: '2027-02',
      regime: '5x2-40',
      coverage: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ shiftId: 'linear-8h24', dayOfWeek, minEmployees: 5 })),
    });
    // 5 × 8h24 × 28 dias = 1176h; cada pessoa entrega 42h × 4 semanas = 168h
    const res = calculateWorkforce({ config, employees: [makeEmployee()], shifts: SHIFTS });
    expect(res.estimatedRequired).toBe(7);
    expect(res.deficit).toBe(6);
    expect(res.surplus).toBe(0);
    expect(res.recommendations.some((r) => r.includes('déficit de 6'))).toBe(true);
    expect(res.recommendations.some((r) => r.includes('Migração 6x1 → 5x2'))).toBe(true);
  });

  it('orienta a configurar a cobertura e a simular a transição no regime histórico', () => {
    const config = makeConfig({ month: '2026-11', regime: '6x1', shiftIds: [], coverage: [] });
    const res = calculateWorkforce({ config, employees: [makeEmployee()], shifts: SHIFTS });
    expect(res.coveragePercent).toBe(100);
    expect(res.recommendations.some((r) => r.includes('Regime 6x1 é histórico'))).toBe(true);
    expect(res.recommendations.some((r) => r.includes('Configure pelo menos um turno'))).toBe(true);
    expect(shiftDemandLabel(config, SHIFTS)).toBe('Sem cobertura mínima configurada');
  });
});

describe('métricas, catálogo e utilitários', () => {
  it('calcula resumos individuais, cobertura diária e feriados', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'F' });
    const cells = makeCells('e1', '2027-01', 'F');
    cells[3] = { employeeId: 'e1', date: '2027-01-04', code: 'T', shiftId: 'linear-8h24', minutes: 504 };
    const schedule = makeSchedule(makeConfig({ month: '2027-01' }), cells);
    const validation = validateSchedule({ schedule, employees: [emp], shifts: SHIFTS });
    const summaries = computeEmployeeSummaries(schedule, [emp], SHIFTS, validation);
    expect(summaries[0].workedDays).toBe(1);
    expect(summaries[0].workedMinutes).toBe(504);
    expect(summaries[0].offDays).toBe(30);

    const config = makeConfig({
      month: '2027-01',
      shiftIds: ['linear-8h24'],
      coverage: [{ shiftId: 'linear-8h24', dayOfWeek: 1, minEmployees: 1 }],
    });
    const cov = computeDayCoverage(makeSchedule(config, cells), [emp], SHIFTS);
    expect(cov).toHaveLength(31);
    expect(cov.filter((d) => d.required > 0)).toHaveLength(4);
    expect(cov.find((d) => d.date === '2027-01-04')).toMatchObject({ required: 1, provided: 1, coveragePercent: 100 });
    expect(cov.filter((d) => d.coveragePercent === 100)).toHaveLength(28);
    expect(holidayCount('2027-01')).toBeGreaterThan(0);
  });

  it('mantém catálogo de regras versionado com fontes e limitações', () => {
    expect(LEGAL_RULE_SET.version).toMatch(/^\d{4}\.\d{2}\.\d+$/);
    expect(LEGAL_RULE_SET.sources.length).toBeGreaterThanOrEqual(4);
    expect(LEGAL_RULE_SET.limitations.length).toBeGreaterThanOrEqual(5);
    expect(LEGAL_RULE_SET.rules.length).toBeGreaterThanOrEqual(15);
    expect(LEGAL_RULE_SET.rules.every((r) => r.legalReference && r.exceptions)).toBe(true);
    expect(Object.keys(SECTOR_PRESETS)).toHaveLength(12);
    expect(SECTOR_PRESETS['saude'].coverageTemplate.length).toBeGreaterThan(0);
    expect(WORK_CODES).toEqual(['T', 'P', 'HE']);
    expect(REST_CODES).toEqual(['F', 'FD']);
    expect(ABSENCE_CODES).toEqual(['FE', 'AF', 'A']);
    expect(isWorkingCode('T')).toBe(true);
    expect(isRestCode('FD')).toBe(true);
  });

  it('formata datas, semanas e minutos sem fuso horário', () => {
    expect(formatMinutes(504)).toBe('8h24');
    expect(formatMinutes(90)).toBe('1h30');
    expect(isoWeekStart('2027-01-06')).toBe('2027-01-04');
    expect(isoWeekStart('2027-01-03')).toBe('2026-12-28');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2027)).toBe(false);
    expect(nationalHolidays(2027).size).toBeGreaterThan(5);
  });
});
