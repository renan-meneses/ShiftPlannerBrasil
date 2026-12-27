import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AppStateService } from '../../core/services/app-state.service';
import { RegimeTipo, REGIME_LABELS, SECTOR_LABELS, SectorPreset, ValidationSeverity } from '../../domain/enums/regime.enum';
import { AbsenceRecord, Employee, Schedule, Shift } from '../../domain/models/domain.models';
import { validateSchedule } from '../../domain/validators/schedule-validator';
import { ChartCanvasComponent } from '../../shared/components/chart-canvas.component';
import { IconComponent } from '../../shared/components/icon.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge.component';
import { ChartConfiguration } from 'chart.js';

@Component({
  selector: 'app-history',
  standalone: true,
  imports: [DatePipe, RouterLink, ChartCanvasComponent, IconComponent, StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Histórico de Escalas</h1>
          <p class="text-sm muted mt-1">Escalas salvas neste navegador. O histórico alimenta a validação de continuidade entre meses e anos.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" class="btn btn-danger" (click)="clearAll()"><app-icon name="trash" [size]="15" /> Apagar histórico</button>
        </div>
      </div>

      @if (state.schedules().length) {
        <section class="card p-5">
          <h2 class="font-semibold text-sm mb-3">Evolução de conformidade</h2>
          <div class="h-56"><app-chart-canvas [config]="trendChart()" ariaLabel="Gráfico de evolução de conformidade" /></div>
        </section>
      }

      <div class="space-y-3">
        @for (s of ordered(); track s.id) {
          <div class="card p-4 flex flex-wrap items-center gap-3">
            <div class="min-w-[180px]">
              <div class="font-semibold">{{ s.config.month }} · {{ regimeLabel(s.config.regime) }}</div>
              <div class="text-xs muted">{{ sectorLabel(s.config.sector) }} · {{ s.config.scenarioKind }} · {{ s.cells.length }} células</div>
              <div class="text-xs muted">Gerada em {{ s.generatedAt | date:'dd/MM/yyyy HH:mm' }}</div>
            </div>
            <app-status-badge [status]="statusFor(s.id)" />
            <span class="text-xs muted">{{ issueCountFor(s.id) }} ocorrência(s)</span>
            <div class="ml-auto flex flex-wrap gap-2">
              <button type="button" class="btn !py-1" (click)="open(s)">Abrir no gerador</button>
              <button type="button" class="btn btn-danger !py-1" (click)="remove(s.id)" aria-label="Excluir escala"><app-icon name="trash" [size]="14" /></button>
            </div>
          </div>
        } @empty {
          <div class="card p-8 text-center">
            <p class="font-semibold">Nenhuma escala salva ainda.</p>
            <a routerLink="/escalas" class="inline-block mt-3 btn btn-primary">Ir para o gerador</a>
          </div>
        }
      </div>
    </div>
  `,
})
export class HistoryComponent {
  protected readonly state = inject(AppStateService);
  private readonly router = inject(Router);
  readonly ordered = computed(() => [...this.state.schedules()].sort((a, b) => b.config.month.localeCompare(a.config.month)));
  private readonly validationCache = computed(() => {
    const map = new Map<string, { status: ValidationSeverity; count: number }>();
    const all = this.state.schedules();
    for (const s of all) {
      const earlier = all.filter((x) => x.config.month < s.config.month && x.config.scenarioKind !== 'comparativo').sort((a, b) => a.config.month.localeCompare(b.config.month)).flatMap((x) => x.cells);
      const result = this.state.validation() && this.state.currentSchedule()?.id === s.id
        ? this.state.validation()!
        : (() => {
          // Lazy validation for historical entries via the shared pure engine
          return validateFor(s, this.state.employees(), this.state.shifts(), this.state.absences(), earlier);
        })();
      map.set(s.id, { status: result.status, count: result.issues.length });
    }
    return map;
  });

  statusFor(id: string): ValidationSeverity { return this.validationCache().get(id)?.status ?? 'pendente'; }
  issueCountFor(id: string): number { return this.validationCache().get(id)?.count ?? 0; }
  regimeLabel(r: RegimeTipo): string { return REGIME_LABELS[r]; }
  sectorLabel(s: SectorPreset): string { return SECTOR_LABELS[s]; }

  trendChart(): ChartConfiguration {
    const rows = [...this.ordered()].reverse();
    return {
      type: 'line',
      data: {
        labels: rows.map((r) => r.config.month),
        datasets: [{
          label: 'Ocorrências',
          data: rows.map((r) => this.issueCountFor(r.id)),
          borderColor: '#4F46E5', backgroundColor: '#4F46E5', tension: 0.3, fill: false,
        }],
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
    };
  }

  open(schedule: Schedule): void {
    this.state.updateConfig(schedule.config);
    void this.router.navigateByUrl('/escalas');
  }
  remove(id: string): void {
    if (confirm('Excluir esta escala do histórico?')) this.state.deleteSchedule(id);
  }
  clearAll(): void {
    if (confirm('Apagar definitivamente todo o histórico de escalas e comparativos deste navegador?')) this.state.clearHistory();
  }
}

function validateFor(schedule: Schedule, employees: Employee[], shifts: Shift[], absences: AbsenceRecord[], historyCells: Schedule['cells']) {
  return validateSchedule({ schedule, employees, shifts, absences, historyCells });
}
