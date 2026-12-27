import { Routes } from '@angular/router';
import { AppShellComponent } from './core/layout/app-shell.component';

export const routes: Routes = [
  {
    path: '',
    component: AppShellComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', loadComponent: () => import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent) },
      { path: 'funcionarios', loadComponent: () => import('./features/employees/employees.component').then((m) => m.EmployeesComponent) },
      { path: 'turnos', loadComponent: () => import('./features/shifts/shifts.component').then((m) => m.ShiftsComponent) },
      { path: 'escalas', loadComponent: () => import('./features/schedule/schedule.component').then((m) => m.ScheduleComponent) },
      { path: 'comparativo', loadComponent: () => import('./features/comparison/comparison.component').then((m) => m.ComparisonComponent) },
      { path: 'dimensionamento', loadComponent: () => import('./features/workforce/workforce.component').then((m) => m.WorkforceComponent) },
      { path: 'historico', loadComponent: () => import('./features/history/history.component').then((m) => m.HistoryComponent) },
      { path: 'regras', loadComponent: () => import('./features/legal-rules/legal-rules.component').then((m) => m.LegalRulesComponent) },
      { path: 'configuracoes', loadComponent: () => import('./features/settings/settings.component').then((m) => m.SettingsComponent) },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
