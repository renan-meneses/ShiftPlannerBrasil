import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LegalRulesService } from '../../core/services/legal-rules.service';
import { RuleCategory, ValidationSeverity } from '../../domain/enums/regime.enum';

@Component({
  selector: 'app-legal-rules',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Regras Trabalhistas</h1>
        <p class="text-sm muted mt-1">Catálogo versionado de regras · versão {{ service.ruleSet.version }} · atualizado em {{ service.ruleSet.publishedAt }}</p>
      </div>

      <div class="card p-4 border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-sm">
        <div class="font-semibold mb-1">⚠️ Ferramenta de planejamento, não parecer jurídico</div>
        <p>A aplicação não afirma conformidade jurídica integral quando faltam informações (histórico, norma coletiva, autorização de 12x36, condições de categorias especiais). Verifique sempre o instrumento coletivo vigente e as normas específicas da categoria.</p>
      </div>

      <section class="card p-5">
        <h2 class="font-semibold text-sm mb-3">Linha do tempo de vigência (regra geral)</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          @for (phase of service.phases; track phase.regime) {
            <div class="border rounded-lg p-3 text-sm">
              <div class="font-semibold text-indigo-600 dark:text-indigo-400">{{ phase.label }}</div>
              <div class="text-xs muted mt-1">{{ phase.effectiveFrom === '1900-01-01' ? 'Até' : phase.effectiveTo ? 'De ' + sliceDate(phase.effectiveFrom) + ' a' : 'De' }} {{ phase.effectiveTo ? sliceDate(phase.effectiveTo) : sliceDate(phase.effectiveFrom) }}{{ phase.effectiveTo ? '' : ' em diante' }}</div>
              <div class="mt-2">{{ phase.weeklyMinutes / 60 }}h semanais · {{ phase.minWeeklyOffDays }} folga(s)</div>
              <div class="text-xs muted mt-1">{{ phase.legalReference }}</div>
            </div>
          }
        </div>
      </section>

      <div class="card p-4 flex flex-wrap gap-3 items-end">
        <div>
          <label class="label" for="ruleDate">Data de referência (vigência)</label>
          <input id="ruleDate" type="date" class="input !w-48" [value]="referenceDate()" (change)="referenceDate.set($any($event.target).value)" />
        </div>
        <div>
          <label class="label" for="ruleCat">Natureza</label>
          <select id="ruleCat" class="input !w-48" [value]="category()" (change)="category.set($any($event.target).value)">
            <option value="">Todas</option><option value="legal">Exigência legal</option><option value="contratual">Contratual</option><option value="operacional">Operacional</option><option value="coletiva">Dependente de acordo coletivo</option>
          </select>
        </div>
        <div>
          <label class="label" for="ruleSev">Severidade</label>
          <select id="ruleSev" class="input !w-48" [value]="severity()" (change)="severity.set($any($event.target).value)">
            <option value="">Todas</option><option value="violacao">Violação</option><option value="pendente">Pendente</option><option value="atencao">Atenção</option>
          </select>
        </div>
        <span class="text-sm muted ml-auto">{{ filtered().length }} regra(s)</span>
      </div>

      <div class="space-y-3">
        @for (r of filtered(); track r.id) {
          <details class="card p-4">
            <summary class="cursor-pointer flex flex-wrap items-center gap-2 text-sm font-semibold list-none">
              <span class="font-mono text-xs text-indigo-600 dark:text-indigo-400">{{ r.id }}</span>
              <span>{{ r.description }}</span>
              <span class="badge" [class]="badgeClass(r.category)">{{ categoryLabel(r.category) }}</span>
              <span class="badge" [class]="severityClass(r.severity)">{{ r.severity }}</span>
            </summary>
            <div class="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div><strong>Referência normativa:</strong> {{ r.legalReference }}</div>
              <div><strong>Vigência:</strong> {{ r.effectiveFrom }} → {{ r.effectiveTo ?? 'sem termo' }} (v{{ r.version }})</div>
              <div><strong>Parâmetros:</strong> <code>{{ json(r.parameters) }}</code></div>
              <div><strong>Aplicabilidade:</strong> {{ json(r.applicability) }}</div>
              <div class="md:col-span-2"><strong>Exceções permitidas:</strong> {{ r.exceptions.join(' ') || 'Nenhuma' }}</div>
              @if (r.sourceUrl) { <div class="md:col-span-2"><a [href]="r.sourceUrl" target="_blank" rel="noopener noreferrer" class="text-indigo-600 hover:underline">Fonte oficial ↗</a></div> }
            </div>
          </details>
        }
      </div>

      <section class="card p-5">
        <h2 class="font-semibold text-sm mb-2">Fontes oficiais consultadas</h2>
        <ul class="list-disc ml-5 space-y-1 text-sm">
          @for (src of service.ruleSet.sources; track src.url) {
            <li><a [href]="src.url" target="_blank" rel="noopener noreferrer" class="text-indigo-600 dark:text-indigo-400 hover:underline">{{ src.label }} ↗</a></li>
          }
        </ul>
        <h2 class="font-semibold text-sm mt-5 mb-2">Limitações conhecidas</h2>
        <ul class="list-disc ml-5 space-y-1 text-sm muted">
          @for (lim of service.ruleSet.limitations; track lim) { <li>{{ lim }}</li> }
        </ul>
      </section>
    </div>
  `,
})
export class LegalRulesComponent {
  protected readonly service = inject(LegalRulesService);
  readonly referenceDate = signal(new Date().toISOString().slice(0, 10));
  readonly category = signal<RuleCategory | ''>('');
  readonly severity = signal<ValidationSeverity | ''>('');

  readonly filtered = computed(() =>
    this.service.rulesForDate(this.referenceDate()).filter((r) =>
      (!this.category() || r.category === this.category()) &&
      (!this.severity() || r.severity === this.severity()),
    ),
  );

  sliceDate(iso: string): string { return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`; }
  categoryLabel(c: RuleCategory): string {
    return { legal: 'Exigência legal', contratual: 'Contratual', operacional: 'Operacional', coletiva: 'Acordo coletivo' }[c];
  }
  badgeClass(c: RuleCategory): string {
    return {
      legal: 'text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-950',
      contratual: 'text-sky-700 bg-sky-50 dark:text-sky-300 dark:bg-sky-950',
      operacional: 'text-slate-700 bg-slate-100 dark:text-slate-300 dark:bg-slate-800',
      coletiva: 'text-purple-700 bg-purple-50 dark:text-purple-300 dark:bg-purple-950',
    }[c];
  }
  severityClass(s: ValidationSeverity): string {
    return {
      violacao: 'text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950',
      pendente: 'text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-950',
      atencao: 'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950',
      conforme: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950',
    }[s];
  }
  json(value: unknown): string { return JSON.stringify(value); }
}
