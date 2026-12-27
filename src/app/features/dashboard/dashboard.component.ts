import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ChartConfiguration } from 'chart.js';
import { AppStateService } from '../../core/services/app-state.service';
import { WorkforceCalculatorService } from '../../core/services/workforce-calculator.service';
import { ScheduleGeneratorService } from '../../core/services/schedule-generator.service';
import { calculateWorkforce } from '../../domain/algorithms/workforce-calculator';
import { computeDayCoverage } from '../../domain/algorithms/schedule-metrics';
import { REGIME_LABELS } from '../../domain/enums/regime.enum';
import { ChartCanvasComponent } from '../../shared/components/chart-canvas.component';
import { IconComponent } from '../../shared/components/icon.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { MONTH_NAMES, WEEKDAY_SHORT } from '../../shared/utils/date.utils';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [RouterLink, ChartCanvasComponent, IconComponent, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p class="text-sm muted mt-1">Indicadores calculados a partir dos dados reais do planejamento · {{ monthLabel() }}</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="btn btn-primary" (click)="generate()">
            <app-icon name="sparkles" [size]="16" /> Gerar escala do mês
          </button>
          <a routerLink="/escalas" class="btn">Abrir grade</a>
        </div>
      </div>

      <div class="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        @for (kpi of kpis(); track kpi.label) {
          <div class="card p-4">
            <div class="text-xs font-medium muted uppercase tracking-wide">{{ kpi.label }}</div>
            <div class="text-2xl sm:text-3xl font-bold mt-2" [class]="kpi.tone">{{ kpi.value }}</div>
            @if (kpi.hint) { <div class="text-xs muted mt-1">{{ kpi.hint }}</div> }
          </div>
        }
      </div>

      @if (!schedule()) {
        <div class="card p-8 text-center">
          <div class="w-12 h-12 mx-auto rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 grid place-items-center">
            <app-icon name="calendar" [size]="24" />
          </div>
          <h2 class="font-semibold mt-3">Nenhuma escala gerada para {{ monthLabel() }}</h2>
          <p class="text-sm muted mt-1">Gere uma escala para visualizar cobertura, conformidade e distribuição de folgas.</p>
        </div>
      } @else {
        <div class="flex flex-wrap items-center gap-3 card p-4">
          <span class="text-sm font-semibold">Validação da escala:</span>
          <app-status-badge [status]="validation()!.status" />
          <span class="text-sm muted">{{ validation()!.issues.length }} ocorrência(s) registrada(s)</span>
          <a routerLink="/escalas" class="ml-auto text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">Ver detalhes →</a>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section class="card p-5">
            <h2 class="font-semibold text-sm mb-4">Distribuição por turno</h2>
            <div class="h-64"><app-chart-canvas [config]="shiftChart()" ariaLabel="Gráfico de distribuição de funcionários por turno" /></div>
          </section>
          <section class="card p-5">
            <h2 class="font-semibold text-sm mb-4">Cobertura diária (%)</h2>
            <div class="h-64"><app-chart-canvas [config]="coverageChart()" ariaLabel="Gráfico de cobertura diária" /></div>
          </section>
          <section class="card p-5">
            <h2 class="font-semibold text-sm mb-4">Comparação de horas por regime (mesma equipe)</h2>
            <div class="h-64"><app-chart-canvas [config]="regimeHoursChart()" ariaLabel="Gráfico de comparação de horas entre regimes" /></div>
          </section>
          <section class="card p-5">
            <h2 class="font-semibold text-sm mb-4">Distribuição de folgas por dia da semana</h2>
            <div class="h-64"><app-chart-canvas [config]="daysOffChart()" ariaLabel="Gráfico de distribuição de folgas" /></div>
          </section>
        </div>

        @if (validation()!.issues.length) {
          <section class="card p-5">
            <div class="flex items-center justify-between mb-3">
              <h2 class="font-semibold text-sm">Evolução de conformidade por severidade</h2>
              <a routerLink="/historico" class="text-xs font-semibold text-indigo-600 hover:underline">Histórico</a>
            </div>
            <div class="h-64"><app-chart-canvas [config]="complianceChart()" ariaLabel="Gráfico de evolução de conformidade" /></div>
          </section>
        }
      }
    </div>
  `,
})
export class DashboardComponent {
  private readonly state = inject(AppStateService);
  private readonly generator = inject(ScheduleGeneratorService);
  private readonly workforce = inject(WorkforceCalculatorService);

  readonly config = this.state.config;
  readonly schedule = this.state.currentSchedule;
  readonly validation = this.state.validation;
  readonly summaries = this.state.employeeSummaries;
  readonly monthLabel = computed(() => {
    const [y, m] = this.config().month.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} de ${y}`;
  });

  readonly estimate = computed(() => this.workforce.calculateCurrent(this.schedule() !== null));

  readonly kpis = computed(() => {
    const active = this.state.activeEmployees().length;
    const reg = REGIME_LABELS[this.state.applicableRegime().regime];
    const est = this.estimate();
    const val = this.validation();
    const hours = this.summaries().reduce((s, x) => s + x.workedMinutes, 0) / 60;
    const off = this.summaries().reduce((s, x) => s + x.offDays, 0);
    const violated = new Set(val?.issues.filter((i) => i.severity === 'violacao' && i.employeeId).map((i) => i.employeeId)).size;
    return [
      { label: 'Funcionários ativos', value: active, hint: `${this.state.employees().length - active} inativo(s)`, tone: 'text-slate-900 dark:text-slate-100' },
      { label: 'Regime vigente', value: reg.split('—')[0].trim(), hint: reg, tone: 'text-indigo-600 dark:text-indigo-400' },
      { label: 'Horas disponíveis', value: `${est.availableHours}h`, hint: `${Math.round(hours)}h escaladas`, tone: 'text-slate-900 dark:text-slate-100' },
      { label: 'Cobertura operacional', value: `${est.coveragePercent}%`, hint: 'Estimativa / escala gerada', tone: est.coveragePercent >= 100 ? 'text-emerald-600' : 'text-amber-600' },
      { label: 'Escalas geradas', value: this.state.schedules().length, hint: 'No histórico local', tone: 'text-slate-900 dark:text-slate-100' },
      { label: 'Com violações', value: violated, hint: 'Funcionários afetados', tone: violated > 0 ? 'text-red-600' : 'text-emerald-600' },
      { label: 'Folgas previstas', value: off, hint: 'Repousos no mês', tone: 'text-emerald-600' },
      { label: 'Déficit estimado', value: est.deficit, hint: est.provenByGenerator ? 'Comprovado por geração' : 'Estimativa inicial', tone: est.deficit > 0 ? 'text-red-600' : 'text-emerald-600' },
    ];
  });

  readonly shiftChart = computed<ChartConfiguration>(() => {
    const shifts = this.state.shifts();
    const emps = this.state.activeEmployees();
    return {
      type: 'doughnut',
      data: {
        labels: shifts.map((s) => s.name),
        datasets: [{
          data: shifts.map((s) => emps.filter((e) => e.defaultShiftId === s.id).length),
          backgroundColor: shifts.map((s) => s.color),
          borderWidth: 0,
        }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter' } } } } },
    };
  });

  readonly coverageChart = computed<ChartConfiguration>(() => {
    const sched = this.schedule();
    const rows = sched ? computeDayCoverage(sched, this.state.employees(), this.state.shifts()) : [];
    return {
      type: 'bar',
      data: {
        labels: rows.map((r) => r.date.slice(8)),
        datasets: [{
          label: 'Cobertura %',
          data: rows.map((r) => r.coveragePercent),
          backgroundColor: rows.map((r) => r.coveragePercent >= 100 ? '#10B981' : r.coveragePercent >= 60 ? '#F59E0B' : '#EF4444'),
          borderRadius: 3,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } },
        plugins: { legend: { display: false } },
      },
    };
  });

  readonly regimeHoursChart = computed<ChartConfiguration>(() => {
    const emp = this.state.activeEmployees();
    const shifts = this.state.shifts();
    const cfg = this.state.config();
    const data = (['6x1', '5x2-42', '5x2-40', '12x36'] as const).map((r) => {
      const adapted = emp.map((e) => e.regime === '12x36' ? e : { ...e, contractualMinutes: r === '6x1' ? 2640 : r === '5x2-42' ? 2520 : 2400 });
      return Math.round((calculateWorkforce({ config: { ...cfg, regime: r }, employees: adapted, shifts }).availableHours));
    });
    return {
      type: 'bar',
      data: { labels: ['6x1 · 44h', '5x2 · 42h', '5x2 · 40h', '12x36'], datasets: [{ label: 'Horas disponíveis no mês', data, backgroundColor: '#4F46E5', borderRadius: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
    };
  });

  readonly daysOffChart = computed<ChartConfiguration>(() => {
    const days = Array(7).fill(0);
    for (const c of this.schedule()?.cells ?? []) {
      if (c.code === 'F' || c.code === 'FD') {
        const dow = new Date(Date.parse(`${c.date}T00:00:00Z`)).getUTCDay();
        days[dow]++;
      }
    }
    return {
      type: 'bar',
      data: { labels: WEEKDAY_SHORT, datasets: [{ label: 'Folgas', data: days, backgroundColor: '#10B981', borderRadius: 4 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
    };
  });

  readonly complianceChart = computed<ChartConfiguration>(() => {
    const issues = this.validation()?.issues ?? [];
    const levels = ['violacao', 'pendente', 'atencao', 'conforme'] as const;
    return {
      type: 'bar',
      data: {
        labels: ['Violações', 'Pendências', 'Atenções', 'Conformes'],
        datasets: [{
          label: 'Ocorrências',
          data: levels.map((l) => issues.filter((i) => i.severity === l).length),
          backgroundColor: ['#EF4444', '#4F46E5', '#F59E0B', '#10B981'],
          borderRadius: 4,
        }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
    };
  });

  generate(): void {
    this.generator.generate();
  }
}
