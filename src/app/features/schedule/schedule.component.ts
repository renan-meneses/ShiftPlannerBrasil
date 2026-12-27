import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CellCode, CELL_LABELS, REGIME_LABELS, RegimeTipo, SECTOR_LABELS, SectorPreset, ValidationSeverity } from '../../domain/enums/regime.enum';
import { ScheduleCell } from '../../domain/models/domain.models';
import { SECTOR_PRESETS } from '../../domain/policies/sector-presets';
import { computeDayCoverage } from '../../domain/algorithms/schedule-metrics';
import { AppStateService } from '../../core/services/app-state.service';
import { ScheduleGeneratorService } from '../../core/services/schedule-generator.service';
import { ExportService } from '../../core/services/export.service';
import { CalendarService } from '../../core/services/calendar.service';
import { IconComponent } from '../../shared/components/icon.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { formatMinutes, MONTH_NAMES, shiftMonth } from '../../shared/utils/date.utils';

interface ConflictIndex {
  [cellKey: string]: ValidationSeverity;
}

const CODES: CellCode[] = ['T', 'F', 'FD', 'P', 'FE', 'AF', 'A', 'HE'];
const SEVERITY_MARK: Record<ValidationSeverity, string> = {
  conforme: '',
  atencao: '!',
  pendente: '?',
  violacao: '✕',
};

@Component({
  selector: 'app-schedule',
  standalone: true,
  imports: [IconComponent, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Gerador de Escalas</h1>
          <p class="text-sm muted mt-1">Geração determinística com restrições obrigatórias, edição manual e revalidação imediata.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-primary" (click)="generate()"><app-icon name="sparkles" [size]="16" /> Gerar / Regerar</button>
          <button type="button" class="btn" (click)="state.undo()" [disabled]="!state.undoStack().length" aria-label="Desfazer"><app-icon name="undo" [size]="16" /> Desfazer</button>
          <button type="button" class="btn" (click)="state.redo()" [disabled]="!state.redoStack().length" aria-label="Refazer"><app-icon name="redo" [size]="16" /> Refazer</button>
        </div>
      </div>

      <!-- Controls -->
      <div class="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.5fr_repeat(4,minmax(0,1fr))] gap-3 items-end">
        <div>
          <label class="label" for="month">Mês</label>
          <div class="flex gap-1">
            <button type="button" class="btn !px-2" (click)="changeMonth(-1)" aria-label="Mês anterior"><app-icon name="chevronLeft" [size]="16" /></button>
            <input id="month" type="month" class="input min-w-0" [value]="config().month" (change)="setMonth($any($event.target).value)" />
            <button type="button" class="btn !px-2" (click)="changeMonth(1)" aria-label="Próximo mês"><app-icon name="chevronRight" [size]="16" /></button>
          </div>
        </div>
        <div>
          <label class="label" for="regime">Regime</label>
          <select id="regime" class="input" [value]="config().regime" (change)="setRegime($any($event.target).value)">
            @for (r of regimes; track r) { <option [value]="r" [selected]="r === config().regime">{{ regimeLabel(r) }}</option> }
          </select>
        </div>
        <div>
          <label class="label" for="sector">Preset do setor</label>
          <select id="sector" class="input" [value]="config().sector" (change)="applySector($any($event.target).value)">
            @for (s of sectors; track s) { <option [value]="s" [selected]="s === config().sector">{{ sectorLabel(s) }}</option> }
          </select>
        </div>
        <div>
          <label class="label" for="offPref">Folgas</label>
          <select id="offPref" class="input" [value]="config().consecutiveDaysOff" (change)="setOffPreference($any($event.target).value)">
            <option value="consecutive">Consecutivas</option><option value="interleaved">Intercaladas</option><option value="any">Qualquer</option>
          </select>
        </div>
        <div>
          <label class="label" for="scenario">Cenário</label>
          <select id="scenario" class="input" [value]="config().scenarioKind" (change)="setScenario($any($event.target).value)">
            <option value="vigente">Vigente</option><option value="historico">Histórico</option><option value="comparativo">Comparativo</option>
          </select>
        </div>
      </div>

      @if (isTransition()) {
        <div role="note" class="card p-3 border-indigo-300 bg-indigo-50 dark:bg-indigo-950 text-sm text-indigo-900 dark:text-indigo-200">
          <strong>Mês de mudança de vigência:</strong> a fase legal altera-se durante {{ monthLabel() }}. As regras semanais são avaliadas conforme a data de cada semana.
        </div>
      }

      <!-- Coverage config -->
      <details class="card p-4">
        <summary class="cursor-pointer font-semibold text-sm">Cobertura mínima por dia e turno</summary>
        <div class="mt-3 flex flex-wrap gap-3 items-end">
          <div>
            <label class="label" for="covShift">Turno</label>
            <select id="covShift" class="input !w-56" [value]="selectedCoverageShift()" (change)="selectedCoverageShift.set($any($event.target).value)">
              @for (s of state.shifts(); track s.id) { <option [value]="s.id" [selected]="s.id === selectedCoverageShift()">{{ s.name }}</option> }
            </select>
          </div>
          <div>
            <label class="label" for="covDay">Dia da semana</label>
            <select id="covDay" class="input !w-40" [value]="selectedCoverageDay()" (change)="selectedCoverageDay.set($any($event.target).value)">
              @for (d of weekdays; track d) { <option [value]="d" [selected]="d === +selectedCoverageDay()">{{ WEEKDAY_SHORT[d] }}</option> }
            </select>
          </div>
          <div>
            <label class="label" for="covMin">Mínimo</label>
            <input id="covMin" type="number" min="0" max="50" class="input !w-24" [value]="coverageValue()" (input)="setCoverageValue($any($event.target).value)" />
          </div>
          <span class="text-xs muted pb-2">A cobertura é respeitada como restrição obrigatória na geração.</span>
        </div>
      </details>

      @if (schedule()) {
        <!-- Validation summary -->
        <div class="card p-4 flex flex-wrap items-center gap-3">
          <span class="text-sm font-semibold">Status:</span>
          <app-status-badge [status]="validation()!.status" />
          <span class="text-xs muted">{{ statusHint() }}</span>
          <div class="ml-auto flex flex-wrap gap-2 text-xs">
            <span class="badge text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950">✕ {{ severityCount('violacao') }} violações</span>
            <span class="badge text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-950">? {{ severityCount('pendente') }} pendentes</span>
            <span class="badge text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950">! {{ severityCount('atencao') }} atenções</span>
          </div>
        </div>

        @if (lastGeneration()?.suggestions?.length) {
          <div class="card p-4 text-sm">
            <div class="font-semibold mb-2">Sugestões do motor</div>
            <ul class="list-disc ml-5 space-y-1 muted">
              @for (s of lastGeneration()!.suggestions; track s) { <li>{{ s }}</li> }
            </ul>
          </div>
        }

        <!-- Toolbar -->
        <div class="card p-3 flex flex-wrap items-center gap-2 text-sm">
          <span class="font-semibold">Editar célula(s):</span>
          @for (c of codes; track c) {
            <button type="button" class="btn !py-1 !px-2 text-xs" [class.btn-primary]="selectedCode() === c" (click)="selectedCode.set(c)" [attr.aria-label]="'Selecionar código ' + c + ' ' + cellLabel(c)">
              {{ c }} <span class="hidden sm:inline" [class.muted]="selectedCode() !== c">{{ cellLabel(c) }}</span>
            </button>
          }
          <button type="button" class="btn !py-1 !px-2 text-xs" (click)="applyCode()" [disabled]="!selectedKeys().size">Aplicar a {{ selectedKeys().size }} célula(s)</button>
          <button type="button" class="btn !py-1 !px-2 text-xs" (click)="swapSelected()" [disabled]="selectedKeys().size !== 2">Trocar turnos (2 células)</button>
          <button type="button" class="btn !py-1 !px-2 text-xs" (click)="lockSelected(true)" [disabled]="!selectedKeys().size" aria-label="Bloquear células selecionadas"><app-icon name="lock" [size]="13" /> Bloquear</button>
          <button type="button" class="btn !py-1 !px-2 text-xs" (click)="lockSelected(false)" [disabled]="!selectedKeys().size" aria-label="Desbloquear células selecionadas"><app-icon name="unlock" [size]="13" /> Desbloquear</button>
          <button type="button" class="btn !py-1 !px-2 text-xs" (click)="clearSelection()" [disabled]="!selectedKeys().size">Limpar seleção</button>
          <span class="muted text-xs ml-auto">Clique ou toque para marcar e desmarcar células · Cadeado bloqueia edição automática</span>
        </div>

        <!-- Filters -->
        <div class="card p-3 flex flex-wrap gap-3">
          <input class="input !w-64" placeholder="Filtrar funcionário" [value]="employeeFilter()" (input)="employeeFilter.set($any($event.target).value)" aria-label="Filtrar funcionário" />
          <select class="input !w-48" [value]="departmentFilter()" (change)="departmentFilter.set($any($event.target).value)" aria-label="Filtrar departamento">
            <option value="">Todos departamentos</option>
            @for (d of departments(); track d) { <option [value]="d">{{ d }}</option> }
          </select>
          <select class="input !w-48" [value]="shiftFilter()" (change)="shiftFilter.set($any($event.target).value)" aria-label="Filtrar turno">
            <option value="">Todos turnos</option>
            @for (s of state.shifts(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }
          </select>
          <label class="flex items-center gap-2 text-xs ml-auto"><input type="checkbox" [checked]="showOnlyIssues()" (change)="showOnlyIssues.set($any($event.target).checked)" /> Somente com conflitos</label>
        </div>

        <!-- Grid -->
        <div class="card grid-scroll">
          <table class="text-xs border-collapse w-max min-w-full">
            <thead>
              <tr>
                <th class="px-3 py-2 text-left min-w-[190px] border-b border-r border-slate-200 dark:border-slate-700">Funcionário</th>
                @for (d of dates(); track d) {
                  <th class="px-1 py-1.5 text-center min-w-[44px] border-b border-slate-200 dark:border-slate-700"
                      [class.bg-slate-100]="isWeekend(d) || isHoliday(d)"
                      [class.dark:bg-slate-800]="isWeekend(d) || isHoliday(d)"
                      [attr.title]="holidayName(d)">
                    <div class="font-semibold">{{ d.slice(8) }}</div>
                    <div class="text-[10px] muted">{{ shortWeekday(d) }}</div>
                    @if (holidayName(d)) { <div class="text-[10px] text-red-600" [attr.aria-label]="'Feriado: ' + holidayName(d)">Feriado</div> }
                    <div class="text-[10px] mt-0.5" [class.text-emerald-600]="coverage()[d].coveragePercent >= 100" [class.text-red-600]="coverage()[d].coveragePercent < 100">
                      {{ coverage()[d].provided }}/{{ coverage()[d].required }}
                    </div>
                  </th>
                }
                <th class="px-3 py-2 text-right border-b border-l border-slate-200 dark:border-slate-700">Horas</th>
                <th class="px-2 py-2 text-center border-b border-slate-200 dark:border-slate-700">Folgas</th>
              </tr>
            </thead>
            <tbody>
              @for (emp of visibleEmployees(); track emp.id) {
                <tr class="border-b border-slate-100 dark:border-slate-800">
                  <th class="px-3 py-2 text-left font-medium border-r border-slate-200 dark:border-slate-700 whitespace-nowrap">
                    {{ emp.fullName }}
                    <div class="text-[10px] muted font-normal">{{ emp.department }} · {{ shiftName(emp.defaultShiftId) }}</div>
                  </th>
                  @for (d of dates(); track d) {
                    @if (cellFor(emp.id, d); as cell) {
                      <td
                        class="p-0.5 text-center border-r border-slate-100 dark:border-slate-800 align-middle"
                        [class.bg-slate-50]="isWeekend(d) || isHoliday(d)"
                        [class.dark:bg-slate-800/50]="isWeekend(d) || isHoliday(d)"
                      >
                        <button
                          type="button"
                          class="w-full h-9 rounded text-[11px] font-bold relative flex items-center justify-center gap-0.5 border transition-all"
                          [class]="cellClasses(cell, conflictAt(emp.id, d))"
                          [class.ring-2]="selectedKeys().has(emp.id + '|' + d)"
                          [class.ring-indigo-500]="selectedKeys().has(emp.id + '|' + d)"
                          (click)="toggleCell(emp.id, d)"
                          [attr.aria-pressed]="selectedKeys().has(emp.id + '|' + d)"
                          [attr.aria-label]="cellLabel(cell.code) + ' em ' + d + ' para ' + emp.fullName + (conflictAt(emp.id, d) ? ', com ' + conflictAt(emp.id, d) : '') + (cell.locked ? ', bloqueada' : '')"
                          [attr.title]="cellTitle(cell, conflictAt(emp.id, d))"
                        >
                          <span>{{ cell.code }}</span>
                          @if (conflictAt(emp.id, d); as sev) { <span class="text-[10px]" aria-hidden="true">{{ severityMark(sev) }}</span> }
                          @if (cell.locked) { <app-icon name="lock" [size]="10" /> }
                        </button>
                      </td>
                    }
                  }
                  <td class="px-3 py-2 text-right border-l border-slate-200 dark:border-slate-700 font-semibold">{{ hoursFor(emp.id) }}</td>
                  <td class="px-2 py-2 text-center">{{ offDaysFor(emp.id) }}</td>
                </tr>
              } @empty {
                <tr><td [attr.colspan]="dates().length + 3" class="px-4 py-10 text-center muted">Nenhum funcionário corresponde aos filtros.</td></tr>
              }
            </tbody>
          </table>
        </div>

        <!-- Legend -->
        <div class="card p-3 flex flex-wrap gap-2 text-xs">
          @for (c of codes; track c) {
            <span class="badge" [class]="legendClass(c)">{{ c }} = {{ cellLabel(c) }}</span>
          }
          <span class="badge text-slate-700 bg-slate-100 dark:text-slate-200 dark:bg-slate-800">✕ Violação · ? Pendente · ! Atenção · 🔒 Bloqueada</span>
        </div>

        <!-- Issues -->
        <section class="card p-4">
          <h2 class="font-semibold text-sm mb-3">Ocorrências e sugestões de correção ({{ validation()!.issues.length }})</h2>
          <div class="space-y-2 max-h-96 overflow-auto">
            @for (issue of validation()!.issues; track issue.id) {
              <div class="border-l-4 pl-3 py-2 pr-2 rounded-r bg-slate-50 dark:bg-slate-800/40 text-sm" [class.border-red-500]="issue.severity === 'violacao'" [class.border-indigo-500]="issue.severity === 'pendente'" [class.border-amber-500]="issue.severity === 'atencao'">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-semibold">{{ severityMark(issue.severity) }} {{ issue.severity.toUpperCase() }}</span>
                  <span class="text-xs muted">{{ issue.employeeName ?? 'Operação' }}</span>
                  <span class="text-xs muted">{{ issue.date ?? issue.period ?? '' }}</span>
                  <span class="text-xs font-mono muted">{{ issue.ruleId }}</span>
                </div>
                <div class="mt-1">{{ issue.description }}</div>
                <div class="text-xs muted mt-0.5"><strong>Referência:</strong> {{ issue.legalReference }}</div>
                <div class="text-xs text-indigo-700 dark:text-indigo-300 mt-0.5"><strong>Correção sugerida:</strong> {{ issue.suggestion }}</div>
              </div>
            } @empty {
              <p class="text-sm text-emerald-700 dark:text-emerald-300">Nenhuma violação, pendência ou atenção registrada nas regras verificadas. Confira ainda normas coletivas aplicáveis.</p>
            }
          </div>
        </section>

        <!-- Export bar -->
        <div class="card p-4 no-print flex flex-wrap gap-2 items-center">
          <span class="text-sm font-semibold mr-2">Exportar:</span>
          <button type="button" class="btn" (click)="exportCsv()"><app-icon name="download" [size]="15" /> CSV</button>
          <button type="button" class="btn" (click)="exportXlsx()"><app-icon name="download" [size]="15" /> XLSX</button>
          <button type="button" class="btn" (click)="exportCompliance()">Relatório de conformidade</button>
          <button type="button" class="btn" (click)="exporter.print()"><app-icon name="printer" [size]="15" /> Imprimir / Salvar PDF</button>
        </div>
      } @else {
        <div class="card p-8 text-center">
          <h2 class="font-semibold">Nenhuma escala para {{ monthLabel() }}</h2>
          <p class="text-sm muted mt-1">Clique em "Gerar / Regerar" para criar uma escala candidata e validar as restrições.</p>
        </div>
      }
    </div>
  `,
})
export class ScheduleComponent {
  protected readonly state = inject(AppStateService);
  private readonly generator = inject(ScheduleGeneratorService);
  protected readonly exporter = inject(ExportService);
  private readonly calendar = inject(CalendarService);

  readonly codes = CODES;
  readonly WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  readonly weekdays = [0, 1, 2, 3, 4, 5, 6];
  readonly regimes: RegimeTipo[] = ['6x1', '5x2-42', '5x2-40', '12x36', 'personalizado'];
  readonly sectors = Object.keys(SECTOR_PRESETS) as SectorPreset[];

  readonly config = this.state.config;
  readonly schedule = this.state.currentSchedule;
  readonly validation = this.state.validation;
  readonly lastGeneration = this.state.lastGeneration;
  readonly dates = computed(() => this.calendar.daysOfMonth(this.config().month));
  readonly holidays = computed(() => this.calendar.holidaysOfMonth(this.config().month));
  readonly monthLabel = computed(() => {
    const [y, m] = this.config().month.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} de ${y}`;
  });
  readonly isTransition = computed(() => {
    const month = this.config().month;
    return (month === '2026-12' || month === '2027-12');
  });
  readonly coverage = computed(() => {
    const sched = this.schedule();
    return Object.fromEntries(
      (sched ? computeDayCoverage(sched, this.state.employees(), this.state.shifts()) : this.dates().map((d) => ({ date: d, provided: 0, required: 0, coveragePercent: 100 })))
        .map((c) => [c.date, c]),
    );
  });
  readonly conflictIndex = computed<ConflictIndex>(() => {
    const idx: ConflictIndex = {};
    const rank: Record<ValidationSeverity, number> = { conforme: 0, atencao: 1, pendente: 2, violacao: 3 };
    for (const issue of this.validation()?.issues ?? []) {
      if (!issue.employeeId || !issue.date) continue;
      const key = `${issue.employeeId}|${issue.date}`;
      if (!idx[key] || rank[issue.severity] > rank[idx[key]]) idx[key] = issue.severity;
    }
    return idx;
  });
  readonly departments = computed(() => [...new Set(this.state.employees().map((e) => e.department))].sort());
  readonly employeeFilter = signal('');
  readonly departmentFilter = signal('');
  readonly shiftFilter = signal('');
  readonly showOnlyIssues = signal(false);
  readonly selectedCode = signal<CellCode>('F');
  readonly selectedKeys = signal<Set<string>>(new Set());
  readonly selectedCoverageShift = signal('comercial');
  readonly selectedCoverageDay = signal('1');

  readonly visibleEmployees = computed(() => {
    const q = this.employeeFilter().toLowerCase().trim();
    const dept = this.departmentFilter();
    const shift = this.shiftFilter();
    const onlyIssues = this.showOnlyIssues();
    const idx = this.conflictIndex();
    return this.state.activeEmployees().filter((e) =>
      (!q || e.fullName.toLowerCase().includes(q)) &&
      (!dept || e.department === dept) &&
      (!shift || e.defaultShiftId === shift) &&
      (!onlyIssues || Object.keys(idx).some((k) => k.startsWith(e.id + '|'))),
    );
  });

  private readonly cellMap = computed(() => {
    const map = new Map<string, ScheduleCell>();
    for (const c of this.schedule()?.cells ?? []) map.set(`${c.employeeId}|${c.date}`, c);
    return map;
  });
  private readonly summaryMap = computed(() => new Map(this.state.employeeSummaries().map((s) => [s.employeeId, s])));

  cellFor(empId: string, date: string): ScheduleCell | undefined {
    return this.cellMap().get(`${empId}|${date}`);
  }
  conflictAt(empId: string, date: string): ValidationSeverity | undefined {
    return this.conflictIndex()[`${empId}|${date}`];
  }
  hoursFor(empId: string): string {
    const s = this.summaryMap().get(empId);
    return s ? formatMinutes(s.workedMinutes) : '0h';
  }
  offDaysFor(empId: string): number {
    return this.summaryMap().get(empId)?.offDays ?? 0;
  }
  severityCount(sev: ValidationSeverity): number {
    return this.validation()?.issues.filter((i) => i.severity === sev).length ?? 0;
  }
  statusHint(): string {
    const status = this.validation()?.status;
    if (status === 'violacao') return 'Escala não conforme — revise os conflitos antes de usar';
    if (status === 'pendente') return 'Sem violações identificadas, mas há pendências a confirmar';
    return 'Solução sem violações nas regras verificadas';
  }
  cellLabel(code: CellCode): string { return CELL_LABELS[code]; }
  regimeLabel(r: RegimeTipo): string { return REGIME_LABELS[r]; }
  sectorLabel(s: SectorPreset): string { return SECTOR_LABELS[s]; }
  shiftName(id: string): string { return this.state.shifts().find((s) => s.id === id)?.name ?? id; }
  shortWeekday(date: string): string { return this.WEEKDAY_SHORT[this.calendar.dayOfWeek(date)]; }
  isWeekend(date: string): boolean { const d = this.calendar.dayOfWeek(date); return d === 0 || d === 6; }
  isHoliday(date: string): boolean { return this.holidays().has(date); }
  holidayName(date: string): string | undefined { return this.holidays().get(date); }
  severityMark(s: ValidationSeverity): string { return SEVERITY_MARK[s]; }

  cellClasses(cell: ScheduleCell, conflict?: ValidationSeverity): string {
    const base = {
      T: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-200 dark:border-indigo-800',
      F: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800',
      FD: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950 dark:text-teal-200 dark:border-teal-800',
      P: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950 dark:text-purple-200 dark:border-purple-800',
      FE: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-800',
      AF: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950 dark:text-orange-200 dark:border-orange-800',
      A: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
      HE: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800',
    }[cell.code];
    const border = conflict === 'violacao' ? 'border-2 !border-red-600' : conflict === 'pendente' ? 'border-2 !border-indigo-600' : conflict === 'atencao' ? 'border-2 !border-amber-500' : '';
    return `${base} ${border}`;
  }

  legendClass(code: CellCode): string {
    return {
      T: 'text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-950',
      F: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950',
      FD: 'text-teal-700 bg-teal-50 dark:text-teal-300 dark:bg-teal-950',
      P: 'text-purple-700 bg-purple-50 dark:text-purple-300 dark:bg-purple-950',
      FE: 'text-sky-700 bg-sky-50 dark:text-sky-300 dark:bg-sky-950',
      AF: 'text-orange-700 bg-orange-50 dark:text-orange-300 dark:bg-orange-950',
      A: 'text-slate-700 bg-slate-100 dark:text-slate-300 dark:bg-slate-800',
      HE: 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950',
    }[code];
  }

  cellTitle(cell: ScheduleCell, conflict?: ValidationSeverity): string {
    return `${CELL_LABELS[cell.code]} · ${cell.minutes ?? 0} min${cell.shiftId ? ' · ' + this.shiftName(cell.shiftId) : ''}${cell.locked ? ' · BLOQUEADA' : ''}${conflict ? ' · ' + conflict.toUpperCase() : ''}`;
  }

  toggleCell(empId: string, date: string): void {
    const key = `${empId}|${date}`;
    this.selectedKeys.update((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  clearSelection(): void { this.selectedKeys.set(new Set()); }

  applyCode(): void {
    const updates = [...this.selectedKeys()].map((k) => {
      const [employeeId, date] = k.split('|');
      const cell = this.cellFor(employeeId, date);
      return {
        employeeId,
        date,
        code: this.selectedCode(),
        shiftId: this.selectedCode() === 'T' || this.selectedCode() === 'HE' || this.selectedCode() === 'P'
          ? cell?.shiftId ?? this.state.employees().find((e) => e.id === employeeId)?.defaultShiftId
          : undefined,
      };
    });
    this.state.editCells(updates, `Aplicar ${this.selectedCode()}`);
    this.clearSelection();
  }

  swapSelected(): void {
    const [a, b] = [...this.selectedKeys()].map((k) => {
      const [employeeId, date] = k.split('|');
      return { employeeId, date };
    });
    if (a && b) {
      this.state.swapCells(a, b);
      this.clearSelection();
    }
  }

  lockSelected(locked: boolean): void {
    const updates = [...this.selectedKeys()].map((k) => {
      const [employeeId, date] = k.split('|');
      return { employeeId, date, locked };
    });
    this.state.editCells(updates, locked ? 'Bloquear células' : 'Desbloquear células');
    this.clearSelection();
  }

  coverageValue(): number {
    return this.config().coverage.find((r) => r.shiftId === this.selectedCoverageShift() && r.dayOfWeek === Number(this.selectedCoverageDay()))?.minEmployees ?? 0;
  }

  setCoverageValue(raw: string): void {
    const min = Math.max(0, Math.min(50, Number(raw) || 0));
    const shiftId = this.selectedCoverageShift();
    const dow = Number(this.selectedCoverageDay());
    const existing = this.config().coverage.filter((r) => !(r.shiftId === shiftId && r.dayOfWeek === dow));
    const shiftIds = new Set(this.config().shiftIds);
    shiftIds.add(shiftId);
    this.state.updateConfig({ shiftIds: [...shiftIds], coverage: [...existing, { shiftId, dayOfWeek: dow, minEmployees: min }] });
  }

  setMonth(month: string): void {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    this.clearSelection();
    this.state.updateConfig({ month });
  }
  changeMonth(delta: number): void { this.setMonth(shiftMonth(this.config().month, delta)); }
  setRegime(regime: RegimeTipo): void { this.state.updateConfig({ regime }); }
  setOffPreference(consecutiveDaysOff: ScheduleConfigOff): void { this.state.updateConfig({ consecutiveDaysOff }); }
  setScenario(scenarioKind: ScheduleConfigScenario): void {
    this.clearSelection();
    this.state.updateConfig({ scenarioKind });
  }

  applySector(sector: SectorPreset): void {
    const preset = SECTOR_PRESETS[sector];
    const available = new Set(this.state.shifts().map((s) => s.id));
    const shiftIds = preset.shifts.filter((id) => available.has(id));
    const coverage = preset.coverageTemplate.filter((r) => shiftIds.includes(r.shiftId));
    this.state.updateConfig({ sector, shiftIds, coverage, consecutiveDaysOff: preset.consecutiveDaysOff, regime: preset.defaultRegime });
    this.state.notify('info', `Preset "${preset.label}" aplicado como sugestão operacional. Regras legais permanecem ativas.`);
  }

  generate(): void { this.generator.generate(); }

  exportCsv(): void {
    const sched = this.schedule();
    if (sched) this.exporter.exportScheduleCsv(sched, this.state.employees(), this.state.shifts(), this.validation()!);
  }
  exportXlsx(): void {
    const sched = this.schedule();
    if (sched) this.exporter.exportScheduleXlsx(sched, this.state.employees(), this.state.shifts(), this.validation()!);
  }
  exportCompliance(): void {
    const sched = this.schedule();
    if (sched) this.exporter.exportComplianceReport({ schedule: sched, employees: this.state.employees(), shifts: this.state.shifts(), validation: this.validation()!, summaries: this.state.employeeSummaries() });
  }
}

type ScheduleConfigOff = 'consecutive' | 'interleaved' | 'any';
type ScheduleConfigScenario = 'vigente' | 'historico' | 'comparativo';
