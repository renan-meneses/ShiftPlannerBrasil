import { CellCode, ValidationSeverity } from '../enums/regime.enum';
import {
  AbsenceRecord,
  CoverageRequirement,
  Employee,
  Schedule,
  ScheduleCell,
  ScheduleConfig,
  Shift,
  ValidationIssue,
} from '../models/domain.models';
import { isRestCode, isWorkingCode, shiftMinutesForCell } from '../policies/schedule-policies';
import { intervalBetweenShifts, resolveRegimeByDate, shiftDurationMinutes, weeklyLimitForDate } from '../rules/regime-resolver';
import { validateSchedule } from '../validators/schedule-validator';
import { addDays, dayOfWeek, diffDays, formatMinutes, isoWeekStart, monthDays } from '../../shared/utils/date.utils';

export interface GenerationInput {
  config: ScheduleConfig;
  employees: Employee[];
  shifts: Shift[];
  absences?: AbsenceRecord[];
  /** Existing schedule to preserve locked cells and minimise changes. */
  previousSchedule?: Schedule;
  historyCells?: ScheduleCell[];
}

export interface GenerationOutput {
  schedule: Schedule;
  validation: ReturnType<typeof validateSchedule>;
  conflicts: ValidationIssue[];
  suggestions: string[];
  iterations: number;
}

interface Assigned {
  code: CellCode;
  shiftId?: string;
  minutes?: number;
  locked?: boolean;
}

interface Feasibility {
  feasible: boolean;
  issues: string[];
  suggestions: string[];
  demandHours: number;
  availableHours: number;
  maxDailyDemand: number;
}

type Grid = Map<string, Map<string, Assigned>>;

const WORK_LIMIT_ATTEMPTS = 4;
const OPTIMIZATION_PASSES = 5;

/** Pure, deterministic constraint-based generator (greedy + limited repair + iterative optimisation). */
export function generateSchedule(input: GenerationInput): GenerationOutput {
  const start = Date.now();
  const { config, shifts, absences = [], previousSchedule, historyCells = [] } = input;
  const employees = input.employees.filter((e) => e.status === 'ativo');
  const dates = monthDays(config.month);
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const employeeById = new Map(employees.map((e) => [e.id, e]));
  const allowedShifts = new Set(config.shiftIds);
  const suggestions: string[] = [];

  const feasibility = assessFeasibility(config, employees, shifts, dates);
  suggestions.push(...feasibility.suggestions);

  // Locked cells from previous schedule are immutable hard constraints.
  const locked = new Map<string, Assigned>();
  if (config.preserveLockedCells && previousSchedule) {
    for (const c of previousSchedule.cells) {
      if (c.locked) locked.set(`${c.employeeId}|${c.date}`, { code: c.code, shiftId: c.shiftId, minutes: c.minutes, locked: true });
    }
    if (locked.size) suggestions.push(`${locked.size} célula(s) bloqueada(s) preservada(s).`);
  }

  const history: Grid = new Map();
  for (const c of historyCells) {
    if (!history.has(c.employeeId)) history.set(c.employeeId, new Map());
    history.get(c.employeeId)!.set(c.date, { code: c.code, shiftId: c.shiftId, minutes: c.minutes });
  }

  // grid[employeeId][date] = Assigned
  const grid = new Map<string, Map<string, Assigned>>();
  for (const e of employees) grid.set(e.id, new Map());

  // Seed locked cells and employee absences/restrictions first.
  for (const [key, value] of locked) {
    const [empId, date] = key.split('|');
    grid.get(empId)?.set(date, value);
  }
  for (const e of employees) {
    const map = grid.get(e.id)!;
    for (const r of e.availability) {
      if (dates.includes(r.date) && !map.has(r.date)) map.set(r.date, { code: 'F' });
    }
    for (const a of absences.filter((x) => x.employeeId === e.id)) {
      const code: CellCode = a.type === 'ferias' ? 'FE' : a.type === 'afastamento' ? 'AF' : a.type === 'folga-previa' ? 'F' : 'A';
      for (const date of dates) {
        if (date >= a.startDate && date <= a.endDate && !map.has(date)) {
          map.set(date, { code });
        }
      }
    }
  }

  // 1. Build rest-day patterns for each employee (hard constraint backbone).
  buildRestPatterns(employees, dates, config, grid, historyCells);

  // 2. 12x36 duty cycle: alternate 12h duty / 36h rest with monthly average cap.
  build12x36Cycles(employees, dates, shiftById, config, grid, history);

  // 3. Greedy coverage assignment per date and shift, ordered by highest deficit.
  const assignedMinutes = new Map<string, number>();
  const assignedWeekend = new Map<string, number>();
  for (const e of employees) {
    assignedMinutes.set(e.id, 0);
    assignedWeekend.set(e.id, 0);
  }
  // Count locked minutes
  for (const e of employees) {
    for (const a of grid.get(e.id)!.values()) {
      if (isWorkingCode(a.code)) assignedMinutes.set(e.id, (assignedMinutes.get(e.id) ?? 0) + (a.minutes ?? 0));
    }
  }

  const requirementsByDate = new Map<string, CoverageRequirement[]>();
  for (const date of dates) {
    requirementsByDate.set(
      date,
      config.coverage.filter(
        (r) => r.minEmployees > 0 && allowedShifts.has(r.shiftId) && r.dayOfWeek === dayOfWeek(date),
      ),
    );
  }

  for (const date of dates) {
    const reqs = requirementsByDate.get(date)!;
    for (const req of [...reqs].sort((a, b) => b.minEmployees - a.minEmployees)) {
      const shift = shiftById.get(req.shiftId);
      if (!shift) continue;
      const duration = shiftDurationMinutes(shift.startMinute, shift.endMinute, shift.breakMinutes);
      let current = countAssigned(grid, date, req.shiftId, employees);
      const needed = Math.max(0, req.minEmployees - current);
      if (needed === 0) continue;

      const candidates = employees
        .filter((e) => canAssign(e, date, { code: 'T', shiftId: shift.id }, grid, history, shiftById, config.sector))
        .sort((a, b) => {
          const scoreA = candidateScore(a, date, shift, duration, assignedMinutes, assignedWeekend, config, grid);
          const scoreB = candidateScore(b, date, shift, duration, assignedMinutes, assignedWeekend, config, grid);
          return scoreA - scoreB;
        });

      for (const emp of candidates.slice(0, needed)) {
        const map = grid.get(emp.id)!;
        const assigned = applyWorkAssignment(emp, date, shift, map.get(date), duration);
        map.set(date, assigned);
        assignedMinutes.set(emp.id, (assignedMinutes.get(emp.id) ?? 0) + (assigned.minutes ?? duration));
        if (dayOfWeek(date) === 0 || dayOfWeek(date) === 6) {
          assignedWeekend.set(emp.id, (assignedWeekend.get(emp.id) ?? 0) + 1);
        }
        current++;
      }
      if (current < req.minEmployees) {
        suggestions.push(
          `Déficit de ${req.minEmployees - current} profissional(is) em ${date} no turno ${shift.name}. Considere ampliar a equipe ou revisar a cobertura mínima.`,
        );
      }
    }
  }

  // 4. Cap 6x1 / contractual weekly minutes with a reduced 6th day (e.g. 5×8h + 1×4h = 44h).
  capWeeklyMinutes(employees, dates, grid, shiftById);

  // 5. Iterative soft-constraint optimisation (deterministic passes with time budget).
  let iterations = 0;
  for (let pass = 0; pass < OPTIMIZATION_PASSES; pass++) {
    if (Date.now() - start > config.maxGenerationMs) break;
    iterations++;
    let improved = false;
    for (const date of dates) {
      const dow = dayOfWeek(date);
      for (let i = 0; i < employees.length; i++) {
        for (let j = i + 1; j < employees.length; j++) {
          const a = employees[i];
          const b = employees[j];
          const cellA = grid.get(a.id)!.get(date);
          const cellB = grid.get(b.id)!.get(date);
          if (cellA?.locked || cellB?.locked) continue;
          if (cellA?.code === 'FE' || cellA?.code === 'AF' || cellA?.code === 'A' ||
              cellB?.code === 'FE' || cellB?.code === 'AF' || cellB?.code === 'A') continue;
          if (cellA?.code === cellB?.code && cellA?.shiftId === cellB?.shiftId) continue;
          // Only swap when shifts are compatible and hard constraints remain satisfiable.
          const nextA: Assigned = cellB ? { ...cellB } : { code: 'F' };
          const nextB: Assigned = cellA ? { ...cellA } : { code: 'F' };
          if (isWorkingCode(nextA.code) && !canAssign(a, date, nextA, grid, history, shiftById, config.sector)) continue;
          if (isWorkingCode(nextB.code) && !canAssign(b, date, nextB, grid, history, shiftById, config.sector)) continue;
          if (!isWorkingCode(nextA.code) && !canRest(a, date, grid, history, shiftById)) continue;
          if (!isWorkingCode(nextB.code) && !canRest(b, date, grid, history, shiftById)) continue;
          const before = softScorePair(a, b, date, cellA, cellB, assignedMinutes, assignedWeekend, dow);
          const after = softScorePair(a, b, date, nextA, nextB, assignedMinutes, assignedWeekend, dow);
          if (after < before - 0.01) {
            grid.get(a.id)!.set(date, nextA);
            grid.get(b.id)!.set(date, nextB);
            improved = true;
          }
        }
      }
    }
    if (!improved) break;
  }

  const cells: ScheduleCell[] = [];
  for (const e of employees) {
    for (const date of dates) {
      const a = grid.get(e.id)!.get(date) ?? { code: 'F' as CellCode };
      cells.push({
        employeeId: e.id,
        date,
        code: a.code,
        shiftId: a.shiftId,
        minutes: a.minutes ?? (isWorkingCode(a.code) ? shiftMinutesForCell({ employeeId: e.id, date, code: a.code, shiftId: a.shiftId }, shiftById.get(a.shiftId ?? e.defaultShiftId), e) : 0),
        locked: a.locked,
      });
    }
  }

  let schedule: Schedule = {
    id: previousSchedule?.id ?? `esc-${config.month}-${Date.now()}`,
    config,
    cells,
    generatedAt: new Date().toISOString(),
    status: 'viavel',
  };

  let validation = validateSchedule({ schedule, employees, shifts, absences, historyCells });
  const violationIssues = validation.issues.filter((i) => i.severity === 'violacao');

  // 6. Limited backtracking / repair of violation cells with time budget.
  if (violationIssues.length && Date.now() - start < config.maxGenerationMs) {
    for (let attempt = 0; attempt < WORK_LIMIT_ATTEMPTS; attempt++) {
      const repairable = validation.issues.find((i) => i.severity === 'violacao' && i.employeeId && i.date);
      if (!repairable) break;
      const emp = employeeById.get(repairable.employeeId!);
      if (!emp) break;
      const map = grid.get(emp.id)!;
      const current = map.get(repairable.date!);
      if (current?.locked) break;
      const original = { ...(current ?? { code: 'F' as CellCode }) };
      const trial: Assigned = current && isWorkingCode(current.code) ? { code: 'F' } : { code: 'T', shiftId: emp.defaultShiftId };
      map.set(repairable.date!, trial);
      const trialCells = toCells(employees, dates, grid, shiftById);
      const trialValidation = validateSchedule({
        schedule: { ...schedule, cells: trialCells },
        employees,
        shifts,
        absences,
        historyCells,
      });
      const trialViolations = trialValidation.issues.filter((i) => i.severity === 'violacao').length;
      if (trialViolations < violationIssues.length) {
        schedule = { ...schedule, cells: trialCells };
        validation = trialValidation;
        iterations++;
      } else {
        map.set(repairable.date!, original);
      }
    }
  }

  const finalViolations = validation.issues.filter((i) => i.severity === 'violacao');
  const conflicts = [...finalViolations, ...validation.issues.filter((i) => i.severity === 'pendente')];
  schedule.status = !feasibility.feasible || finalViolations.length > 0
    ? 'inviavel'
    : conflicts.length > 0
      ? 'parcial'
      : 'viavel';
  schedule.message = schedule.status === 'viavel'
    ? 'Escala gerada sem violações identificadas nas regras verificadas. Pendências e normas coletivas devem ser revisadas quando indicadas.'
    : `Foram identificadas ${finalViolations.length} violação(ões) e ${conflicts.length - finalViolations.length} pendência(s). Esta escala NÃO é apresentada como conforme.`;

  if (validation.status === 'violacao') {
    suggestions.unshift('Não foi possível gerar uma escala integralmente válida com os dados atuais. Revise os conflitos listados antes de publicar.');
  }
  if (validation.status === 'pendente') {
    suggestions.push('Validações pendentes indicam ausência de histórico ou necessidade de conferência de norma coletiva.');
  }

  return { schedule, validation, conflicts, suggestions, iterations };
}

function buildRestPatterns(
  employees: Employee[],
  dates: string[],
  config: ScheduleConfig,
  grid: Map<string, Map<string, Assigned>>,
  historyCells: ScheduleCell[],
): void {
  const historyByEmp = new Map<string, Set<string>>();
  for (const c of historyCells) {
    if (isRestCode(c.code)) {
      if (!historyByEmp.has(c.employeeId)) historyByEmp.set(c.employeeId, new Set());
      historyByEmp.get(c.employeeId)!.add(c.date);
    }
  }

  employees.forEach((emp, empIdx) => {
    if (emp.regime === '12x36') return;
    const map = grid.get(emp.id)!;
    const weeks = new Set(dates.map((d) => isoWeekStart(d)));
    const weekList = [...weeks].sort();
    const minOff = emp.regime === '6x1' ? 1 : 2;
    const office = config.sector === 'ti-escritorio';
    const consecutive = config.consecutiveDaysOff === 'consecutive';

    weekList.forEach((ws, weekIdx) => {
      const weekDates = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
      const inMonth = weekDates.filter((d) => dates.includes(d));
      if (!inMonth.length) return;

      // Determine Sunday off cadence per employee to satisfy rotation rules.
      const cadence = emp.sexo === 'F' ? 2 : needsCommerceRule(config.sector) ? 3 : 4;
      const sundayOff = (empIdx + weekIdx) % cadence === 0;

      const restDays: number[] = [];
      if (office) {
        restDays.push(6); // Saturday
        if (minOff === 2) restDays.push(0); // Sunday
      } else if (consecutive && minOff === 2) {
        const start = sundayOff ? 0 : (6 - ((empIdx + weekIdx) % 6));
        restDays.push(start, (start + 1) % 7);
        if (start === 6) restDays.push(0); // Sunday counts if pair is Sat/Sun
      } else if (minOff === 2) {
        // Two off days, including Sunday on the employee's rotation cadence.
        if (sundayOff) {
          const partner = office ? 6 : (1 + ((empIdx + weekIdx) % 5)); // Mon..Fri
          restDays.push(0, partner);
        } else {
          const first = (1 + ((empIdx + weekIdx * 2) % 5));
          const second = (first + 1 + ((empIdx + weekIdx) % 3)) % 6 + 1;
          restDays.push(first, second === first ? (first % 6) + 1 : second);
        }
      } else {
        restDays.push(sundayOff ? 0 : (1 + ((empIdx + weekIdx) % 6)));
      }

      // Respect individual preferred days off when possible.
      const unique = [...new Set(restDays)].slice(0, minOff === 2 ? 2 : 1);
      if (emp.preferredDaysOff.length && !office) {
        const preferred = emp.preferredDaysOff.find((d) => !unique.includes(d));
        if (preferred !== undefined && unique.length >= minOff) unique[unique.length - 1] = preferred;
      }

      for (const d of inMonth) {
        const dow = dayOfWeek(d);
        if (unique.includes(dow) && !map.has(d)) {
          map.set(d, { code: dow === 0 ? 'FD' : 'F' });
        }
      }
    });

    // Avoid 7 consecutive work days at month boundaries when history exists.
    let streak = 0;
    for (const d of dates) {
      const a = map.get(d);
      if (a && isWorkingCode(a.code)) streak++;
      else streak = 0;
      if (streak >= 6 && !a) map.set(d, { code: 'F' });
    }
  });
}

function build12x36Cycles(
  employees: Employee[],
  dates: string[],
  shiftById: Map<string, Shift>,
  config: ScheduleConfig,
  grid: Grid,
  history: Grid,
): void {
  const plantaoShift = [...shiftById.values()].find((s) => s.id === 'plantao-12x36')
    ?? [...shiftById.values()].find((s) => shiftDurationMinutes(s.startMinute, s.endMinute, s.breakMinutes) >= 12 * 60);
  const shiftId = plantaoShift?.id ?? config.shiftIds[0];
  const dutyMinutes = plantaoShift
    ? shiftDurationMinutes(plantaoShift.startMinute, plantaoShift.endMinute, plantaoShift.breakMinutes)
    : 12 * 60;
  const monthlyLimit = Math.round((weeklyLimitForDate(dates[dates.length - 1]) * dates.length) / 7);
  const maxDuties = Math.floor(monthlyLimit / Math.max(1, dutyMinutes));

  employees.forEach((emp) => {
    if (emp.regime !== '12x36') return;
    const map = grid.get(emp.id)!;
    // The alternation continues from the anchor or the last recorded duty, never restarting on day 1.
    const lastDuty = [...(history.get(emp.id) ?? [])].filter(([, a]) => a.code === 'P').map(([d]) => d).sort().at(-1);
    const anchor = emp.cycleAnchorDate ?? lastDuty ?? dates[0];
    let duties = 0;
    for (const d of dates) {
      if (map.has(d)) continue;
      const parity = diffDays(anchor, d) % 2 === 0;
      if (parity && duties < maxDuties) {
        map.set(d, { code: 'P', shiftId, minutes: 12 * 60 });
        duties++;
      } else {
        map.set(d, { code: 'F' });
      }
    }
  });
}

function canAssign(
  emp: Employee,
  date: string,
  proposed: Assigned,
  grid: Grid,
  history: Grid,
  shiftById: Map<string, Shift>,
  sector: ScheduleConfig['sector'],
): boolean {
  if (proposed.locked) return false;
  if (!isWorkingCode(proposed.code)) return true;
  const assignedOn = (d: string): Assigned | undefined => grid.get(emp.id)!.get(d) ?? history.get(emp.id)?.get(d);
  const worksOn = (d: string): boolean => isWorkingCode(assignedOn(d)?.code ?? 'F');
  const shift = shiftById.get(proposed.shiftId ?? emp.defaultShiftId);
  if (!shift) return false;
  // 12x36 staff only work their own duty shift: extra shifts break the 36h rest and the monthly average.
  if (emp.regime === '12x36' && shift.id !== emp.defaultShiftId) return false;
  const startMinute = shift.startMinute;
  const endMinute = shift.endMinute;
  const duration = shiftDurationMinutes(startMinute, endMinute, shift.breakMinutes);

  // Availability & absences
  if (emp.availability.some((r) => r.date === date)) return false;

  // Interday rest with neighbours (11h, or 36h for plantão).
  const neighbours = [addDays(date, -1), addDays(date, 1)];
  const proposedEndMinute = endMinute <= startMinute ? endMinute + 1440 : endMinute;
  for (const n of neighbours) {
    const nAssigned = assignedOn(n);
    if (!nAssigned || !isWorkingCode(nAssigned.code)) continue;
    const nShift = shiftById.get(nAssigned.shiftId ?? emp.defaultShiftId);
    if (!nShift) continue;
    const nEndMinute = nShift.endMinute <= nShift.startMinute ? nShift.endMinute + 1440 : nShift.endMinute;
    let gap: number;
    if (n < date) {
      gap = intervalBetweenShifts(n, nEndMinute, date, startMinute);
    } else {
      gap = intervalBetweenShifts(date, proposedEndMinute, n, nShift.startMinute);
    }
    const minRest = emp.regime === '12x36' || proposed.code === 'P' || nAssigned.code === 'P' ? 36 * 60 : 11 * 60;
    if (gap < minRest) return false;
  }

  if (emp.regime !== '12x36' && proposed.code !== 'P') {
    const previous = nearestWork(emp, date, -1, grid, history);
    const next = nearestWork(emp, date, 1, grid, history);
    const current = { date, assigned: proposed };
    if (previous && !hasRestBetween(emp, previous, current, shiftById)) return false;
    if (next && !hasRestBetween(emp, current, next, shiftById)) return false;
  }

  // Max 6 consecutive work days, including the previous months.
  let streak = 1;
  for (const step of [-1, 1]) {
    for (let d = addDays(date, step); streak <= 6 && worksOn(d); d = addDays(d, step)) streak++;
  }
  if (emp.regime !== '12x36' && streak > 6) return false;

  // Daily limit
  if (emp.regime !== '12x36') {
    const maxDaily = emp.regime === '6x1' ? 8 * 60 : resolveRegimeByDate(date).maxDailyMinutes;
    if (duration > maxDaily) return false;
  }

  // Weekly limit & contractual preservation
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(isoWeekStart(date), i));
  let weekMinutes = duration;
  let workDays = 1;
  for (const wd of weekDates) {
    if (wd === date) continue;
    const a = assignedOn(wd);
    if (a && isWorkingCode(a.code)) {
      weekMinutes += a.minutes ?? shiftMinutesForCell({ employeeId: emp.id, date: wd, code: a.code, shiftId: a.shiftId }, shiftById.get(a.shiftId ?? emp.defaultShiftId), emp);
      workDays++;
    }
  }
  const weeklyLimit = Math.min(resolveRegimeByDate(date).weeklyMinutes, emp.contractualMinutes);
  if (weekMinutes > weeklyLimit) return false;
  if (emp.regime !== '12x36' && workDays > 6) return false;

  // Sunday rotation: at least one Sunday off within every cadence window.
  if (dayOfWeek(date) === 0 && emp.regime !== '12x36') {
    const cadence = emp.sexo === 'F' ? 2 : needsCommerceRule(sector) ? 3 : 4;
    let workedSundays = 1;
    for (const step of [-7, 7]) {
      for (let d = addDays(date, step); workedSundays < cadence && worksOn(d); d = addDays(d, step)) workedSundays++;
    }
    if (workedSundays >= cadence) return false;
  }

  return true;
}

interface WorkedDay {
  date: string;
  assigned: Assigned;
}

/** Nearest worked day within a week; a longer break already contains every weekly rest. */
function nearestWork(emp: Employee, date: string, step: 1 | -1, grid: Grid, history: Grid): WorkedDay | undefined {
  for (let i = 1; i <= 7; i++) {
    const day = addDays(date, step * i);
    const assigned = grid.get(emp.id)!.get(day) ?? history.get(emp.id)?.get(day);
    if (assigned && isWorkingCode(assigned.code)) return { date: day, assigned };
  }
  return undefined;
}

/** Each rest day adds 24h to the 11h interval between the surrounding shifts. */
function hasRestBetween(emp: Employee, from: WorkedDay, to: WorkedDay, shiftById: Map<string, Shift>): boolean {
  const fromShift = shiftById.get(from.assigned.shiftId ?? emp.defaultShiftId);
  const toShift = shiftById.get(to.assigned.shiftId ?? emp.defaultShiftId);
  if (!fromShift || !toShift) return true;
  const days = diffDays(from.date, to.date);
  if (days > 7) return true;
  const end = fromShift.endMinute <= fromShift.startMinute ? fromShift.endMinute + 1440 : fromShift.endMinute;
  return days * 1440 + toShift.startMinute - end >= ((days - 1) * 24 + 11) * 60;
}

/** Turning a worked day into rest joins the neighbouring intervals, which must still be long enough. */
function canRest(emp: Employee, date: string, grid: Grid, history: Grid, shiftById: Map<string, Shift>): boolean {
  if (emp.regime === '12x36') return true;
  const previous = nearestWork(emp, date, -1, grid, history);
  const next = nearestWork(emp, date, 1, grid, history);
  return !previous || !next || hasRestBetween(emp, previous, next, shiftById);
}

function needsCommerceRule(sector: ScheduleConfig['sector']): boolean {
  return sector === 'comercio-varejo' || sector === 'shopping' || sector === 'supermercados';
}

function applyWorkAssignment(
  emp: Employee,
  date: string,
  shift: Shift,
  existing: Assigned | undefined,
  duration: number,
): Assigned {
  if (existing?.locked) return existing;
  return {
    code: emp.regime === '12x36' || shift.id === 'plantao-12x36' ? 'P' : 'T',
    shiftId: shift.id,
    minutes: duration,
  };
}

function candidateScore(
  emp: Employee,
  date: string,
  shift: Shift,
  duration: number,
  assignedMinutes: Map<string, number>,
  assignedWeekend: Map<string, number>,
  config: ScheduleConfig,
  grid: Map<string, Map<string, Assigned>>,
): number {
  let score = 0;
  score += (assignedMinutes.get(emp.id) ?? 0) / 60; // hours balance
  score += (assignedWeekend.get(emp.id) ?? 0) * 2;
  if (emp.defaultShiftId !== shift.id) score += 15; // prefer native shift
  if (isRestCode(grid.get(emp.id)?.get(date)?.code ?? 'T') &&
      emp.preferredDaysOff.includes(dayOfWeek(date))) score -= 5;
  if (config.consecutiveDaysOff === 'interleaved' && dayOfWeek(date) === 0 && emp.sexo === 'F') score -= 3;
  return score;
}

function softScorePair(
  a: Employee,
  b: Employee,
  date: string,
  cellA: Assigned | undefined,
  cellB: Assigned | undefined,
  assignedMinutes: Map<string, number>,
  assignedWeekend: Map<string, number>,
  dow: number,
): number {
  const durA = cellA?.minutes ?? 0;
  const durB = cellB?.minutes ?? 0;
  const minutesA = (assignedMinutes.get(a.id) ?? 0) - durA + durB;
  const minutesB = (assignedMinutes.get(b.id) ?? 0) - durB + durA;
  const mean = (minutesA + minutesB) / 2;
  let score = Math.abs(minutesA - mean) + Math.abs(minutesB - mean);
  score /= 60;
  if (dow === 0 || dow === 6) {
    const wa = (assignedWeekend.get(a.id) ?? 0) + (isWorkingCode(cellB?.code ?? 'F') ? 1 : 0) - (isWorkingCode(cellA?.code ?? 'F') ? 1 : 0);
    const wb = (assignedWeekend.get(b.id) ?? 0) + (isWorkingCode(cellA?.code ?? 'F') ? 1 : 0) - (isWorkingCode(cellB?.code ?? 'F') ? 1 : 0);
    score += (Math.abs(wa - wb)) * 1.5;
  }
  if (cellB && isWorkingCode(cellB.code) && a.preferredDaysOff.includes(dow)) score += 3;
  if (cellA && isWorkingCode(cellA.code) && b.preferredDaysOff.includes(dow)) score += 3;
  return score;
}

function capWeeklyMinutes(
  employees: Employee[],
  dates: string[],
  grid: Map<string, Map<string, Assigned>>,
  shiftById: Map<string, Shift>,
): void {
  for (const emp of employees) {
    if (emp.regime === '12x36' || emp.regime === 'personalizado') continue;
    const map = grid.get(emp.id)!;
    const weeks = new Set(dates.map((d) => isoWeekStart(d)));
    for (const ws of weeks) {
      const weekDates = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).filter((d) => dates.includes(d));
      const limit = Math.min(resolveRegimeByDate(weekDates[Math.floor(weekDates.length / 2)]).weeklyMinutes, emp.contractualMinutes);
      const workCells = weekDates
        .map((d) => ({ date: d, a: map.get(d) }))
        .filter((x): x is { date: string; a: Assigned } => !!x.a && isWorkingCode(x.a.code) && !x.a.locked);
      const total = workCells.reduce((s, x) => s + (x.a.minutes ?? shiftMinutesForCell({ employeeId: emp.id, date: x.date, code: x.a.code, shiftId: x.a.shiftId }, shiftById.get(x.a.shiftId ?? emp.defaultShiftId), emp)), 0);
      if (total <= limit) continue;
      let excess = total - limit;
      for (const x of workCells.slice().reverse()) {
        if (excess <= 0) break;
        const current = x.a.minutes ?? 480;
        const reduced = Math.max(0, current - excess);
        excess -= current - reduced;
        x.a.minutes = reduced;
        if (reduced === 0) x.a.code = 'F';
      }
    }
  }
}

function countAssigned(
  grid: Map<string, Map<string, Assigned>>,
  date: string,
  shiftId: string,
  employees: Employee[],
): number {
  return employees.filter((e) => {
    const a = grid.get(e.id)?.get(date);
    return a && isWorkingCode(a.code) && (a.shiftId ?? e.defaultShiftId) === shiftId;
  }).length;
}

function toCells(
  employees: Employee[],
  dates: string[],
  grid: Map<string, Map<string, Assigned>>,
  shiftById: Map<string, Shift>,
): ScheduleCell[] {
  const cells: ScheduleCell[] = [];
  for (const e of employees) {
    for (const date of dates) {
      const a = grid.get(e.id)!.get(date) ?? { code: 'F' as CellCode };
      cells.push({
        employeeId: e.id,
        date,
        code: a.code,
        shiftId: a.shiftId,
        minutes: a.minutes ?? (isWorkingCode(a.code) ? shiftMinutesForCell({ employeeId: e.id, date, code: a.code, shiftId: a.shiftId }, shiftById.get(a.shiftId ?? e.defaultShiftId), e) : 0),
        locked: a.locked,
      });
    }
  }
  return cells;
}

export function assessFeasibility(
  config: ScheduleConfig,
  employees: Employee[],
  shifts: Shift[],
  dates: string[],
): Feasibility {
  const issues: string[] = [];
  const suggestions: string[] = [];
  if (!employees.length) {
    issues.push('Nenhum funcionário ativo cadastrado.');
    suggestions.push('Cadastre funcionários ativos ou carregue os dados de demonstração.');
  }
  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const maxDailyDemand = dates.reduce((max, d) => {
    const dayDow = dayOfWeek(d);
    const sum = config.coverage
      .filter((r) => config.shiftIds.includes(r.shiftId) && r.dayOfWeek === dayDow)
      .reduce((s, r) => s + (shifts.find((x) => x.id === r.shiftId)?.operatingDays.includes(dayDow) !== false ? r.minEmployees : 0), 0);
    return Math.max(max, sum);
  }, 0);
  if (employees.length > 0 && maxDailyDemand > employees.length) {
    issues.push(`Demanda máxima diária de ${maxDailyDemand} profissionais supera a equipe de ${employees.length}.`);
    suggestions.push(`Contrate pelo menos ${maxDailyDemand - employees.length} profissional(is) ou reduza a cobertura mínima.`);
  }
  const demandMinutes = dates.reduce((sum, d) => {
    const dow = dayOfWeek(d);
    return sum + config.coverage
      .filter((r) => config.shiftIds.includes(r.shiftId) && r.dayOfWeek === dow && shiftById.get(r.shiftId)?.operatingDays.includes(dow) !== false)
      .reduce((s, r) => {
        const sh = shiftById.get(r.shiftId);
        return s + r.minEmployees * (sh ? shiftDurationMinutes(sh.startMinute, sh.endMinute, sh.breakMinutes) : 480);
      }, 0);
  }, 0);
  const availableMinutes = employees.reduce((s, e) => s + e.contractualMinutes * (dates.length / 7), 0);
  if (availableMinutes + 1 < demandMinutes) {
    issues.push(`Horas demandadas (${formatMinutes(demandMinutes)}) excedem a capacidade contratual (${formatMinutes(availableMinutes)}).`);
    suggestions.push('Reorganize a distribuição de turnos, reduza a demanda ou aumente o quadro.');
  }
  return {
    feasible: issues.length === 0,
    issues,
    suggestions,
    demandHours: Math.round(demandMinutes / 60),
    availableHours: Math.round(availableMinutes / 60),
    maxDailyDemand,
  };
}

export function statusRank(status: ValidationSeverity): number {
  return { conforme: 0, atencao: 1, pendente: 2, violacao: 3 }[status];
}
