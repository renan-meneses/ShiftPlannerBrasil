import { describe, expect, it } from 'vitest';
import { addDays, dayOfWeek, monthDays } from '../../shared/utils/date.utils';
import { CellCode } from '../enums/regime.enum';
import { AbsenceRecord, Employee, ScheduleCell } from '../models/domain.models';
import { SHIFTS, makeConfig, makeEmployee, makeSchedule, makeShift } from '../../testing/fixtures';
import { validateSchedule, ValidationInput } from './schedule-validator';

function cellsForRange(
  employeeId: string,
  from: string,
  to: string,
  fn: (date: string) => { code: CellCode; shiftId?: string } | null,
): ScheduleCell[] {
  const out: ScheduleCell[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const value = fn(d);
    if (value) out.push({ employeeId, date: d, ...value });
  }
  return out;
}

function standardWeekPattern(
  employeeId: string,
  month: string,
  workDays: number[],
  shiftId: string,
  lookbackWeeks = 4,
): { cells: ScheduleCell[]; historyCells: ScheduleCell[] } {
  const first = monthDays(month)[0];
  const last = monthDays(month)[monthDays(month).length - 1];
  const historyStart = addDays(first, -lookbackWeeks * 7);
  const source = cellsForRange(employeeId, historyStart, last, (date) => ({
    code: workDays.includes(dayOfWeek(date)) ? 'T' : 'F',
    shiftId: workDays.includes(dayOfWeek(date)) ? shiftId : undefined,
  }));
  return {
    cells: source.filter((c) => c.date.startsWith(month)),
    historyCells: source.filter((c) => !c.date.startsWith(month)),
  };
}

function inputFor(
  employee: Employee,
  month: string,
  cells: ScheduleCell[],
  historyCells: ScheduleCell[] = [],
  extras: Partial<ValidationInput> = {},
): ValidationInput {
  return {
    schedule: makeSchedule(makeConfig({ month }), cells),
    employees: [employee],
    shifts: SHIFTS,
    historyCells,
    ...extras,
  };
}

describe('validateSchedule — regras versionadas', () => {
  it('valida 5x2 42h em 5 × 8h24 com histórico dominical suficiente', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'F', regime: '5x2-42', contractualMinutes: 42 * 60 });
    const { cells, historyCells } = standardWeekPattern('e1', '2027-02', [1, 2, 3, 4, 5], 'linear-8h24');
    const res = validateSchedule(inputFor(emp, '2027-02', cells, historyCells));
    expect(res.issues.filter((i) => i.severity === 'violacao')).toEqual([]);
    expect(res.issues.filter((i) => i.severity === 'pendente')).toEqual([]);
    expect(res.status).toBe('conforme');
    expect(res.checkedRules).toContain('JORNADA-SEMANAL-5X2-42');
  });

  it('valida 6x1 44h até 15/12/2026 com 1 folga semanal (6 × 7h20)', () => {
    const emp = makeEmployee({
      id: 'e1',
      sexo: 'M',
      regime: '6x1',
      contractualMinutes: 44 * 60,
      defaultShiftId: 'sete-vinte',
    });
    const shift = makeShift({
      id: 'sete-vinte',
      startMinute: 8 * 60,
      endMinute: 15 * 60 + 20,
      breakMinutes: 60,
      operatingDays: [0, 1, 2, 3, 4, 5, 6],
    });
    // Week Mon-Sat work, Sunday off; 11h interday guaranteed by 08:00 start / 15:20 end
    const { cells, historyCells } = standardWeekPattern('e1', '2026-11', [1, 2, 3, 4, 5, 6], 'sete-vinte');
    const res = validateSchedule(
      inputFor(emp, '2026-11', cells, historyCells, { shifts: [...SHIFTS, shift] }),
    );
    expect(res.issues.filter((i) => i.severity === 'violacao')).toEqual([]);
    expect(res.checkedRules).toContain('JORNADA-SEMANAL-6X1');
  });

  it('valida 5x2 40h (5 × 8h) a partir de 16/12/2027 e rejeita 42h após a vigência', () => {
    const emp = makeEmployee({
      id: 'e1',
      sexo: 'F',
      regime: '5x2-40',
      contractualMinutes: 40 * 60,
      defaultShiftId: 'comercial',
    });
    const ok = standardWeekPattern('e1', '2028-02', [1, 2, 3, 4, 5], 'comercial');
    const resOk = validateSchedule(inputFor(emp, '2028-02', ok.cells, ok.historyCells));
    expect(resOk.issues.filter((i) => i.severity === 'violacao')).toEqual([]);

    const bad = standardWeekPattern('e1', '2028-02', [1, 2, 3, 4, 5], 'linear-8h24');
    const resBad = validateSchedule(inputFor(emp, '2028-02', bad.cells, bad.historyCells));
    expect(resBad.issues.some((i) => i.ruleId === 'HORAS-EXTRAS')).toBe(true);
  });

  it('detecta mais de 6 dias consecutivos e continuidade entre meses/anos via histórico', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'M', defaultShiftId: 'curto-4h' });
    // 7 consecutive work days ending on 2027-01-03, history carries Dec 2026
    const historyCells = cellsForRange('e1', '2026-12-28', '2026-12-31', () => ({ code: 'T', shiftId: 'curto-4h' }));
    const cells = cellsForRange('e1', '2027-01-01', '2027-01-03', () => ({ code: 'T', shiftId: 'curto-4h' }));
    const res = validateSchedule(inputFor(emp, '2027-01', cells, historyCells));
    expect(res.issues.some((i) => i.ruleId === 'DIAS-CONSECUTIVOS-6' && i.severity === 'violacao' && i.date === '2027-01-03')).toBe(true);

    // Same sequence split across year rollover: 2026-12-29..2027-01-04 (7 days)
    const decCells = cellsForRange('e1', '2026-12-29', '2026-12-31', () => ({ code: 'T', shiftId: 'curto-4h' }));
    const janCells = cellsForRange('e1', '2027-01-01', '2027-01-04', () => ({ code: 'T', shiftId: 'curto-4h' }));
    const rollover = validateSchedule(inputFor(emp, '2027-01', janCells, decCells));
    expect(rollover.issues.some((i) => i.ruleId === 'DIAS-CONSECUTIVOS-6' && i.severity === 'violacao')).toBe(true);
  });

  it('marca Pendente quando falta histórico do dia anterior ao mês', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'M' });
    const cells = cellsForRange('e1', '2027-01-01', '2027-01-31', () => ({ code: 'F' }));
    const res = validateSchedule(inputFor(emp, '2027-01', cells));
    expect(res.issues.some((i) => i.ruleId === 'DIAS-CONSECUTIVOS-6' && i.severity === 'pendente')).toBe(true);
  });

  it('verifica intervalo interjornada de 11h e repouso semanal de 24h somado', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'F', defaultShiftId: 'comercial' });
    const cells = cellsForRange('e1', '2027-01-04', '2027-01-10', (date) => ({
      code: dayOfWeek(date) === 0 ? 'F' : 'T',
      shiftId: dayOfWeek(date) === 0 ? undefined : 'comercial',
    }));
    const tight = [...cells, { employeeId: 'e1', date: '2027-01-11', code: 'T' as CellCode, shiftId: 'curto-4h' }];
    // 2027-01-10 08:00 (comercial) -> 2027-01-11 08:00 = exactly 24h gap, fine for 11h but 1 off day => min 35h
    const res = validateSchedule(inputFor(emp, '2027-01', tight, cellsForRange('e1', '2026-12-28', '2027-01-03', () => ({ code: 'F' }))));
    expect(res.issues.some((i) => i.ruleId === 'DESCANSO-SEMANAL-24H' && i.severity === 'violacao')).toBe(true);

    // 2027-01-04 22h->06h(+1), 2027-01-05 08h->17h: gap = 2h (<11h)
    const res2 = validateSchedule(
      inputFor(emp, '2027-01', [
        { employeeId: 'e1', date: '2027-01-04', code: 'T', shiftId: 'noite' },
        { employeeId: 'e1', date: '2027-01-05', code: 'T', shiftId: 'comercial' },
      ]),
    );
    expect(res2.issues.some((i) => i.ruleId === 'INTERJORNADA-11H')).toBe(true);
  });

  it('detecta sobreposição de turnos e intervalo intrajornada insuficiente', () => {
    const emp = makeEmployee({ id: 'e1', defaultShiftId: 'sem-pausa' });
    const res = validateSchedule(
      inputFor(emp, '2027-01', [{ employeeId: 'e1', date: '2027-01-04', code: 'T', shiftId: 'sem-pausa' }]),
    );
    expect(res.issues.some((i) => i.ruleId === 'INTRAJORNADA')).toBe(true);

    const overnight = makeShift({ id: 'noite-longa', startMinute: 22 * 60, endMinute: 8 * 60, breakMinutes: 60, operatingDays: [0, 1, 2, 3, 4, 5, 6] });
    const overlap = validateSchedule(
      inputFor(
        makeEmployee({ id: 'e1', defaultShiftId: 'noite-longa' }),
        '2027-01',
        [
          { employeeId: 'e1', date: '2027-01-04', code: 'T', shiftId: 'noite-longa' },
          { employeeId: 'e1', date: '2027-01-05', code: 'T', shiftId: 'manha' },
        ],
        [],
        { shifts: [...SHIFTS, overnight] },
      ),
    );
    expect(overlap.issues.some((i) => i.ruleId === 'SOBREPOSICAO-TURNOS')).toBe(true);
  });

  it('respeita disponibilidade individual e ausências', () => {
    const emp = makeEmployee({
      id: 'e1',
      availability: [{ date: '2027-01-05', reason: 'Consulta médica' }],
    });
    const absences: AbsenceRecord[] = [
      { id: 'a1', employeeId: 'e1', type: 'ferias', startDate: '2027-01-10', endDate: '2027-01-12' },
    ];
    const cells: ScheduleCell[] = [
      { employeeId: 'e1', date: '2027-01-05', code: 'T', shiftId: 'linear-8h24' },
      { employeeId: 'e1', date: '2027-01-10', code: 'T', shiftId: 'linear-8h24' },
    ];
    const res = validateSchedule(inputFor(emp, '2027-01', cells, [], { absences }));
    expect(res.issues.filter((i) => i.ruleId === 'DISPONIBILIDADE-INDIVIDUAL')).toHaveLength(2);
    expect(res.issues[0].description).toContain('Consulta médica');
    expect(res.issues[1].description).toContain('ferias');
  });

  it('valida cobertura mínima apenas no dia da semana configurado', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'M' });
    const config = makeConfig({
      month: '2027-01',
      shiftIds: ['linear-8h24'],
      coverage: [{ shiftId: 'linear-8h24', dayOfWeek: 1, minEmployees: 1 }],
    });
    const cells = cellsForRange('e1', '2027-01-01', '2027-01-31', () => ({ code: 'F' }));
    const res = validateSchedule(
      inputFor(emp, '2027-01', cells, [], { schedule: makeSchedule(config, cells) }),
    );
    const coverageIssues = res.issues.filter((i) => i.ruleId === 'COBERTURA-MINIMA');
    expect(coverageIssues.length).toBe(4); // four Mondays in January 2027
    expect(coverageIssues.every((i) => dayOfWeek(i.date!) === 1)).toBe(true);
  });

  it('aplica revezamento dominical quinzenal (mulher), 3 semanas (comércio) e 4 semanas (geral)', () => {
    const makeSundays = (employeeId: string, month: string, offWeeks: number[]): ScheduleCell[] => {
      const cells = cellsForRange(employeeId, monthDays(month)[0], monthDays(month).at(-1)!, (date) => ({
        code: dayOfWeek(date) === 0 && !offWeeks.includes(Math.floor((Number(date.slice(8, 10)) - 1) / 7)) ? 'T' : 'F',
        shiftId: 'curto-4h',
      }));
      return cells;
    };

    const femaleViolation = validateSchedule(
      inputFor(
        makeEmployee({ id: 'e1', sexo: 'F' }),
        '2027-01',
        makeSundays('e1', '2027-01', [0]),
        cellsForRange('e1', '2026-11-01', '2026-12-31', () => ({ code: 'F' })),
      ),
    );
    expect(femaleViolation.issues.some((i) => i.ruleId === 'REVEZAMENTO-DOMINICAL-FEMININO' && i.severity === 'violacao')).toBe(true);

    const commerceConfig = makeConfig({ month: '2027-01', sector: 'comercio-varejo' });
    const commerceViolation = validateSchedule(
      inputFor(
        makeEmployee({ id: 'e1', sexo: 'M' }),
        '2027-01',
        makeSundays('e1', '2027-01', [0]),
        cellsForRange('e1', '2026-11-01', '2026-12-31', () => ({ code: 'F' })),
        { schedule: makeSchedule(commerceConfig, makeSundays('e1', '2027-01', [0])) },
      ),
    );
    expect(commerceViolation.issues.some((i) => i.ruleId === 'REVEZAMENTO-DOMINICAL-COMERCIO')).toBe(true);

    const general = validateSchedule(
      inputFor(
        makeEmployee({ id: 'e1', sexo: 'M' }),
        '2027-01',
        makeSundays('e1', '2027-01', [0]),
        cellsForRange('e1', '2026-11-01', '2026-12-31', () => ({ code: 'F' })),
      ),
    );
    expect(general.issues.some((i) => i.ruleId === 'REVEZAMENTO-DOMINICAL-GERAL' && i.severity === 'violacao')).toBe(false);
  });

  it('exige 24h + 11h em uma folga isolada, mas não acusa quem ficou uma semana inteira de folga', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'M' });
    const flagged = (first: string, second: string) => {
      const cells = cellsForRange('e1', '2027-02-01', '2027-02-28', (date) =>
        date === first ? { code: 'T', shiftId: 'tarde' } : date === second ? { code: 'T', shiftId: 'manha' } : { code: 'F' });
      return validateSchedule(inputFor(emp, '2027-02', cells)).issues.some((i) => i.ruleId === 'DESCANSO-SEMANAL-24H' && i.date === second);
    };
    expect(flagged('2027-02-02', '2027-02-04')).toBe(true);
    expect(flagged('2027-02-02', '2027-02-16')).toBe(false);
  });

  it('considera folgas dominicais do início do mês mesmo sem histórico anterior', () => {
    // Domingos de fevereiro/2027: 7 (folga), 14 (trabalho), 21 (folga), 28 (trabalho)
    const cells = cellsForRange('e1', '2027-02-01', '2027-02-28', (date) => ({
      code: ['2027-02-14', '2027-02-28'].includes(date) ? 'T' : 'F',
      shiftId: 'curto-4h',
    }));
    const res = validateSchedule(inputFor(makeEmployee({ id: 'e1', sexo: 'F' }), '2027-02', cells));
    expect(res.issues.some((i) => i.ruleId === 'REVEZAMENTO-DOMINICAL-FEMININO' && i.severity === 'violacao')).toBe(false);
  });

  it('marca Pendente para autorização de 12x36 e calcula média mensal proporcional (inclusive ano bissexto)', () => {
    const emp = makeEmployee({
      id: 'e1',
      sexo: 'M',
      regime: '12x36',
      contractualMinutes: 42 * 60,
      defaultShiftId: 'plantao-12x36',
      shift12x36Authorized: false,
    });
    // 16 plantões × 12h = 192h; February 2028 (leap year, 29 days) limit = 42h × 29/7 ≈ 174h
    const duties = Array.from({ length: 16 }, (_, i) => ({
      employeeId: 'e1',
      date: addDays('2028-02-01', i * 2),
      code: 'P' as CellCode,
      shiftId: 'plantao-12x36',
    }));
    const res = validateSchedule(inputFor(emp, '2028-02', duties));
    expect(res.issues.some((i) => i.ruleId === 'ESCALA-12X36-AUTORIZACAO' && i.severity === 'pendente')).toBe(true);
    expect(res.issues.some((i) => i.ruleId === 'MEDIA-MENSAL-12X36' && i.severity === 'violacao')).toBe(true);
    expect(res.issues.find((i) => i.ruleId === 'MEDIA-MENSAL-12X36')?.description).toContain('165h43');

    const tooClose = [
      { employeeId: 'e1', date: '2028-02-01', code: 'P' as CellCode, shiftId: 'plantao-12x36' },
      { employeeId: 'e1', date: '2028-02-02', code: 'P' as CellCode, shiftId: 'plantao-12x36' },
    ];
    const authorized = validateSchedule(
      inputFor({ ...emp, shift12x36Authorized: true }, '2028-02', tooClose),
    );
    expect(authorized.issues.some((i) => i.ruleId === 'ESCALA-12X36-DESCANSO' && i.severity === 'violacao')).toBe(true);
  });

  it('marca feriados nacionais como Pendente e preserva jornada contratual inferior', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'M', contractualMinutes: 30 * 60, defaultShiftId: 'curto-4h' });
    const config = makeConfig({ month: '2027-01', considerHolidays: true });
    const cells = cellsForRange('e1', '2027-01-01', '2027-01-31', () => ({ code: 'F' }));
    cells.push({ employeeId: 'e1', date: '2027-01-01', code: 'T', shiftId: 'curto-4h' });
    const res = validateSchedule(inputFor(emp, '2027-01', cells, [], { schedule: makeSchedule(config, cells) }));
    expect(res.issues.some((i) => i.ruleId === 'FERIADOS' && i.severity === 'pendente')).toBe(true);

    const seteHoras = makeShift({
      id: 'sete-horas',
      startMinute: 8 * 60,
      endMinute: 16 * 60,
      breakMinutes: 60,
      operatingDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const overtime = cellsForRange('e1', '2027-01-04', '2027-01-10', (date) => ({
      code: dayOfWeek(date) === 0 ? 'F' : 'T',
      shiftId: dayOfWeek(date) === 0 ? undefined : 'sete-horas',
    }));
    const res2 = validateSchedule(
      inputFor(emp, '2027-01', overtime, [], { shifts: [...SHIFTS, seteHoras] }),
    );
    expect(res2.issues.some((i) => i.ruleId === 'JORNADA-CONTRATUAL-INFERIOR')).toBe(true);
  });

  it('avalia mês misto de dezembro/2026 e dezembro/2027 sem marcar inválido como válido', () => {
    const emp = makeEmployee({ id: 'e1', sexo: 'F', regime: '5x2-42', contractualMinutes: 42 * 60 });
    const cells = cellsForRange('e1', '2026-12-01', '2026-12-31', (date) => ({
      code: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 ? 'F' : 'T',
      shiftId: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 ? undefined : 'linear-8h24',
    }));
    const dec2026 = validateSchedule(inputFor(emp, '2026-12', cells));
    expect(dec2026.issues.some((i) => i.ruleId === 'HORAS-EXTRAS')).toBe(true); // 42h week includes 15/12 (6x1 limit 44h, but 2 off days pattern)

    const emp40 = makeEmployee({ ...emp, regime: '5x2-40', contractualMinutes: 40 * 60, defaultShiftId: 'comercial' });
    const cells2027 = cellsForRange('e1', '2027-12-01', '2027-12-31', (date) => ({
      code: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 ? 'F' : 'T',
      shiftId: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 ? undefined : 'comercial',
    }));
    const compliant2027 = validateSchedule(inputFor(emp40, '2027-12', cells2027));
    expect(compliant2027.issues.some((i) => i.ruleId === 'HORAS-EXTRAS')).toBe(false);
    const cells42 = cellsForRange('e1', '2027-12-01', '2027-12-31', (date) => ({
      code: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 ? 'F' : 'T',
      shiftId: dayOfWeek(date) === 0 || dayOfWeek(date) === 6 ? undefined : 'linear-8h24',
    }));
    const dec2027 = validateSchedule(inputFor(emp40, '2027-12', cells42));
    expect(dec2027.issues.some((i) => i.ruleId === 'HORAS-EXTRAS')).toBe(true);
  });
});
