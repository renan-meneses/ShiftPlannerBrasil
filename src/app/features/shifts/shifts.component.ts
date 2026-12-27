import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AppStateService } from '../../core/services/app-state.service';
import { Shift } from '../../domain/models/domain.models';
import { shiftDurationMinutes } from '../../domain/rules/regime-resolver';
import { WEEKDAY_SHORT } from '../../shared/utils/date.utils';
import { IconComponent } from '../../shared/components/icon.component';
import { formatHour, formatMinutes } from '../../shared/utils/date.utils';

@Component({
  selector: 'app-shifts',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Turnos</h1>
          <p class="text-sm muted mt-1">Durações calculadas em minutos inteiros. Turnos noturnos podem atravessar a meia-noite.</p>
        </div>
        <button type="button" class="btn btn-primary" (click)="startNew()"><app-icon name="plus" [size]="16" /> Novo turno</button>
      </div>

      @if (editing()) {
        <form class="card p-5" [formGroup]="form" (ngSubmit)="save()">
          <div class="flex items-center justify-between mb-4">
            <h2 class="font-semibold">{{ form.controls['id'].value ? 'Editar turno' : 'Novo turno' }}</h2>
            <button type="button" class="btn !px-2" (click)="editing.set(false)" aria-label="Fechar"><app-icon name="x" /></button>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="sm:col-span-2">
              <label class="label" for="shiftName">Nome do turno *</label>
              <input id="shiftName" class="input" formControlName="name" required maxlength="80" />
            </div>
            <div>
              <label class="label" for="start">Início</label>
              <input id="start" type="time" class="input" formControlName="start" required />
            </div>
            <div>
              <label class="label" for="end">Término</label>
              <input id="end" type="time" class="input" formControlName="end" required />
            </div>
            <div>
              <label class="label" for="break">Intervalo (minutos)</label>
              <input id="break" type="number" min="0" max="240" class="input" formControlName="breakMinutes" />
            </div>
            <div>
              <label class="label" for="coverage">Cobertura mínima</label>
              <input id="coverage" type="number" min="0" max="100" class="input" formControlName="minCoverage" />
            </div>
            <div>
              <label class="label" for="color">Cor de identificação</label>
              <input id="color" type="color" class="input !h-10 !p-1" formControlName="color" />
            </div>
            <div class="flex items-center">
              <div class="text-sm">
                <div class="muted text-xs">Duração efetiva</div>
                <div class="font-bold text-lg">{{ durationLabel() }}</div>
                @if (isOvernight()) { <span class="badge text-purple-700 bg-purple-50 dark:text-purple-300 dark:bg-purple-950">Atravessa meia-noite</span> }
              </div>
            </div>
          </div>
          <div class="mt-4">
            <div class="label">Dias de funcionamento</div>
            <div class="flex flex-wrap gap-2">
              @for (d of weekdays; track d) {
                <label class="text-xs px-2.5 py-1.5 border rounded-md cursor-pointer" [class.bg-indigo-50]="operatingDays().includes(d)" [class.dark:bg-indigo-950]="operatingDays().includes(d)">
                  <input type="checkbox" class="mr-1" [checked]="operatingDays().includes(d)" (change)="toggleDay(d)" />{{ WEEKDAY_SHORT[d] }}
                </label>
              }
            </div>
          </div>
          <div class="mt-5 flex justify-end gap-2">
            <button type="button" class="btn" (click)="editing.set(false)">Cancelar</button>
            <button type="submit" class="btn btn-primary" [disabled]="form.invalid || duration() <= 0">Salvar turno</button>
          </div>
        </form>
      }

      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        @for (s of state.shifts(); track s.id) {
          <div class="card p-5">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2.5">
                <span class="w-3 h-3 rounded-full" [style.background]="s.color" aria-hidden="true"></span>
                <h2 class="font-semibold">{{ s.name }}</h2>
              </div>
              <div class="flex gap-1">
                <button type="button" class="btn !px-2 !py-1" (click)="edit(s)" [attr.aria-label]="'Editar ' + s.name"><app-icon name="edit" [size]="14" /></button>
                <button type="button" class="btn btn-danger !px-2 !py-1" (click)="remove(s)" [attr.aria-label]="'Excluir ' + s.name"><app-icon name="trash" [size]="14" /></button>
              </div>
            </div>
            <div class="mt-3 text-sm space-y-1">
              <div>{{ formatHour(s.startMinute) }} → {{ formatHour(s.endMinute) }} @if (s.isOvernight || s.endMinute <= s.startMinute) { <span class="text-xs text-purple-600 dark:text-purple-400">(+1 dia)</span> }</div>
              <div class="muted">Intervalo {{ s.breakMinutes }} min · Efetivo <strong>{{ formatMinutes(effective(s)) }}</strong></div>
              <div class="muted">Cobertura mínima: {{ s.minCoverage }} · {{ dayList(s.operatingDays) }}</div>
            </div>
          </div>
        }
      </div>
    </div>
  `,
})
export class ShiftsComponent {
  protected readonly state = inject(AppStateService);
  private readonly fb = inject(FormBuilder);
  readonly WEEKDAY_SHORT = WEEKDAY_SHORT;
  readonly weekdays = [0, 1, 2, 3, 4, 5, 6];
  readonly editing = signal(false);
  readonly operatingDays = signal<number[]>([1, 2, 3, 4, 5]);

  readonly form: FormGroup = this.fb.nonNullable.group({
    id: '',
    name: ['', Validators.required],
    start: ['08:00', Validators.required],
    end: ['17:00', Validators.required],
    breakMinutes: [60, [Validators.required, Validators.min(0)]],
    minCoverage: [1, [Validators.required, Validators.min(0)]],
    color: ['#4F46E5'],
  });

  readonly duration = computed(() => {
    const v = this.form.getRawValue();
    return shiftDurationMinutes(toMinutes(v.start), toMinutes(v.end), Number(v.breakMinutes));
  });
  readonly durationLabel = computed(() => formatMinutes(this.duration()));
  readonly isOvernight = computed(() => {
    const v = this.form.getRawValue();
    return toMinutes(v.end) <= toMinutes(v.start);
  });

  formatHour = formatHour;
  formatMinutes = formatMinutes;
  effective(s: Shift): number { return shiftDurationMinutes(s.startMinute, s.endMinute, s.breakMinutes); }
  dayList(days: number[]): string {
    return days.length === 7 ? 'Todos os dias' : days.map((d) => WEEKDAY_SHORT[d]).join(', ');
  }

  toggleDay(d: number): void {
    this.operatingDays.update((list) => list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort());
  }

  startNew(): void {
    this.form.reset({ id: '', name: '', start: '08:00', end: '17:00', breakMinutes: 60, minCoverage: 1, color: '#4F46E5' });
    this.operatingDays.set([1, 2, 3, 4, 5]);
    this.editing.set(true);
  }

  edit(s: Shift): void {
    this.form.patchValue({
      id: s.id,
      name: s.name,
      start: formatHour(s.startMinute),
      end: formatHour(s.endMinute),
      breakMinutes: s.breakMinutes,
      minCoverage: s.minCoverage,
      color: s.color,
    });
    this.operatingDays.set([...s.operatingDays]);
    this.editing.set(true);
  }

  save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const startMinute = toMinutes(v.start);
    const endMinute = toMinutes(v.end);
    const shift: Shift = {
      id: v.id || `shift-${Date.now()}`,
      name: v.name.trim(),
      startMinute,
      endMinute,
      breakMinutes: Number(v.breakMinutes),
      color: v.color,
      minCoverage: Number(v.minCoverage),
      operatingDays: [...this.operatingDays()].sort(),
      isOvernight: endMinute <= startMinute,
    };
    this.state.saveShift(shift);
    if (!v.id) this.state.updateConfig({ shiftIds: [...this.state.config().shiftIds, shift.id] });
    this.editing.set(false);
  }

  remove(s: Shift): void {
    if (confirm(`Excluir o turno "${s.name}"? Ele será removido da configuração e da cobertura.`)) {
      this.state.deleteShift(s.id);
    }
  }
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
