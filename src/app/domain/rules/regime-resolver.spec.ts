import { describe, expect, it } from 'vitest';
import {
  intervalBetweenShifts,
  isTransitionMonth,
  REGIME_PHASES,
  resolveMonthPhases,
  resolveRegimeByDate,
  shiftDurationMinutes,
  weeklyLimitForDate,
} from './regime-resolver';

describe('regime-resolver — fases legais e datas de vigência', () => {
  it('mantém 6x1 44h até 15/12/2026', () => {
    expect(resolveRegimeByDate('1900-01-01').regime).toBe('6x1');
    expect(resolveRegimeByDate('2026-12-15').weeklyMinutes).toBe(44 * 60);
    expect(resolveRegimeByDate('2026-12-15').minWeeklyOffDays).toBe(1);
    expect(resolveRegimeByDate('2026-12-15').maxDailyMinutes).toBe(8 * 60);
  });

  it('aplica 5x2 42h de 16/12/2026 a 15/12/2027 (inclusive)', () => {
    for (const date of ['2026-12-16', '2027-01-01', '2027-06-15', '2027-12-15']) {
      const phase = resolveRegimeByDate(date);
      expect(phase.regime).toBe('5x2-42');
      expect(phase.weeklyMinutes).toBe(42 * 60);
      expect(phase.minWeeklyOffDays).toBe(2);
      expect(phase.maxDailyMinutes).toBe(8 * 60 + 24);
    }
  });

  it('aplica 5x2 40h a partir de 16/12/2027', () => {
    for (const date of ['2027-12-16', '2028-01-01', '2030-02-28', '2100-01-01']) {
      const phase = resolveRegimeByDate(date);
      expect(phase.regime).toBe('5x2-40');
      expect(phase.weeklyMinutes).toBe(40 * 60);
      expect(phase.minWeeklyOffDays).toBe(2);
      expect(phase.maxDailyMinutes).toBe(8 * 60);
    }
  });

  it('divide corretamente os meses de transição de dezembro/2026 e dezembro/2027', () => {
    const dec2026 = resolveMonthPhases('2026-12');
    expect(dec2026.map((p) => p.regime)).toEqual(['6x1', '5x2-42']);
    expect(isTransitionMonth('2026-12')).toBe(true);

    const dec2027 = resolveMonthPhases('2027-12');
    expect(dec2027.map((p) => p.regime)).toEqual(['5x2-42', '5x2-40']);
    expect(isTransitionMonth('2027-12')).toBe(true);

    expect(resolveMonthPhases('2027-01').map((p) => p.regime)).toEqual(['5x2-42']);
    expect(isTransitionMonth('2027-01')).toBe(false);
    expect(REGIME_PHASES).toHaveLength(3);
  });

  it('suporta 5 × 8h24 na fase de transição e 5 × 8h na fase definitiva', () => {
    expect(5 * shiftDurationMinutes(8 * 60, 17 * 60 + 24, 60)).toBe(42 * 60);
    expect(5 * shiftDurationMinutes(8 * 60, 17 * 60, 60)).toBe(40 * 60);
    expect(weeklyLimitForDate('2027-05-10')).toBe(42 * 60);
    expect(weeklyLimitForDate('2028-05-10')).toBe(40 * 60);
  });

  it('calcula duração de turnos noturnos e intervalos entre jornadas', () => {
    expect(shiftDurationMinutes(22 * 60, 6 * 60, 60)).toBe(7 * 60);
    expect(shiftDurationMinutes(7 * 60, 19 * 60, 0)).toBe(12 * 60);
    // 22h->06h (+1 day) followed by 22h next day = 16h gap
    expect(intervalBetweenShifts('2027-01-01', 6 * 60, '2027-01-02', 22 * 60)).toBe(16 * 60);
    // 17h24 on day 1 followed by 08h00 on day 2 = 14h36
    expect(intervalBetweenShifts('2027-01-01', 17 * 60 + 24, '2027-01-02', 8 * 60)).toBe(14 * 60 + 36);
    // 12h plantão ending 19h followed by 07h two days later = 36h
    expect(intervalBetweenShifts('2027-01-01', 19 * 60, '2027-01-03', 7 * 60)).toBe(36 * 60);
  });
});
