import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ChartConfiguration } from 'chart.js';
import { RegimeTipo, REGIME_LABELS } from '../../domain/enums/regime.enum';
import { ComparisonOutput } from '../../domain/algorithms/schedule-comparison';
import { AppStateService } from '../../core/services/app-state.service';
import { ScheduleComparisonService } from '../../core/services/schedule-comparison.service';
import { ExportService } from '../../core/services/export.service';
import { ChartCanvasComponent } from '../../shared/components/chart-canvas.component';
import { IconComponent } from '../../shared/components/icon.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { MONTH_NAMES } from '../../shared/utils/date.utils';

@Component({
  selector: 'app-comparison',
  standalone: true,
  imports: [ChartCanvasComponent, IconComponent, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Comparativo de Regimes</h1>
          <p class="text-sm muted mt-1">Mesmos funcionários, período ({{ monthLabel() }}) e demanda operacional. Resultados reais do motor de geração.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="btn btn-primary" (click)="run()" [disabled]="!selected().length">
            <app-icon name="sparkles" [size]="16" /> Comparar cenários
          </button>
          @if (output()?.scenarios?.length) {
            <button type="button" class="btn" (click)="exportReport()"><app-icon name="download" [size]="16" /> Exportar relatório</button>
          }
        </div>
      </div>

      <div class="card p-4">
        <div class="label">Selecione os regimes para comparar lado a lado</div>
        <div class="flex flex-wrap gap-2">
          @for (r of allRegimes; track r) {
            <label class="text-sm px-3 py-2 border rounded-lg cursor-pointer flex items-center gap-2"
              [class.border-indigo-500]="selected().includes(r)" [class.bg-indigo-50]="selected().includes(r)" [class.dark:bg-indigo-950]="selected().includes(r)">
              <input type="checkbox" [checked]="selected().includes(r)" (change)="toggle(r)" /> {{ regimeLabel(r) }}
            </label>
          }
        </div>
      </div>

      @if (output(); as out) {
        <div class="card p-5">
          <h2 class="font-semibold text-sm mb-4">Indicadores consolidados</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase muted">
                <tr>
                  <th class="px-3 py-2 text-left">Indicador</th>
                  @for (s of out.scenarios; track s.id) { <th class="px-3 py-2 text-left">{{ s.label }}</th> }
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                @for (row of metricRows(out); track row.label) {
                  <tr>
                    <th class="px-3 py-2 text-left font-medium">{{ row.label }}</th>
                    @for (val of row.values; track $index) { <td class="px-3 py-2">{{ val }}</td> }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="card p-5">
            <h2 class="font-semibold text-sm mb-3">Horas trabalhadas e cobertura</h2>
            <div class="h-64"><app-chart-canvas [config]="chart(out)" ariaLabel="Gráfico comparativo entre regimes" /></div>
          </div>
          <div class="card p-5">
            <h2 class="font-semibold text-sm mb-3">Variações absolutas e percentuais (base: {{ out.scenarios[0]?.label }})</h2>
            <div class="space-y-2 text-sm">
              @for (d of out.deltas; track d.regime) {
                <div class="border rounded-lg p-3">
                  <div class="font-semibold">{{ d.label }}</div>
                  <div class="text-xs muted mt-1">
                    Horas: {{ d.workedHoursDelta >= 0 ? '+' : '' }}{{ d.workedHoursDelta }}h ({{ d.workedHoursPercent >= 0 ? '+' : '' }}{{ d.workedHoursPercent }}%) ·
                    Cobertura: {{ d.coverageDelta >= 0 ? '+' : '' }}{{ d.coverageDelta }} p.p. ·
                    Contratações estimadas: {{ d.hiresDelta >= 0 ? '+' : '' }}{{ d.hiresDelta }} ·
                    Violações: {{ d.violationsDelta >= 0 ? '+' : '' }}{{ d.violationsDelta }}
                  </div>
                </div>
              }
            </div>
          </div>
        </div>

        <div class="card p-5">
          <h2 class="font-semibold text-sm mb-3">Impacto individual por funcionário</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead class="bg-slate-50 dark:bg-slate-800/60 muted">
                <tr>
                  <th class="px-3 py-2 text-left">Funcionário</th>
                  @for (s of out.scenarios; track s.id) {
                    <th class="px-3 py-2 text-left">{{ s.label }} (h / folgas / dom. / viol.)</th>
                  }
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                @for (emp of state.activeEmployees(); track emp.id) {
                  <tr>
                    <th class="px-3 py-2 text-left font-medium whitespace-nowrap">{{ emp.fullName }}</th>
                    @for (s of out.scenarios; track s.id) {
                      @if (empRow(s.perEmployee.find(x => x.employeeId === emp.id)); as row) {
                        <td class="px-3 py-2">{{ row }}</td>
                      } @else { <td class="px-3 py-2">—</td> }
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card p-4 space-y-2">
          <h2 class="font-semibold text-sm">Validação por cenário</h2>
          @for (s of out.scenarios; track s.id) {
            <div class="flex items-center gap-3 text-sm flex-wrap">
              <span class="font-medium w-56">{{ s.label }}</span>
              <app-status-badge [status]="s.validation.status" />
              <span class="text-xs muted">{{ s.validation.issues.length }} ocorrência(s)</span>
            </div>
          }
          <p class="text-xs muted pt-2">Cenários comparativos não substituem avaliação de normas coletivas ou categorias profissionais específicas.</p>
        </div>
      } @else {
        <div class="card p-8 text-center muted">Selecione os regimes e clique em "Comparar cenários" para gerar resultados reais com a equipe atual.</div>
      }
    </div>
  `,
})
export class ComparisonComponent {
  protected readonly state = inject(AppStateService);
  private readonly service = inject(ScheduleComparisonService);
  private readonly exporter = inject(ExportService);

  readonly allRegimes: RegimeTipo[] = ['6x1', '5x2-42', '5x2-40', '12x36'];
  readonly selected = signal<RegimeTipo[]>(['6x1', '5x2-42', '5x2-40']);
  readonly output = signal<ComparisonOutput | null>(null);
  readonly monthLabel = computed(() => {
    const [y, m] = this.state.config().month.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} de ${y}`;
  });

  regimeLabel(r: RegimeTipo): string { return REGIME_LABELS[r]; }

  toggle(r: RegimeTipo): void {
    this.selected.update((list) => list.includes(r) ? list.filter((x) => x !== r) : [...list, r]);
  }

  run(): void {
    this.output.set(this.service.compareCurrent(this.selected()));
  }

  metricRows(out: ComparisonOutput): Array<{ label: string; values: string[] }> {
    const s = out.scenarios;
    return [
      { label: 'Horas trabalhadas', values: s.map((x) => `${x.summary.workedHours}h`) },
      { label: 'Dias trabalhados', values: s.map((x) => String(x.summary.workedDays)) },
      { label: 'Folgas mensais', values: s.map((x) => String(x.summary.daysOff)) },
      { label: 'Domingos de descanso', values: s.map((x) => String(x.summary.sundaysOff)) },
      { label: 'Horas extras / excedentes', values: s.map((x) => `${x.summary.overtimeHours}h`) },
      { label: 'Cobertura operacional', values: s.map((x) => `${x.summary.coveragePercent}%`) },
      { label: 'Contratações estimadas', values: s.map((x) => String(x.summary.estimatedHires)) },
      { label: 'Violações / Atenções / Pendências', values: s.map((x) => `${x.summary.violations} / ${x.summary.attentions} / ${x.summary.pending}`) },
    ];
  }

  empRow(row: ComparisonOutput['scenarios'][number]['perEmployee'][number] | undefined): string | undefined {
    return row ? `${Math.round(row.workedMinutes / 60)}h · ${row.offDays} · ${row.sundayDaysOff} · ${row.violations}` : undefined;
  }

  chart(out: ComparisonOutput): ChartConfiguration {
    return {
      type: 'bar',
      data: {
        labels: out.scenarios.map((s) => s.label),
        datasets: [
          { label: 'Horas trabalhadas', data: out.scenarios.map((s) => s.summary.workedHours), backgroundColor: '#4F46E5', borderRadius: 4 },
          { label: 'Cobertura %', data: out.scenarios.map((s) => s.summary.coveragePercent), backgroundColor: '#10B981', borderRadius: 4, yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: { y: { position: 'left' }, y1: { position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false } } },
      },
    };
  }

  exportReport(): void {
    const out = this.output();
    if (out) this.exporter.exportComparisonReport(out.scenarios, this.state.config().month);
  }
}
