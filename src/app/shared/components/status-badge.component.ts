import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ValidationSeverity } from '../../domain/enums/regime.enum';

const LABELS: Record<ValidationSeverity, string> = {
  conforme: 'Conforme',
  atencao: 'Atenção',
  violacao: 'Violação',
  pendente: 'Pendente',
};

const SYMBOLS: Record<ValidationSeverity, string> = {
  conforme: '✓',
  atencao: '!',
  violacao: '✕',
  pendente: '?',
};

@Component({
  selector: 'app-status-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="badge" [class]="classes()">
      <span aria-hidden="true">{{ symbol() }}</span>
      {{ label() }}
    </span>
  `,
})
export class StatusBadgeComponent {
  readonly status = input.required<ValidationSeverity>();
  readonly label = computed(() => LABELS[this.status()]);
  readonly symbol = computed(() => SYMBOLS[this.status()]);
  readonly classes = computed(() => ({
    'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950': this.status() === 'conforme',
    'text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-950': this.status() === 'atencao',
    'text-red-700 bg-red-50 dark:text-red-300 dark:bg-red-950': this.status() === 'violacao',
    'text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-950': this.status() === 'pendente',
  }));
}
