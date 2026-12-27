import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IconComponent } from '../../shared/components/icon.component';
import { AppStateService } from '../services/app-state.service';
import { REGIME_LABELS } from '../../domain/enums/regime.enum';

interface NavItem {
  path: string;
  label: string;
  icon: string;
}

const NAV: NavItem[] = [
  { path: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { path: '/funcionarios', label: 'Funcionários', icon: 'users' },
  { path: '/turnos', label: 'Turnos', icon: 'clock' },
  { path: '/escalas', label: 'Gerador de Escalas', icon: 'calendar' },
  { path: '/comparativo', label: 'Comparativo de Regimes', icon: 'scale' },
  { path: '/dimensionamento', label: 'Dimensionamento', icon: 'chart' },
  { path: '/historico', label: 'Histórico', icon: 'history' },
  { path: '/regras', label: 'Regras Trabalhistas', icon: 'book' },
  { path: '/configuracoes', label: 'Configurações', icon: 'settings' },
];

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-screen flex flex-col lg:flex-row">
      <!-- Mobile top bar -->
      <header class="lg:hidden flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 no-print">
        <div class="flex items-center gap-2">
          <button type="button" class="btn !px-2" (click)="menuOpen.set(!menuOpen())" [attr.aria-label]="menuOpen() ? 'Fechar menu' : 'Abrir menu'" [attr.aria-expanded]="menuOpen()">
            <app-icon [name]="menuOpen() ? 'x' : 'menu'" />
          </button>
          <img src="logo.svg" alt="" width="28" height="28" />
          <span class="font-bold text-indigo-600 dark:text-indigo-400">Shift Planner</span>
        </div>
        <button type="button" class="btn !px-2" (click)="toggleTheme()" [attr.aria-label]="isDark() ? 'Ativar tema claro' : 'Ativar tema escuro'">
          <app-icon [name]="isDark() ? 'sun' : 'moon'" />
        </button>
      </header>

      <!-- Sidebar -->
      <aside
        class="no-print bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 lg:w-64 lg:shrink-0 lg:min-h-screen"
        [class.hidden]="!menuOpen()"
        [class.lg:block]="true"
      >
        <div class="px-5 py-5 hidden lg:flex items-center gap-2.5">
          <img src="logo.svg" alt="" width="36" height="36" />
          <div>
            <div class="font-bold leading-tight text-sm">Shift Planner Brasil</div>
            <div class="text-xs muted">Planejamento 6x1 → 5x2</div>
          </div>
        </div>
        <nav aria-label="Navegação principal" class="p-2 lg:p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
          @for (item of nav; track item.path) {
            <a
              [routerLink]="item.path"
              routerLinkActive="bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
              (click)="menuOpen.set(false)"
              class="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <app-icon [name]="item.icon" [size]="17" />
              {{ item.label }}
            </a>
          }
        </nav>
        <div class="hidden lg:block px-4 py-4 mt-4 border-t border-slate-200 dark:border-slate-800 text-xs muted">
          <div class="font-semibold text-slate-700 dark:text-slate-300 mb-1">Regime vigente (15/{{ config().month.slice(5) }}/{{ config().month.slice(0, 4) }})</div>
          <div>{{ regimeLabel() }}</div>
          <div class="mt-2 text-[11px] leading-relaxed">Dados armazenados apenas neste navegador. Ferramenta de planejamento, não parecer jurídico.</div>
        </div>
      </aside>

      <!-- Main content -->
      <main class="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
        @if (toast(); as t) {
          <div
            role="status"
            class="no-print mb-4 flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm"
            [class.bg-emerald-50]="t.kind === 'success'"
            [class.text-emerald-800]="t.kind === 'success'"
            [class.dark:bg-emerald-950]="t.kind === 'success'"
            [class.bg-red-50]="t.kind === 'error'"
            [class.text-red-800]="t.kind === 'error'"
            [class.dark:bg-red-950]="t.kind === 'error'"
            [class.bg-indigo-50]="t.kind === 'info'"
            [class.text-indigo-800]="t.kind === 'info'"
          >
            <span>{{ t.message }}</span>
            <button type="button" class="font-bold" (click)="state.clearToast()" aria-label="Fechar aviso">✕</button>
          </div>
        }
        @if (storageError(); as err) {
          <div role="alert" class="no-print mb-4 px-4 py-3 rounded-lg border border-amber-400 bg-amber-50 text-amber-900 text-sm">{{ err }}</div>
        }
        <router-outlet />
      </main>
    </div>
  `,
})
export class AppShellComponent {
  protected readonly state = inject(AppStateService);
  protected readonly router = inject(Router);
  protected readonly nav = NAV;
  protected readonly menuOpen = signal(false);
  protected readonly config = this.state.config;
  protected readonly toast = this.state.toast;
  protected readonly storageError = this.state.storageError;
  protected readonly isDark = computed(() => this.state.preferences().theme === 'dark');
  protected readonly regimeLabel = computed(() => REGIME_LABELS[this.state.applicableRegime().regime]);

  toggleTheme(): void {
    this.state.setTheme(this.isDark() ? 'light' : 'dark');
  }
}
