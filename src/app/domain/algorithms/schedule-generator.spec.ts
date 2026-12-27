import { describe, expect, it } from 'vitest';
import { addDays, dayOfWeek, monthDays } from '../../shared/utils/date.utils';
import { CellCode } from '../enums/regime.enum';
import { AbsenceRecord, Employee, ScheduleCell } from '../models/domain.models';
import { createDefaultConfig, createDemoEmployees } from '../../core/config/seed-data';
import { SHIFTS, makeConfig, makeEmployee, makeSchedule } from '../../testing/fixtures';
import { validateSchedule } from '../validators/schedule-validator';
import { assessFeasibility, generateSchedule, GenerationInput } from './schedule-generator';

function baseInput(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return {
    config: makeConfig({ month: '2027-02', sector: 'ti-escritorio', shiftIds: ['linear-8h24'], coverage: [] }),
    employees: [
      makeEmployee({ id: 'e1', sexo: 'F', regime: '5x2-42', contractualMinutes: 42 * 60 }),
      makeEmployee({ id: 'e2', sexo: 'M', regime: '5x2-42', contractualMinutes: 42 * 60 }),
    ],
    shifts: SHIFTS,
    ...overrides,
  };
}

describe('generateSchedule — gerador determinístico de restrições', () => {
  it('produz resultado idêntico para a mesma entrada (determinismo)', () => {
    const input = baseInput();
    const a = generateSchedule(input);
    const b = generateSchedule(input);
    expect(a.schedule.cells).toEqual(b.schedule.cells);
    expect(a.validation.status).toBe(b.validation.status);
    expect(a.conflicts).toEqual(b.conflicts);
    expect(a.suggestions).toEqual(b.suggestions);
    expect(a.schedule.cells).toHaveLength(monthDays('2027-02').length * 2);
  });

  it('pré-verifica viabilidade e nunca classifica equipe insuficiente como viável', () => {
    const config = makeConfig({
      month: '2027-02',
      shiftIds: ['linear-8h24'],
      coverage: [{ shiftId: 'linear-8h24', dayOfWeek: 1, minEmployees: 6 }],
    });
    const input = baseInput({ config });
    const feasibility = assessFeasibility(config, input.employees, SHIFTS, monthDays('2027-02'));
    expect(feasible(feasibility)).toBe(false);
    expect(feasibility.issues[0]).toContain('Demanda máxima diária');

    const out = generateSchedule(input);
    expect(out.schedule.status).not.toBe('viavel');
    expect(out.validation.issues.some((i) => i.ruleId === 'COBERTURA-MINIMA')).toBe(true);
    expect(out.suggestions.some((s) => s.includes('Déficit'))).toBe(true);
  });

  function feasible(f: ReturnType<typeof assessFeasibility>) {
    return f.feasible;
  }

  it('respeita disponibilidade individual e ausências', () => {
    const employees = [
      makeEmployee({ id: 'e1', availability: [{ date: '2027-02-08', reason: 'Indisponível' }] }),
      makeEmployee({ id: 'e2' }),
    ];
    const absences: AbsenceRecord[] = [
      { id: 'a1', employeeId: 'e2', type: 'ferias', startDate: '2027-02-10', endDate: '2027-02-12' },
    ];
    const out = generateSchedule(baseInput({ employees, absences }));
    const c1 = out.schedule.cells.find((c) => c.employeeId === 'e1' && c.date === '2027-02-08')!;
    const c2 = out.schedule.cells.find((c) => c.employeeId === 'e2' && c.date === '2027-02-11')!;
    expect(c1.code).toBe('F');
    expect(c2.code).toBe('FE');
    expect(out.validation.issues.some((i) => i.ruleId === 'DISPONIBILIDADE-INDIVIDUAL')).toBe(false);
  });

  it('preserva células bloqueadas da escala anterior', () => {
    const locked: ScheduleCell = { employeeId: 'e1', date: '2027-02-01', code: 'T', shiftId: 'linear-8h24', locked: true };
    const previous = makeSchedule(makeConfig({ month: '2027-02' }), [locked]);
    const out = generateSchedule(baseInput({ previousSchedule: previous }));
    expect(out.schedule.cells.find((c) => c.employeeId === 'e1' && c.date === '2027-02-01')).toMatchObject({
      code: 'T',
      locked: true,
    });
    expect(out.suggestions.some((s) => s.includes('bloqueada'))).toBe(true);
  });

  it('gera ciclo 12x36 com 36h de descanso e limita média mensal', () => {
    const employees: Employee[] = [
      makeEmployee({
        id: 'p1',
        sexo: 'M',
        regime: '12x36',
        contractualMinutes: 42 * 60,
        defaultShiftId: 'plantao-12x36',
        shift12x36Authorized: true,
        cycleAnchorDate: '2027-02-01',
      }),
    ];
    const config = makeConfig({ month: '2027-02', shiftIds: ['plantao-12x36'], coverage: [] });
    const out = generateSchedule(baseInput({ config, employees }));
    const duties = out.schedule.cells.filter((c) => c.code === 'P');
    expect(duties.length).toBeGreaterThan(0);
    expect(duties.length).toBeLessThanOrEqual(14); // 42h * 28 / 7 / 12h = 14
    expect(out.validation.issues.some((i) => i.ruleId === 'ESCALA-12X36-DESCANSO')).toBe(false);
    expect(out.validation.issues.some((i) => i.ruleId === 'MEDIA-MENSAL-12X36')).toBe(false);
    expect(out.validation.issues.some((i) => i.ruleId === 'ESCALA-12X36-AUTORIZACAO')).toBe(false);
  });

  it('mantém as 36h de descanso do 12x36 na virada do mês, com ou sem data-âncora', () => {
    for (const cycleAnchorDate of ['2026-12-01', undefined]) {
      const employees = [makeEmployee({ id: 'p1', sexo: 'M', regime: '12x36', defaultShiftId: 'plantao-12x36', cycleAnchorDate })];
      const first = generateSchedule(baseInput({ config: makeConfig({ month: '2026-12' }), employees }));
      const second = generateSchedule(baseInput({ config: makeConfig({ month: '2027-01' }), employees, historyCells: first.schedule.cells }));
      expect(second.schedule.cells.some((c) => c.code === 'P')).toBe(true);
      expect(second.validation.issues.some((i) => i.ruleId === 'ESCALA-12X36-DESCANSO')).toBe(false);
    }
  });

  it('lida com turnos noturnos que atravessam a meia-noite', () => {
    const config = makeConfig({
      month: '2027-02',
      shiftIds: ['noite'],
      coverage: [{ shiftId: 'noite', dayOfWeek: 1, minEmployees: 1 }],
    });
    const employees = [makeEmployee({ id: 'e1', defaultShiftId: 'noite' }), makeEmployee({ id: 'e2', defaultShiftId: 'noite' })];
    const out = generateSchedule(baseInput({ config, employees }));
    const mon = out.schedule.cells.filter((c) => c.date === '2027-02-01');
    expect(mon.some((c) => c.code === 'T' && c.shiftId === 'noite')).toBe(true);
    expect(out.validation.issues.some((i) => i.ruleId === 'SOBREPOSICAO-TURNOS')).toBe(false);
  });

  it('revalida edição manual sem mascarar violações', () => {
    const out = generateSchedule(baseInput());
    const edited = out.schedule.cells.map((c) =>
      c.employeeId === 'e1' && c.date === '2027-02-01'
        ? { ...c, code: 'T' as CellCode, shiftId: 'sem-pausa', minutes: 504 }
        : c,
    );
    const validation = validateSchedule({
      schedule: makeSchedule(out.schedule.config, edited),
      employees: baseInput().employees,
      shifts: SHIFTS,
    });
    expect(validation.issues.some((i) => i.ruleId === 'INTRAJORNADA')).toBe(true);
    expect(validation.status).toBe('violacao');
  });

  it('respeita o limite de tempo de geração', () => {
    const employees = Array.from({ length: 12 }, (_, i) =>
      makeEmployee({ id: `e${i}`, sexo: i % 2 === 0 ? 'F' : 'M' }),
    );
    const config = makeConfig({
      month: '2027-02',
      shiftIds: ['comercial', 'manha', 'tarde'],
      coverage: [
        { shiftId: 'comercial', dayOfWeek: 1, minEmployees: 3 },
        { shiftId: 'manha', dayOfWeek: 6, minEmployees: 2 },
        { shiftId: 'tarde', dayOfWeek: 0, minEmployees: 2 },
      ],
      maxGenerationMs: 5,
    });
    const start = Date.now();
    generateSchedule({ config, employees, shifts: SHIFTS });
    expect(Date.now() - start).toBeLessThan(3000);
  });

  it('respeita cobertura por dia da semana e continuidade com histórico', () => {
    const config = makeConfig({
      month: '2027-02',
      shiftIds: ['linear-8h24'],
      coverage: [{ shiftId: 'linear-8h24', dayOfWeek: 1, minEmployees: 1 }],
    });
    const employees = [makeEmployee({ id: 'e1', sexo: 'M' }), makeEmployee({ id: 'e2', sexo: 'F' })];
    const historyCells: ScheduleCell[] = [];
    for (let d = '2027-01-01'; d <= '2027-01-31'; d = addDays(d, 1)) {
      historyCells.push({ employeeId: 'e1', date: d, code: dayOfWeek(d) === 0 || dayOfWeek(d) === 6 ? 'F' : 'T', shiftId: 'linear-8h24' });
      historyCells.push({ employeeId: 'e2', date: d, code: dayOfWeek(d) === 0 || dayOfWeek(d) === 6 ? 'F' : 'T', shiftId: 'linear-8h24' });
    }
    const out = generateSchedule(baseInput({ config, employees, historyCells }));
    const mondays = monthDays('2027-02').filter((d) => dayOfWeek(d) === 1);
    for (const monday of mondays) {
      expect(out.schedule.cells.filter((c) => c.date === monday && (c.code === 'T' || c.code === 'HE')).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('gera a escala de demonstração por quatro meses seguidos sem violações', () => {
    const employees = createDemoEmployees();
    const historyCells: ScheduleCell[] = [];
    for (const month of ['2026-12', '2027-01', '2027-02', '2027-03']) {
      const out = generateSchedule({ config: { ...createDefaultConfig(month), maxGenerationMs: 10_000 }, employees, shifts: SHIFTS, historyCells });
      expect(out.validation.issues.filter((i) => i.severity === 'violacao').map((i) => `${i.ruleId} ${i.employeeName} ${i.date}`)).toEqual([]);
      historyCells.push(...out.schedule.cells);
    }
  }, 30_000);
});
