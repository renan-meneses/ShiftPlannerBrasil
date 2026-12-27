import { inject, Injectable } from '@angular/core';
import { Employee } from '../../domain/models/domain.models';
import { AppStateService } from './app-state.service';

@Injectable({ providedIn: 'root' })
export class EmployeeService {
  private readonly state = inject(AppStateService);

  all() {
    return this.state.employees;
  }

  active() {
    return this.state.activeEmployees;
  }

  save(employee: Employee): void {
    this.state.saveEmployee(employee);
  }

  remove(id: string): void {
    this.state.deleteEmployee(id);
  }

  toggleStatus(employee: Employee): void {
    this.state.saveEmployee({ ...employee, status: employee.status === 'ativo' ? 'inativo' : 'ativo' });
  }

  /** Parses a UTF-8 CSV with semicolon or comma separators; validates required fields. */
  parseCsv(text: string): { employees: Employee[]; errors: string[] } {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length);
    if (lines.length < 2) return { employees: [], errors: ['CSV vazio ou sem linha de dados.'] };
    const sep = lines[0].includes(';') ? ';' : ',';
    const header = lines[0].split(sep).map((h) => h.trim().toLowerCase());
    const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
    const idxName = col('nome', 'nome completo', 'fullname');
    if (idxName < 0) return { employees: [], errors: ['Coluna "nome" obrigatória não encontrada.'] };
    const idxSexo = col('sexo', 'genero', 'gênero');
    const idxRole = col('cargo', 'role');
    const idxDept = col('departamento', 'department');
    const idxRegime = col('regime');
    const idxMinutes = col('carga horária', 'carga horaria', 'contractualminutes');
    const idxShift = col('turno', 'shiftid');

    const employees: Employee[] = [];
    const errors: string[] = [];
    lines.slice(1).forEach((line, i) => {
      const parts = line.split(sep).map((p) => p.trim().replace(/^"|"$/g, ''));
      const fullName = parts[idxName] ?? '';
      if (!fullName || fullName.length > 120) {
        errors.push(`Linha ${i + 2}: nome inválido.`);
        return;
      }
      const rawRegime = parts[idxRegime] ?? '5x2-42';
      const regime = (['6x1', '5x2-42', '5x2-40', '12x36', 'personalizado'].includes(rawRegime) ? rawRegime : '5x2-42') as Employee['regime'];
      const rawMinutes = Number(parts[idxMinutes] ?? (regime === '6x1' ? 2640 : regime === '5x2-42' ? 2520 : 2400));
      employees.push({
        id: `imp-${Date.now()}-${i}`,
        fullName,
        sexo: ['F', 'M', 'N'].includes(parts[idxSexo] ?? '') ? (parts[idxSexo] as Employee['sexo']) : 'N',
        role: parts[idxRole] || 'Não informado',
        department: parts[idxDept] || 'Geral',
        regime,
        contractualMinutes: Number.isFinite(rawMinutes) && rawMinutes > 0 && rawMinutes <= 2640 ? Math.round(rawMinutes) : 2400,
        defaultShiftId: parts[idxShift] || this.state.shifts()[0]?.id || 'comercial',
        admissionDate: new Date().toISOString().slice(0, 10),
        availability: [],
        preferredDaysOff: [6, 0],
        status: 'ativo',
      });
    });
    return { employees, errors };
  }
}
