import { CellCode, ValidationSeverity } from '../enums/regime.enum';
import {
  AbsenceRecord,
  Employee,
  Schedule,
  ScheduleCell,
  Shift,
  ValidationIssue,
  ValidationIssue as Issue,
  ValidationResult,
} from '../models/domain.models';
import { LEGAL_RULE_SET } from '../policies/legal-rules';
import {
  isWorkingCode,
  isoWeekStart,
  monthDays,
  nationalHolidays,
  shiftMinutesForCell,
  WORK_CODES,
} from '../policies/schedule-policies';
import { resolveRegimeByDate, weeklyLimitForDate } from '../rules/regime-resolver';
import { addDays, diffDays, formatMinutes, WEEKDAY_SHORT } from '../../shared/utils/date.utils';

export interface ValidationInput {
  schedule: Schedule;
  employees: Employee[];
  shifts: Shift[];
  absences?: AbsenceRecord[];
  /** Cells from previous months used to validate continuity across weeks/months/years. */
  historyCells?: ScheduleCell[];
}

const ruleById = (id: string) => LEGAL_RULE_SET.rules.find((r) => r.id === id);

function makeIssue(
  partial: Omit<Issue, 'id' | 'ruleLabel' | 'severity' | 'category' | 'legalReference'>,
  ruleId: string,
  severityOverride?: ValidationSeverity,
): Issue {
  const rule = ruleById(ruleId);
  return {
    ...partial,
    id: `${ruleId}|${partial.employeeId ?? 'op'}|${partial.date ?? partial.period ?? ''}|${partial.description.slice(0, 32)}`,
    ruleId,
    ruleLabel: rule?.description ?? ruleId,
    severity: severityOverride ?? rule?.severity ?? 'violacao',
    category: rule?.category ?? 'legal',
    legalReference: rule?.legalReference ?? 'Regra versionada',
  };
}

function sundayRotationRule(employee: Employee, sector: Schedule['config']['sector']): {
  id: string;
  maxWeeks: number;
  severity: ValidationSeverity;
} {
  if (employee.sexo === 'F') {
    return { id: 'REVEZAMENTO-DOMINICAL-FEMININO', maxWeeks: 2, severity: 'violacao' };
  }
  if (sector === 'comercio-varejo' || sector === 'shopping' || sector === 'supermercados') {
    return { id: 'REVEZAMENTO-DOMINICAL-COMERCIO', maxWeeks: 3, severity: 'violacao' };
  }
  return { id: 'REVEZAMENTO-DOMINICAL-GERAL', maxWeeks: 4, severity: 'atencao' };
}

/** True if the given code counts as a weekly rest day. */
function isWeeklyRestCode(code: CellCode | undefined): boolean {
  return code === 'F' || code === 'FD';
}

/**
 * Pure validation engine. It never touches the DOM or Angular DI.
 */
export function validateSchedule(input: ValidationInput): ValidationResult {
  const { schedule, employees, shifts, absences = [], historyCells = [] } = input;
  const issues: ValidationIssue[] = [];
  const checkedRules = new Set<string>();
  const pendingRules = new Set<string>();
  const activeById = new Map(employees.filter((e) => e.status === 'ativo').map((e) => [e.id, e]));
  const shiftById = new Map(shifts.map((s) => [s.id, s]));

  const allCells = [...historyCells, ...schedule.cells];
  const cellKey = (c: ScheduleCell) => `${c.employeeId}|${c.date}`;
  const cellMap = new Map<string, ScheduleCell>();
  for (const c of [...historyCells, ...schedule.cells]) cellMap.set(cellKey(c), c);

  const monthDateSet = new Set(monthDays(schedule.config.month));
  const minDate = monthDateSet.size ? [...monthDateSet][0] : schedule.config.month + '-01';
  const maxDate = [...monthDateSet].pop() ?? minDate;
  const holidays = schedule.config.considerHolidays ? nationalHolidays(Number(schedule.config.month.slice(0, 4))) : new Map<string, string>();

  const check = (ruleId: string) => checkedRules.add(ruleId);
  const pend = (ruleId: string) => pendingRules.add(ruleId);

  for (const employee of activeById.values()) {
    const empCells = allCells
      .filter((c) => c.employeeId === employee.id)
      .sort((a, b) => a.date.localeCompare(b.date));
    const cellsByDate = new Map(empCells.map((c) => [c.date, c]));
    const empAbsences = absences.filter(
      (a) => a.employeeId === employee.id && a.startDate <= maxDate && a.endDate >= minDate,
    );

    // --- Daily checks + absolute interval between consecutive worked days ---
    let prevWork: { date: string; startEpoch: number; endEpoch: number; shift?: Shift } | undefined;
    const monthWorkedCells = empCells.filter((c) => monthDateSet.has(c.date));

    for (const cell of empCells) {
      if (!isWorkingCode(cell.code)) continue;
      const shift = shiftById.get(cell.shiftId ?? employee.defaultShiftId);
      const minutes = shiftMinutesForCell(cell, shift, employee);
      const phase = resolveRegimeByDate(cell.date);

      // Daily limit (6x1: 8h max for standard day; 5x2-42 allows 8h24 linear; 5x2-40: 8h)
      if (employee.regime !== '12x36' && shift && cell.code !== 'P') {
        const maxDaily = employee.regime === '6x1' ? 8 * 60 : phase.maxDailyMinutes;
        if (minutes > maxDaily) {
          check('JORNADA-SEMANAL-' + (employee.regime === '6x1' ? '6X1' : employee.regime === '5x2-42' ? '5X2-42' : '5X2-40'));
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                date: cell.date,
                ruleId: 'JORNADA-DIARIA',
                description: `Jornada diária de ${formatMinutes(minutes)} supera o limite de ${formatMinutes(maxDaily)} para a data.`,
                suggestion: 'Reduza a duração do turno ou distribua as horas em outro dia, observando norma coletiva se aplicável.',
              },
              'HORAS-EXTRAS',
            ),
          );
        }
      }

      // Availability & absences
      const blocked = employee.availability.find((r) => r.date === cell.date);
      if (blocked && monthDateSet.has(cell.date)) {
        check('DISPONIBILIDADE-INDIVIDUAL');
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              date: cell.date,
              ruleId: 'DISPONIBILIDADE-INDIVIDUAL',
              description: `Trabalho agendado em data indisponível (${blocked.reason || 'restrição cadastrada'}).`,
              suggestion: 'Aloque a folga nesta data ou remova a restrição se o colaborador tornou-se disponível.',
            },
            'DISPONIBILIDADE-INDIVIDUAL',
          ),
        );
      }
      const absence = empAbsences.find((a) => cell.date >= a.startDate && cell.date <= a.endDate);
      if (absence && monthDateSet.has(cell.date)) {
        check('DISPONIBILIDADE-INDIVIDUAL');
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              date: cell.date,
              ruleId: 'DISPONIBILIDADE-INDIVIDUAL',
              description: `Trabalho agendado durante ${absence.type} (${absence.startDate} a ${absence.endDate}).`,
              suggestion: 'Substitua a célula pelo código correspondente à ausência (FE, AF ou A).',
            },
            'DISPONIBILIDADE-INDIVIDUAL',
          ),
        );
      }

      // Holiday check
      const holiday = holidays.get(cell.date);
      if (holiday && monthDateSet.has(cell.date)) {
        check('FERIADOS');
        pend('FERIADOS');
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              date: cell.date,
              ruleId: 'FERIADOS',
              description: `Trabalho previsto em feriado nacional (${holiday}). Necessária verificação de autorização/norma coletiva.`,
              suggestion: 'Conceda folga, ou confirme previsão em convenção coletiva e pagamento/compensação devidos.',
            },
            'FERIADOS',
            'pendente',
          ),
        );
      }

      // Intrajornada
      if (shift && employee.regime !== '12x36' && minutes > 6 * 60) {
        const required = minutes > 6 * 60 ? 60 : 15;
        if (shift.breakMinutes < required && monthDateSet.has(cell.date)) {
          check('INTRAJORNADA');
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                date: cell.date,
                ruleId: 'INTRAJORNADA',
                description: `Turno ${shift.name} prevê ${shift.breakMinutes} min de intervalo; mínimo legal é ${required} min para jornada acima de 6h.`,
                suggestion: 'Ajuste o intervalo do turno ou verifique autorização de redução em acordo coletivo.',
              },
              'INTRAJORNADA',
            ),
          );
        }
      }

      // Absolute shift timestamps
      const dayEpoch = Date.parse(`${cell.date}T00:00:00Z`) / 60000;
      const startMinute = shift?.startMinute ?? 8 * 60;
      const endMinute = shift?.endMinute ?? startMinute + minutes;
      const overnight = endMinute <= startMinute;
      const startEpoch = dayEpoch + startMinute;
      const endEpoch = (overnight ? dayEpoch + 1440 : dayEpoch) + endMinute;

      if (prevWork) {
        const gap = startEpoch - prevWork.endEpoch;
        const offDaysBetween = Math.max(0, diffDays(prevWork.date, cell.date) - 1);

        if (gap < 0) {
          check('SOBREPOSICAO-TURNOS');
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                date: cell.date,
                period: `${prevWork.date} → ${cell.date}`,
                ruleId: 'SOBREPOSICAO-TURNOS',
                description: `Sobreposição de turnos entre ${prevWork.date} e ${cell.date}.`,
                suggestion: 'Realoque um dos turnos ou conceda folga para garantir intervalo entre jornadas.',
              },
              'SOBREPOSICAO-TURNOS',
            ),
          );
        } else if (employee.regime === '12x36' || cell.code === 'P' || prevWork.shift?.id === 'plantao-12x36') {
          if (gap < 36 * 60 && monthDateSet.has(cell.date)) {
            check('ESCALA-12X36-DESCANSO');
            issues.push(
              makeIssue(
                {
                  employeeId: employee.id,
                  employeeName: employee.fullName,
                  date: cell.date,
                  period: `${prevWork.date} → ${cell.date}`,
                  ruleId: 'ESCALA-12X36-DESCANSO',
                  description: `Descanso de ${formatMinutes(gap)} entre plantões; mínimo de 36h consecutivas.`,
                  suggestion: 'Respeite a sequência 12h de plantão / 36h de descanso.',
                },
                'ESCALA-12X36-DESCANSO',
              ),
            );
          }
        } else {
          check('INTERJORNADA-11H');
          if (gap < 11 * 60 && monthDateSet.has(cell.date)) {
            issues.push(
              makeIssue(
                {
                  employeeId: employee.id,
                  employeeName: employee.fullName,
                  date: cell.date,
                  period: `${prevWork.date} → ${cell.date}`,
                  ruleId: 'INTERJORNADA-11H',
                  description: `Intervalo entre jornadas de ${formatMinutes(gap)}, abaixo do mínimo de 11h.`,
                  suggestion: 'Ajuste o horário de início ou conceda folga intermediária (11h somam-se às folgas).',
                },
                'INTERJORNADA-11H',
              ),
            );
          }
          // Each weekly rest day = 24h consecutive, accumulated with the 11h interday interval.
          // A full week off already contains every weekly rest, whatever the surrounding shifts.
          if (offDaysBetween >= 1 && offDaysBetween < 7 && gap < (offDaysBetween * 24 + 11) * 60 && monthDateSet.has(cell.date)) {
            check('DESCANSO-SEMANAL-24H');
            issues.push(
              makeIssue(
                {
                  employeeId: employee.id,
                  employeeName: employee.fullName,
                  date: cell.date,
                  period: `${prevWork.date} → ${cell.date}`,
                  ruleId: 'DESCANSO-SEMANAL-24H',
                  description: `Descanso entre jornadas de ${formatMinutes(gap)} para ${offDaysBetween} folga(s); mínimo ${formatMinutes((offDaysBetween * 24 + 11) * 60)}.`,
                  suggestion: 'Garanta 24h consecutivas por repouso, somadas ao intervalo interjornada de 11h.',
                },
                'DESCANSO-SEMANAL-24H',
              ),
            );
          }
        }
      }
      prevWork = { date: cell.date, startEpoch, endEpoch, shift };
    }

    // --- Max 6 consecutive work days (with boundary pending notice) ---
    if (employee.regime !== '12x36') {
      check('DIAS-CONSECUTIVOS-6');
      let streak = 0;
      const firstMonthDate = empCells.find((c) => monthDateSet.has(c.date))?.date;
      const lastMonthDate = [...empCells].reverse().find((c) => monthDateSet.has(c.date))?.date;
      if (firstMonthDate && diffDays(minDate, firstMonthDate) === 0) {
        const priorDate = addDays(minDate, -1);
        if (!cellMap.has(`${employee.id}|${priorDate}`)) {
          pend('DIAS-CONSECUTIVOS-6');
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                date: minDate,
                period: `${addDays(minDate, -7)} → ${minDate}`,
                ruleId: 'DIAS-CONSECUTIVOS-6',
                description: 'Sem histórico do dia anterior ao mês, não é possível comprovar a continuidade de dias consecutivos na virada de mês.',
                suggestion: 'Informe o histórico do mês anterior ou valide manualmente a sequência de trabalho.',
              },
              'DIAS-CONSECUTIVOS-6',
              'pendente',
            ),
          );
        }
      }
      for (const date of [...empCells].sort((a, b) => a.date.localeCompare(b.date)).map((c) => c.date)) {
        const cell = cellsByDate.get(date);
        if (isWorkingCode(cell?.code ?? 'F')) {
          streak++;
          if (streak > 6 && monthDateSet.has(date)) {
            issues.push(
              makeIssue(
                {
                  employeeId: employee.id,
                  employeeName: employee.fullName,
                  date,
                  period: `${addDays(date, -(streak - 1))} → ${date}`,
                  ruleId: 'DIAS-CONSECUTIVOS-6',
                  description: `${streak} dias consecutivos de trabalho; limite geral é 6 dias.`,
                  suggestion: 'Insira pelo menos uma folga de 24h antes de ultrapassar o sexto dia consecutivo.',
                },
                'DIAS-CONSECUTIVOS-6',
              ),
            );
          }
        } else {
          streak = 0;
        }
      }
      if (lastMonthDate && diffDays(lastMonthDate, maxDate) === 0) {
        const nextDate = addDays(maxDate, 1);
        if (!cellMap.has(`${employee.id}|${nextDate}`)) {
          pend('DIAS-CONSECUTIVOS-6');
        }
      }
    }

    // --- Weekly workload, off days, contractual preservation ---
    const weekStarts = new Set(empCells.filter((c) => monthDateSet.has(c.date)).map((c) => isoWeekStart(c.date)));
    for (const ws of weekStarts) {
      const weekDates = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
      const incomplete = weekDates.some((d) => !cellsByDate.has(d));
      const weekCells = weekDates.map((d) => cellsByDate.get(d)).filter((c): c is ScheduleCell => !!c);
      const workedMinutes = weekCells
        .filter((c) => isWorkingCode(c.code))
        .reduce((sum, c) => sum + shiftMinutesForCell(c, shiftById.get(c.shiftId ?? employee.defaultShiftId), employee), 0);
      const offDays = weekCells.filter((c) => isWeeklyRestCode(c.code)).length;
      const workDays = weekCells.filter((c) => isWorkingCode(c.code)).length;
      const phase = resolveRegimeByDate(weekDates[3]); // mid-week reference for mixed-december weeks
      const period = `${ws} → ${weekDates[6]}`;

      if (incomplete) {
        pend('JORNADA-SEMANAL-' + (employee.regime === '6x1' ? '6X1' : employee.regime === '5x2-42' ? '5X2-42' : '5X2-40'));
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              period,
              ruleId: 'SEMANA-INCOMPLETA',
              description: 'Semana parcialmente fora do período avaliado: carga semanal e repousos não podem ser integralmente comprovados.',
              suggestion: 'Inclua o histórico das semanas limítrofes ou valide manualmente a semana de transição.',
            },
            'NORMA-COLETIVA',
            'pendente',
          ),
        );
        continue;
      }

      if (employee.regime !== '12x36') {
        check('JORNADA-CONTRATUAL-INFERIOR');
        check('HORAS-EXTRAS');
        if (workedMinutes > phase.weeklyMinutes) {
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                period,
                ruleId: 'HORAS-EXTRAS',
                description: `Carga semanal de ${formatMinutes(workedMinutes)} excede o limite legal de ${formatMinutes(phase.weeklyMinutes)} (${phase.label}).`,
                suggestion: 'Reduza a jornada ou registre horas extras com adicional/compensação prevista em norma coletiva.',
              },
              'HORAS-EXTRAS',
            ),
          );
        } else if (workedMinutes > employee.contractualMinutes) {
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                period,
                ruleId: 'JORNADA-CONTRATUAL-INFERIOR',
                description: `Carga semanal de ${formatMinutes(workedMinutes)} excede a jornada contratual de ${formatMinutes(employee.contractualMinutes)}.`,
                suggestion: 'Preserve a jornada contratual ou lance as horas como extras conforme o contrato e a norma coletiva.',
              },
              'JORNADA-CONTRATUAL-INFERIOR',
            ),
          );
        }
        check('DESCANSO-SEMANAL-24H');
        const minOff = employee.regime === '6x1' ? 1 : 2;
        if (offDays < minOff) {
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                period,
                ruleId: 'DESCANSO-SEMANAL-24H',
                description: `${offDays} repouso(s) semanal(is); mínimo de ${minOff} para o regime vigente na data.`,
                suggestion: `Conceda ${minOff} folgas de 24h na semana, preferencialmente incluindo domingo.`,
              },
              'DESCANSO-SEMANAL-24H',
            ),
          );
        }
        if (workDays > 6) {
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                period,
                ruleId: 'DIAS-CONSECUTIVOS-6',
                description: `${workDays} dias trabalhados na semana, acima do limite de 6 dias.`,
                suggestion: 'Distribua as horas em no máximo 6 dias e garanta o repouso semanal.',
              },
              'DIAS-CONSECUTIVOS-6',
            ),
          );
        }
        check('JORNADA-SEMANAL-' + (employee.regime === '6x1' ? '6X1' : employee.regime === '5x2-42' ? '5X2-42' : '5X2-40'));
      }
    }

    // --- 12x36 specific checks ---
    if (employee.regime === '12x36') {
      check('ESCALA-12X36-DESCANSO');
      check('MEDIA-MENSAL-12X36');
      check('ESCALA-12X36-AUTORIZACAO');
      const worked = monthWorkedCells.reduce(
        (s, c) => s + shiftMinutesForCell(c, shiftById.get(c.shiftId ?? employee.defaultShiftId), employee),
        0,
      );
      const averageLimit = Math.round((weeklyLimitForDate(maxDate) * monthDateSet.size) / 7);
      if (worked > averageLimit) {
        const excess = worked - averageLimit;
        const hasCollective = !!employee.collectiveAgreement;
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              period: schedule.config.month,
              ruleId: 'MEDIA-MENSAL-12X36',
              description: `${formatMinutes(worked)} em plantões no mês; limite médio proporcional de ${formatMinutes(averageLimit)} (excesso de ${formatMinutes(excess)}).`,
              suggestion: hasCollective
                ? 'Verifique a compensação prevista na norma coletiva informada ou pague as horas excedentes como extras.'
                : 'Sem compensação coletiva comprovada, pague o excesso como horas extras ou informe o instrumento coletivo aplicável.',
            },
            'MEDIA-MENSAL-12X36',
            hasCollective ? 'pendente' : 'violacao',
          ),
        );
        if (hasCollective) pend('MEDIA-MENSAL-12X36');
      }
      if (!employee.shift12x36Authorized) {
        pend('ESCALA-12X36-AUTORIZACAO');
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              period: schedule.config.month,
              ruleId: 'ESCALA-12X36-AUTORIZACAO',
              description: 'Não há comprovação de instrumento contratual ou coletivo autorizador da escala 12x36.',
              suggestion: 'Confirme acordo individual escrito (doméstico) ou convenção/acordo coletivo aplicável antes de considerar a escala regular.',
            },
            'ESCALA-12X36-AUTORIZACAO',
            'pendente',
          ),
        );
      }
    }

    // --- Sunday rotation continuity ---
    const rotation = sundayRotationRule(employee, schedule.config.sector);
    check(rotation.id);
    const sundays = [...empCells]
      .filter((c) => dayOf(c.date) === 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    const firstAvailableSunday = sundays[0]?.date;
    if (firstAvailableSunday && firstAvailableSunday <= minDate && diffDays(firstAvailableSunday, minDate) < rotation.maxWeeks * 7) {
      pend(rotation.id);
      issues.push(
        makeIssue(
          {
            employeeId: employee.id,
            employeeName: employee.fullName,
            period: `${addDays(minDate, -rotation.maxWeeks * 7)} → ${minDate}`,
            ruleId: rotation.id,
            description: `Histórico insuficiente (menos de ${rotation.maxWeeks} semanas anteriores) para comprovar o intervalo de revezamento dominical.`,
            suggestion: 'Importe o histórico de escalas anteriores ou valide manualmente o rodízio de domingos.',
          },
          rotation.id,
          'pendente',
        ),
      );
    }
    let weeksWithoutSundayOff = 0;
    let lastEvaluatedSunday: string | undefined;
    for (const sunday of sundays) {
      const wk = isoWeekStart(sunday.date);
      if (lastEvaluatedSunday && wk !== isoWeekStart(lastEvaluatedSunday)) {
        weeksWithoutSundayOff++;
      } else if (!lastEvaluatedSunday) {
        weeksWithoutSundayOff = 1;
      }
      lastEvaluatedSunday = sunday.date;
      const lookbackStart = addDays(wk, -(rotation.maxWeeks * 7));
      const covered = sundays[0].date <= lookbackStart;
      if (!covered) {
        if (monthDateSet.has(sunday.date)) {
          pend(rotation.id);
          issues.push(
            makeIssue(
              {
                employeeId: employee.id,
                employeeName: employee.fullName,
                date: sunday.date,
                period: `${lookbackStart} → ${sunday.date}`,
                ruleId: rotation.id,
                description: `Revezamento dominical pendente: histórico insuficiente para as ${rotation.maxWeeks} semanas anteriores a ${sunday.date}.`,
                suggestion: 'Forneça o histórico do período ou confirme manualmente o descanso dominical.',
              },
              rotation.id,
              'pendente',
            ),
          );
        }
      } else if (weeksWithoutSundayOff > rotation.maxWeeks && monthDateSet.has(sunday.date)) {
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              date: sunday.date,
              period: `${addDays(wk, -(weeksWithoutSundayOff * 7))} → ${sunday.date}`,
              ruleId: rotation.id,
              description: `${weeksWithoutSundayOff} semanas consecutivas sem folga dominical; máximo aplicável: ${rotation.maxWeeks}.`,
              suggestion: 'Escale folga dominical dentro do intervalo exigido para este colaborador.',
            },
            rotation.id,
          ),
        );
      }
      if (isWeeklyRestCode(sunday.code)) {
        weeksWithoutSundayOff = 0;
      }
    }

    // --- Soft preference: preferred days off ---
    check('PREFERENCIA-FOLGA');
    const offDaysInMonth = monthWorkedCells.filter((c) => isWeeklyRestCode(c.code)).map((c) => dayOf(c.date));
    if (employee.preferredDaysOff.length && offDaysInMonth.length) {
      const matched = offDaysInMonth.filter((d) => employee.preferredDaysOff.includes(d)).length;
      if (matched === 0) {
        issues.push(
          makeIssue(
            {
              employeeId: employee.id,
              employeeName: employee.fullName,
              period: schedule.config.month,
              ruleId: 'PREFERENCIA-FOLGA',
              description: `Nenhuma das folgas do mês coincide com os dias preferenciais (${employee.preferredDaysOff.map((d) => WEEKDAY_SHORT[d]).join(', ')}).`,
              suggestion: 'Ajuste as folgas para atender à preferência individual quando a operação permitir.',
            },
            'PREFERENCIA-FOLGA',
            'atencao',
          ),
        );
      }
    }
    const consecutivePairs = monthWorkedCells.filter((c, idx) => {
      if (idx === 0 || !isWeeklyRestCode(c.code)) return false;
      const prev = monthWorkedCells[idx - 1];
      return diffDays(prev.date, c.date) === 1 && isWeeklyRestCode(prev.code);
    }).length;
    const hasInterleaved = monthWorkedCells.some((c, idx) => {
      if (idx === 0 || !isWeeklyRestCode(c.code)) return false;
      return diffDays(monthWorkedCells[idx - 1].date, c.date) > 1;
    });
    if (schedule.config.consecutiveDaysOff === 'consecutive' && hasInterleaved && offDaysInMonth.length > 1) {
      issues.push(
        makeIssue(
          {
            employeeId: employee.id,
            employeeName: employee.fullName,
            period: schedule.config.month,
            ruleId: 'PREFERENCIA-FOLGA',
            description: 'Preferência operacional por folgas consecutivas não atendida.',
            suggestion: 'Agrupe as duas folgas semanais quando a cobertura permitir.',
          },
          'PREFERENCIA-FOLGA',
          'atencao',
        ),
      );
    }
    if (schedule.config.consecutiveDaysOff === 'interleaved' && consecutivePairs > 0) {
      issues.push(
        makeIssue(
          {
            employeeId: employee.id,
            employeeName: employee.fullName,
            period: schedule.config.month,
            ruleId: 'PREFERENCIA-FOLGA',
            description: 'Preferência operacional por folgas intercaladas não atendida.',
            suggestion: 'Distribua as folgas em dias distintos da semana.',
          },
          'PREFERENCIA-FOLGA',
          'atencao',
        ),
      );
    }
  }

  // --- Coverage per day/shift ---
  check('COBERTURA-MINIMA');
  for (const req of schedule.config.coverage) {
    if (req.minEmployees <= 0) continue;
    for (const date of monthDateSet) {
      if (!schedule.config.shiftIds.includes(req.shiftId) || req.dayOfWeek !== dayOf(date)) continue;
      const provided = schedule.cells.filter(
        (c) =>
          c.date === date &&
          (c.shiftId ?? activeById.get(c.employeeId)?.defaultShiftId) === req.shiftId &&
          WORK_CODES.includes(c.code),
      ).length;
      if (provided < req.minEmployees) {
        issues.push(
          makeIssue(
            {
              date,
              ruleId: 'COBERTURA-MINIMA',
              description: `Cobertura de ${provided}/${req.minEmployees} no turno ${shiftById.get(req.shiftId)?.name ?? req.shiftId}.`,
              suggestion: 'Aloque mais colaboradores neste turno, ajuste a disponibilidade ou revise a demanda mínima.',
            },
            'COBERTURA-MINIMA',
          ),
        );
      }
    }
  }

  // --- Collective agreement note when distribution is non-linear or compensation is used ---
  if (schedule.config.sector !== 'personalizado' && employeeWithAgreement(activeById)) {
    check('NORMA-COLETIVA');
    pend('NORMA-COLETIVA');
    issues.push(
      makeIssue(
        {
          period: schedule.config.month,
          ruleId: 'NORMA-COLETIVA',
          description: 'Aplicação de norma coletiva não foi verificada automaticamente: confira vigência e cláusulas do instrumento informado.',
          suggestion: 'Valide manualmente o ACT/CCT quanto a jornada, compensação, feriados e repousos.',
        },
        'NORMA-COLETIVA',
        'pendente',
      ),
    );
  }

  const status: ValidationSeverity = issues.some((i) => i.severity === 'violacao')
    ? 'violacao'
    : issues.some((i) => i.severity === 'pendente')
      ? 'pendente'
      : issues.some((i) => i.severity === 'atencao')
        ? 'atencao'
        : 'conforme';

  return {
    status,
    issues: dedupeIssues(issues),
    checkedRules: [...checkedRules],
    pendingRules: [...pendingRules],
    evaluatedAt: new Date().toISOString(),
  };
}

function employeeWithAgreement(employees: Map<string, Employee>): boolean {
  for (const e of employees.values()) if (e.collectiveAgreement) return true;
  return false;
}

function dayOf(iso: string): number {
  return new Date(Date.parse(`${iso}T00:00:00Z`)).getUTCDay();
}

function dedupeIssues(issues: Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => {
    if (seen.has(i.id)) return false;
    seen.add(i.id);
    return true;
  });
}
