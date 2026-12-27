import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppStateService } from '../../core/services/app-state.service';
import { EmployeeService } from '../../core/services/employee.service';
import { AbsenceRecord, Employee } from '../../domain/models/domain.models';
import { EmployeeStatus, REGIME_LABELS, RegimeTipo, Sexo } from '../../domain/enums/regime.enum';
import { WEEKDAY_SHORT } from '../../shared/utils/date.utils';
import { IconComponent } from '../../shared/components/icon.component';
import { formatMinutes } from '../../shared/utils/date.utils';

@Component({
  selector: 'app-employees',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Funcionários</h1>
          <p class="text-sm muted mt-1">Cadastro integrado ao motor de escalas. Dados mínimos, conforme LGPD.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <label class="btn cursor-pointer">
            <app-icon name="upload" [size]="16" /> Importar CSV
            <input type="file" accept=".csv,text/csv" class="hidden" (change)="onCsv($event)" />
          </label>
          <button type="button" class="btn btn-primary" (click)="startNew()"><app-icon name="plus" [size]="16" /> Novo funcionário</button>
        </div>
      </div>

      @if (importErrors().length) {
        <div role="alert" class="card p-4 border-red-400 text-sm text-red-700 dark:text-red-300">
          <strong>Importação com alertas:</strong>
          <ul class="list-disc ml-5 mt-1">@for (e of importErrors(); track e) { <li>{{ e }}</li> }</ul>
        </div>
      }

      @if (editing()) {
        <form class="card p-5" [formGroup]="form" (ngSubmit)="save()">
          <div class="flex items-center justify-between mb-4">
            <h2 class="font-semibold">{{ form.controls['id'].value ? 'Editar funcionário' : 'Novo funcionário' }}</h2>
            <button type="button" class="btn !px-2" (click)="cancel()" aria-label="Fechar formulário"><app-icon name="x" /></button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="sm:col-span-2">
              <label class="label" for="fullName">Nome completo *</label>
              <input id="fullName" class="input" formControlName="fullName" required maxlength="120" />
              @if (form.controls['fullName'].invalid && form.controls['fullName'].touched) { <p class="text-xs text-red-600 mt-1">Informe o nome completo.</p> }
            </div>
            <div>
              <label class="label" for="sexo">Sexo (regras aplicáveis)</label>
              <select id="sexo" class="input" formControlName="sexo">
                <option value="F">Feminino</option><option value="M">Masculino</option><option value="N">Não informar</option>
              </select>
            </div>
            <div>
              <label class="label" for="status">Situação</label>
              <select id="status" class="input" formControlName="status"><option value="ativo">Ativo</option><option value="inativo">Inativo</option></select>
            </div>
            <div>
              <label class="label" for="role">Cargo</label>
              <input id="role" class="input" formControlName="role" />
            </div>
            <div>
              <label class="label" for="department">Departamento</label>
              <input id="department" class="input" formControlName="department" />
            </div>
            <div>
              <label class="label" for="regime">Regime de trabalho</label>
              <select id="regime" class="input" formControlName="regime">
                @for (r of regimes; track r) { <option [value]="r">{{ regimeLabel(r) }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="contractualMinutes">Carga horária semanal (horas)</label>
              <input id="contractualMinutes" type="number" step="0.25" min="1" max="44" class="input" formControlName="contractualHours" />
            </div>
            <div>
              <label class="label" for="defaultShiftId">Turno padrão</label>
              <select id="defaultShiftId" class="input" formControlName="defaultShiftId">
                @for (s of state.shifts(); track s.id) { <option [value]="s.id">{{ s.name }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="admissionDate">Data de admissão</label>
              <input id="admissionDate" type="date" class="input" formControlName="admissionDate" />
            </div>
            <div>
              <label class="label" for="collectiveAgreement">Norma coletiva (código opcional)</label>
              <input id="collectiveAgreement" class="input" formControlName="collectiveAgreement" placeholder="Ex.: CCT 2026/2027" />
            </div>
            <div class="flex items-end gap-4 pb-2" formGroupName="flags12x36">
              <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="authorized" /> 12x36 autorizado</label>
              <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="nightShift" /> Noturno</label>
            </div>
            <div class="sm:col-span-2">
              <label class="label">Dias de folga preferenciais</label>
              <div class="flex flex-wrap gap-2">
                @for (d of weekdays; track $index) {
                  <label class="text-xs px-2 py-1 border rounded-md cursor-pointer" [class.bg-indigo-50]="preferredIncludes(d)" [class.dark:bg-indigo-950]="preferredIncludes(d)">
                    <input type="checkbox" class="mr-1" [checked]="preferredIncludes(d)" (change)="togglePreferred(d)" />{{ d === 0 ? 'Dom' : WEEKDAY_SHORT[d] }}
                  </label>
                }
              </div>
            </div>
          </div>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn" (click)="cancel()">Cancelar</button>
            <button type="submit" class="btn btn-primary" [disabled]="form.invalid">Salvar</button>
          </div>
        </form>
      }

      <!-- Filters and table -->
      <div class="card overflow-hidden">
        <div class="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-3 items-center">
          <input class="input max-w-xs" placeholder="Buscar por nome, cargo ou departamento" [value]="search()" (input)="search.set($any($event.target).value)" aria-label="Buscar funcionários" />
          <select class="input max-w-[200px]" [value]="regimeFilter()" (change)="regimeFilter.set($any($event.target).value)" aria-label="Filtrar por regime">
            <option value="">Todos os regimes</option>
            @for (r of regimes; track r) { <option [value]="r">{{ regimeLabel(r) }}</option> }
          </select>
          <span class="ml-auto text-sm muted">{{ filtered().length }} de {{ state.employees().length }}</span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-600 dark:text-slate-400">
              <tr>
                <th class="text-left px-4 py-3">Nome</th>
                <th class="text-left px-4 py-3">Cargo / Depto</th>
                <th class="text-left px-4 py-3">Regime</th>
                <th class="text-left px-4 py-3">Carga</th>
                <th class="text-left px-4 py-3">Turno</th>
                <th class="text-left px-4 py-3">Situação</th>
                <th class="text-right px-4 py-3">Ações</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
              @for (e of filtered(); track e.id) {
                <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td class="px-4 py-3 font-medium">{{ e.fullName }} <span class="text-xs muted ml-1">({{ e.sexo }})</span></td>
                  <td class="px-4 py-3">{{ e.role }}<div class="text-xs muted">{{ e.department }}</div></td>
                  <td class="px-4 py-3">{{ regimeLabel(e.regime) }}</td>
                  <td class="px-4 py-3">{{ formatMinutes(e.contractualMinutes) }}</td>
                  <td class="px-4 py-3">{{ shiftName(e.defaultShiftId) }}</td>
                  <td class="px-4 py-3">
                    <span class="badge" [class.text-emerald-700]="e.status === 'ativo'" [class.text-slate-500]="e.status === 'inativo'">{{ e.status }}</span>
                  </td>
                  <td class="px-4 py-3 text-right whitespace-nowrap">
                    <button type="button" class="btn !px-2 !py-1" (click)="edit(e)" [attr.aria-label]="'Editar ' + e.fullName"><app-icon name="edit" [size]="15" /></button>
                    <button type="button" class="btn !px-2 !py-1" (click)="toggleStatus(e)" [attr.aria-label]="'Alternar situação de ' + e.fullName">{{ e.status === 'ativo' ? 'Inativar' : 'Ativar' }}</button>
                    <button type="button" class="btn btn-danger !px-2 !py-1" (click)="remove(e)" [attr.aria-label]="'Excluir ' + e.fullName"><app-icon name="trash" [size]="15" /></button>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="px-4 py-10 text-center muted">Nenhum funcionário encontrado.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Absences and unavailability -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form class="card p-5 space-y-3" [formGroup]="absenceForm" (ngSubmit)="addAbsence()">
          <h2 class="font-semibold text-sm">Registrar férias, afastamento ou indisponibilidade</h2>
          <div class="grid grid-cols-2 gap-3">
            <div class="col-span-2">
              <label class="label" for="absEmp">Funcionário</label>
              <select id="absEmp" class="input" formControlName="employeeId">
                @for (e of state.activeEmployees(); track e.id) { <option [value]="e.id">{{ e.fullName }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="absType">Tipo</label>
              <select id="absType" class="input" formControlName="type">
                <option value="ferias">Férias</option><option value="afastamento">Afastamento</option><option value="ausencia">Ausência</option><option value="folga-previa">Folga prévia</option>
              </select>
            </div>
            <div>
              <label class="label" for="absDate">Data única de indisponibilidade</label>
              <input id="absDate" type="date" class="input" formControlName="singleDate" />
            </div>
            <div>
              <label class="label" for="absStart">Início (período)</label>
              <input id="absStart" type="date" class="input" formControlName="startDate" />
            </div>
            <div>
              <label class="label" for="absEnd">Fim (período)</label>
              <input id="absEnd" type="date" class="input" formControlName="endDate" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary">Adicionar registro</button>
        </form>

        <div class="card p-5">
          <h2 class="font-semibold text-sm mb-3">Ausências e indisponibilidades ({{ state.absences().length }})</h2>
          <div class="space-y-2 max-h-64 overflow-auto">
            @for (a of state.absences(); track a.id) {
              <div class="flex items-center justify-between gap-2 text-sm border-b border-slate-100 dark:border-slate-800 pb-2">
                <div>
                  <div class="font-medium">{{ employeeName(a.employeeId) }}</div>
                  <div class="text-xs muted">{{ a.type }} · {{ a.startDate }} → {{ a.endDate }}</div>
                </div>
                <button type="button" class="btn btn-danger !px-2 !py-1" (click)="state.deleteAbsence(a.id)" aria-label="Remover registro"><app-icon name="trash" [size]="14" /></button>
              </div>
            } @empty {
              <p class="text-sm muted">Nenhum registro de ausência ou indisponibilidade.</p>
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class EmployeesComponent {
  protected readonly state = inject(AppStateService);
  private readonly employeeService = inject(EmployeeService);
  private readonly fb = inject(FormBuilder);

  readonly WEEKDAY_SHORT = WEEKDAY_SHORT;
  readonly weekdays = [0, 1, 2, 3, 4, 5, 6];
  readonly regimes: RegimeTipo[] = ['6x1', '5x2-42', '5x2-40', '12x36', 'personalizado'];
  readonly editing = signal(false);
  readonly search = signal('');
  readonly regimeFilter = signal('');
  readonly importErrors = signal<string[]>([]);
  readonly preferred = signal<number[]>([]);

  readonly form: FormGroup = this.fb.nonNullable.group({
    id: '',
    fullName: ['', [Validators.required, Validators.minLength(3)]],
    sexo: ['N' as Sexo],
    status: ['ativo' as EmployeeStatus],
    role: '',
    department: '',
    regime: ['5x2-42' as RegimeTipo],
    contractualHours: [42, [Validators.required, Validators.min(1), Validators.max(44)]],
    defaultShiftId: ['comercial'],
    admissionDate: [new Date().toISOString().slice(0, 10)],
    collectiveAgreement: '',
    flags12x36: this.fb.nonNullable.group({ authorized: false, nightShift: false }),
  });

  readonly absenceForm: FormGroup = this.fb.nonNullable.group({
    employeeId: '',
    type: ['ausencia'],
    singleDate: [new Date().toISOString().slice(0, 10)],
    startDate: [''],
    endDate: [''],
  });

  readonly filtered = computed(() => {
    const q = this.search().toLowerCase().trim();
    const r = this.regimeFilter();
    return this.state.employees().filter((e) =>
      (!q || `${e.fullName} ${e.role} ${e.department}`.toLowerCase().includes(q)) &&
      (!r || e.regime === r),
    );
  });

  constructor() {
    this.absenceForm.controls['employeeId'].setValue(this.state.activeEmployees()[0]?.id ?? '');
  }

  regimeLabel(r: RegimeTipo): string { return REGIME_LABELS[r]; }
  formatMinutes = formatMinutes;
  shiftName(id: string): string { return this.state.shifts().find((s) => s.id === id)?.name ?? id; }
  employeeName(id: string): string { return this.state.employees().find((e) => e.id === id)?.fullName ?? id; }
  preferredIncludes(d: number): boolean { return this.preferred().includes(d); }

  togglePreferred(d: number): void {
    this.preferred.update((list) => list.includes(d) ? list.filter((x) => x !== d) : [...list, d]);
  }

  startNew(): void {
    this.form.reset({
      id: '',
      fullName: '',
      sexo: 'N',
      status: 'ativo',
      role: '',
      department: '',
      regime: '5x2-42',
      contractualHours: 42,
      defaultShiftId: this.state.shifts()[0]?.id ?? 'comercial',
      admissionDate: new Date().toISOString().slice(0, 10),
      collectiveAgreement: '',
      flags12x36: { authorized: false, nightShift: false },
    });
    this.preferred.set([6, 0]);
    this.editing.set(true);
  }

  edit(emp: Employee): void {
    this.form.patchValue({
      id: emp.id,
      fullName: emp.fullName,
      sexo: emp.sexo,
      status: emp.status,
      role: emp.role,
      department: emp.department,
      regime: emp.regime,
      contractualHours: emp.contractualMinutes / 60,
      defaultShiftId: emp.defaultShiftId,
      admissionDate: emp.admissionDate,
      collectiveAgreement: emp.collectiveAgreement ?? '',
      flags12x36: { authorized: !!emp.shift12x36Authorized, nightShift: !!emp.nightShift },
    });
    this.preferred.set([...emp.preferredDaysOff]);
    this.editing.set(true);
  }

  cancel(): void { this.editing.set(false); }

  save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const existing = this.state.employees().find((e) => e.id === v.id);
    const emp: Employee = {
      id: v.id || `emp-${Date.now()}`,
      fullName: v.fullName.trim(),
      sexo: v.sexo,
      role: v.role.trim() || 'Não informado',
      department: v.department.trim() || 'Geral',
      regime: v.regime,
      contractualMinutes: Math.round(v.contractualHours * 60),
      defaultShiftId: v.defaultShiftId,
      admissionDate: v.admissionDate,
      availability: existing?.availability ?? [],
      preferredDaysOff: this.preferred(),
      status: v.status ?? existing?.status ?? 'ativo',
      collectiveAgreement: v.collectiveAgreement || undefined,
      shift12x36Authorized: v.flags12x36.authorized || undefined,
      nightShift: v.flags12x36.nightShift || undefined,
      cycleAnchorDate: existing?.cycleAnchorDate,
    };
    this.employeeService.save(emp);
    this.editing.set(false);
  }

  toggleStatus(emp: Employee): void { this.employeeService.toggleStatus(emp); }

  remove(emp: Employee): void {
    if (confirm(`Excluir definitivamente ${emp.fullName} e suas ausências associadas?`)) {
      this.employeeService.remove(emp.id);
    }
  }

  addAbsence(): void {
    const v = this.absenceForm.getRawValue();
    if (!v.employeeId) return;
    const start = v.startDate || v.singleDate;
    const end = v.endDate || v.startDate || v.singleDate;
    if (!start || !end || start > end) {
      this.state.notify('error', 'Informe um intervalo válido de datas.');
      return;
    }
    const record: AbsenceRecord = {
      id: `abs-${Date.now()}`,
      employeeId: v.employeeId,
      type: v.type,
      startDate: start,
      endDate: end,
    };
    this.state.saveAbsence(record);
    // Also register single-day restriction when a specific unavailable date is informed
    if (v.singleDate && !v.startDate && v.type === 'ausencia') {
      const emp = this.state.employees().find((e) => e.id === v.employeeId);
      if (emp) {
        this.employeeService.save({
          ...emp,
          availability: [...emp.availability.filter((r) => r.date !== v.singleDate), { date: v.singleDate, reason: 'Indisponibilidade registrada' }],
        });
      }
    }
    this.state.notify('success', 'Registro adicionado.');
  }

  async onCsv(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      this.importErrors.set(['Arquivo CSV muito grande (máx. 2 MB).']);
      return;
    }
    const text = await file.text();
    const { employees, errors } = this.employeeService.parseCsv(text);
    this.importErrors.set(errors);
    if (employees.length) this.state.importEmployees(employees);
    input.value = '';
  }
}
