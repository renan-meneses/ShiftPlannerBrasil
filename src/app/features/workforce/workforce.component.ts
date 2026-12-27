import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppStateService } from '../../core/services/app-state.service';
import { WorkforceCalculatorService } from '../../core/services/workforce-calculator.service';
import { shiftDemandLabel, weekdaysLabel } from '../../domain/algorithms/workforce-calculator';
import { REGIME_LABELS } from '../../domain/enums/regime.enum';
import { MONTH_NAMES } from '../../shared/utils/date.utils';

@Component({
  selector: 'app-workforce',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Dimensionamento de Equipes</h1>
        <p class="text-sm muted mt-1">Estimativa inicial de profissionais para {{ monthLabel() }} · Regime {{ regimeLabel() }}</p>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="card p-4"><div class="text-xs muted uppercase">Disponíveis</div><div class="text-3xl font-bold mt-2">{{ estimate().availableEmployees }}</div></div>
        <div class="card p-4"><div class="text-xs muted uppercase">Necessários (estimativa)</div><div class="text-3xl font-bold mt-2 text-indigo-600 dark:text-indigo-400">{{ estimate().estimatedRequired }}</div></div>
        <div class="card p-4"><div class="text-xs muted uppercase">Déficit / Excedente</div><div class="text-3xl font-bold mt-2" [class.text-red-600]="estimate().deficit > 0" [class.text-emerald-600]="estimate().deficit === 0">{{ estimate().deficit }} / {{ estimate().surplus }}</div></div>
        <div class="card p-4"><div class="text-xs muted uppercase">Cobertura</div><div class="text-3xl font-bold mt-2" [class.text-emerald-600]="estimate().coveragePercent >= 100" [class.text-amber-600]="estimate().coveragePercent < 100">{{ estimate().coveragePercent }}%</div></div>
        <div class="card p-4"><div class="text-xs muted uppercase">Horas disponíveis</div><div class="text-2xl font-bold mt-2">{{ estimate().availableHours }}h</div></div>
        <div class="card p-4"><div class="text-xs muted uppercase">Horas demandadas</div><div class="text-2xl font-bold mt-2">{{ estimate().demandedHours }}h</div></div>
        <div class="card p-4 col-span-2"><div class="text-xs muted uppercase">Natureza do resultado</div>
          <div class="text-sm font-semibold mt-2">
            @if (estimate().provenByGenerator) {
              ✅ Comprovado por escala efetivamente gerada
            } @else {
              ⚠️ Estimativa inicial — ainda não comprovada pelo motor de geração
            }
          </div>
          <a routerLink="/escalas" class="inline-block mt-2 text-xs font-semibold text-indigo-600 hover:underline">Gerar escala para comprovar →</a>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section class="card p-5">
          <h2 class="font-semibold text-sm mb-3">Parâmetros considerados</h2>
          <dl class="text-sm space-y-2">
            <div class="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1"><dt class="muted">Dias do período</dt><dd class="font-medium">{{ daysCount() }}</dd></div>
            <div class="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1"><dt class="muted">Demanda por turno</dt><dd class="font-medium text-right max-w-[60%]">{{ demandLabel() }}</dd></div>
            <div class="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1"><dt class="muted">Turnos ativos</dt><dd class="font-medium text-right max-w-[60%]">{{ shiftsLabel() }}</dd></div>
            <div class="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1"><dt class="muted">Ausências registradas</dt><dd class="font-medium">{{ state.absences().length }}</dd></div>
            <div class="flex justify-between"><dt class="muted">Carga contratual mínima</dt><dd class="font-medium">{{ minContractualLabel() }}</dd></div>
          </dl>
        </section>
        <section class="card p-5">
          <h2 class="font-semibold text-sm mb-3">Recomendações de reorganização</h2>
          <ul class="list-disc ml-5 space-y-2 text-sm">
            @for (rec of estimate().recommendations; track rec) { <li>{{ rec }}</li> }
          </ul>
          <div class="mt-4 text-xs muted leading-relaxed">
            O impacto da migração 6x1 → 5x2 é estimado pela redução de capacidade contratual semanal (44h → 42h → 40h) sobre a mesma demanda. Para decisões de contratação, confirme a viabilidade no gerador de escalas.
          </div>
        </section>
      </div>
    </div>
  `,
})
export class WorkforceComponent {
  protected readonly state = inject(AppStateService);
  private readonly service = inject(WorkforceCalculatorService);
  readonly estimate = computed(() => this.service.calculateCurrent(this.state.currentSchedule() !== null));
  readonly daysCount = computed(() => this.state.config().month ? new Date(Date.UTC(Number(this.state.config().month.slice(0, 4)), Number(this.state.config().month.slice(5)), 0)).getUTCDate() : 0);
  readonly monthLabel = computed(() => {
    const [y, m] = this.state.config().month.split('-').map(Number);
    return `${MONTH_NAMES[m - 1]} de ${y}`;
  });
  readonly regimeLabel = computed(() => REGIME_LABELS[this.state.config().regime]);
  readonly demandLabel = computed(() => shiftDemandLabel(this.state.config(), this.state.shifts()));
  readonly shiftsLabel = computed(() => weekdaysLabel(
    this.state.shifts().filter((s) => this.state.config().shiftIds.includes(s.id)).flatMap((s) => s.operatingDays).filter((d, i, a) => a.indexOf(d) === i).sort(),
  ));
  readonly minContractualLabel = computed(() => {
    const mins = this.state.activeEmployees().map((e) => e.contractualMinutes);
    return mins.length ? `${Math.min(...mins) / 60}h semanais` : '—';
  });
}
