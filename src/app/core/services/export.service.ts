import { Injectable } from '@angular/core';
import * as XLSX from 'xlsx';
import { CELL_LABELS, REGIME_LABELS } from '../../domain/enums/regime.enum';
import {
  Employee,
  EmployeeScheduleSummary,
  Schedule,
  Shift,
  ValidationResult,
  ComparisonScenario,
} from '../../domain/models/domain.models';
import { monthDays } from '../../shared/utils/date.utils';

export interface ComplianceReportInput {
  schedule: Schedule;
  employees: Employee[];
  shifts: Shift[];
  validation: ValidationResult;
  summaries: EmployeeScheduleSummary[];
}

/** Neutralises CSV formula injection (Excel/LibreOffice). */
export function sanitizeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function headerBlock(schedule: Schedule): string[][] {
  return [
    ['Shift Planner Brasil — Relatório de Escala'],
    ['Período', schedule.config.month],
    ['Regime', REGIME_LABELS[schedule.config.regime]],
    ['Setor', schedule.config.sector],
    ['Cenário', schedule.config.scenarioKind],
    ['Gerado em', new Date().toLocaleString('pt-BR')],
    ['Status', schedule.status],
    ['Observação', 'Ferramenta de planejamento. Não atesta conformidade jurídica integral; verifique normas coletivas e categorias específicas.'],
    [],
  ];
}

@Injectable({ providedIn: 'root' })
export class ExportService {
  exportScheduleCsv(schedule: Schedule, employees: Employee[], shifts: Shift[], validation: ValidationResult): void {
    if (!schedule) return;
    const dates = monthDays(schedule.config.month);
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const cellOf = new Map(schedule.cells.map((c) => [`${c.employeeId}|${c.date}`, c]));

    const rows: string[][] = [
      ...headerBlock(schedule),
      ['Funcionário', 'Cargo', 'Departamento', 'Regime', ...dates, 'Horas', 'Folgas', 'Violações'],
    ];
    for (const e of employees.filter((x) => schedule.cells.some((c) => c.employeeId === x.id))) {
      const cells = dates.map((d) => cellOf.get(`${e.id}|${d}`));
      const hours = Math.round(cells.reduce((s, c) => s + (c?.minutes ?? 0), 0) / 60 * 10) / 10;
      const off = cells.filter((c) => c?.code === 'F' || c?.code === 'FD').length;
      const violations = validation.issues.filter((i) => i.employeeId === e.id && i.severity === 'violacao').length;
      rows.push([
        e.fullName,
        e.role,
        e.department,
        REGIME_LABELS[e.regime],
        ...cells.map((c) => c ? `${c.code}${c.shiftId ? ` (${shiftById.get(c.shiftId)?.name ?? c.shiftId})` : ''}${c.locked ? ' [B]' : ''}` : ''),
        String(hours),
        String(off),
        String(violations),
      ]);
    }
    rows.push([], ['Alertas e pendências']);
    rows.push(['Severidade', 'Funcionário', 'Data/Período', 'Regra', 'Descrição', 'Referência', 'Sugestão']);
    for (const issue of validation.issues) {
      rows.push([issue.severity, issue.employeeName ?? 'Operação', issue.date ?? issue.period ?? '', issue.ruleId, issue.description, issue.legalReference, issue.suggestion]);
    }
    const csv = '\uFEFF' + rows.map((r) => r.map(sanitizeCsvCell).join(';')).join('\r\n');
    download(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `escala-${schedule.config.month}.csv`);
  }

  exportScheduleXlsx(schedule: Schedule, employees: Employee[], shifts: Shift[], validation: ValidationResult): void {
    const dates = monthDays(schedule.config.month);
    const cellOf = new Map(schedule.cells.map((c) => [`${c.employeeId}|${c.date}`, c]));
    const shiftById = new Map(shifts.map((s) => [s.id, s]));
    const grid = employees
      .filter((e) => schedule.cells.some((c) => c.employeeId === e.id))
      .map((e) => {
        const cells = dates.map((d) => cellOf.get(`${e.id}|${d}`));
        return {
          Funcionário: e.fullName,
          Cargo: e.role,
          Departamento: e.department,
          Regime: REGIME_LABELS[e.regime],
          ...Object.fromEntries(dates.map((d, i) => {
            const c = cells[i];
            return [d, c ? `${c.code}${c.shiftId ? ` · ${shiftById.get(c.shiftId)?.name ?? c.shiftId}` : ''}${c.locked ? ' 🔒' : ''}` : ''];
          })),
          'Horas': Math.round(cells.reduce((s, c) => s + (c?.minutes ?? 0), 0) / 60 * 10) / 10,
          'Folgas': cells.filter((c) => c?.code === 'F' || c?.code === 'FD').length,
        };
      });
    const issues = validation.issues.map((i) => ({
      Severidade: i.severity,
      Funcionário: i.employeeName ?? 'Operação',
      Data: i.date ?? '',
      Período: i.period ?? '',
      Regra: i.ruleId,
      Descrição: i.description,
      Referência: i.legalReference,
      Sugestão: i.suggestion,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(grid), 'Escala');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(issues), 'Validações');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(
      headerBlock(schedule).filter((r) => r.length).map((r) => ({ Campo: r[0], Valor: r[1] ?? '' })),
    ), 'Metadados');
    XLSX.writeFile(wb, `escala-${schedule.config.month}.xlsx`);
  }

  exportComplianceReport(input: ComplianceReportInput): void {
    const { schedule, validation, summaries, employees, shifts } = input;
    this.exportScheduleCsv(schedule, employees, shifts, validation);
    const lines = [
      'RELATÓRIO DE CONFORMIDADE — SHIFT PLANNER BRASIL',
      `Período: ${schedule.config.month}`,
      `Regime: ${REGIME_LABELS[schedule.config.regime]} | Setor: ${schedule.config.sector}`,
      `Gerado em: ${new Date().toLocaleString('pt-BR')}`,
      `Status das validações: ${validation.status}`,
      `Regras verificadas: ${validation.checkedRules.join(', ') || 'nenhuma'}`,
      `Regras pendentes: ${validation.pendingRules.join(', ') || 'nenhuma'}`,
      '',
      'RESUMO INDIVIDUAL',
      ...summaries.map((s) => `${s.employeeName}: ${Math.round(s.workedMinutes / 60)}h | ${s.workedDays} dias | ${s.offDays} folgas | ${s.sundayDaysOff} domingos de folga | ${s.violations} violações | ${s.pending} pendências`),
      '',
      'OCORRÊNCIAS',
      ...validation.issues.map((i) => `[${i.severity.toUpperCase()}] ${i.employeeName ?? 'Operação'} | ${i.date ?? i.period ?? '-'} | ${i.ruleId}: ${i.description} | Ref: ${i.legalReference} | Correção: ${i.suggestion}`),
      '',
      'ALERTA: Esta ferramenta apoia o planejamento e não substitui análise jurídica nem verificação de convenções/acordos coletivos.',
    ];
    download(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }), `relatorio-conformidade-${schedule.config.month}.txt`);
  }

  exportComparisonReport(scenarios: ComparisonScenario[], month: string): void {
    const rows: string[][] = [
      ['Shift Planner Brasil — Relatório Comparativo entre Regimes'],
      ['Período', month],
      ['Gerado em', new Date().toLocaleString('pt-BR')],
      ['Nota', 'Mesmos funcionários, período e demanda. Cenários comparativos, não atestam conformidade jurídica.'],
      [],
      ['Regime', 'Horas trabalhadas', 'Dias trabalhados', 'Folgas', 'Domingos de folga', 'Horas extras', 'Cobertura %', 'Contratações estimadas', 'Violações', 'Atenções', 'Pendências'],
      ...scenarios.map((s) => [
        s.label,
        String(s.summary.workedHours),
        String(s.summary.workedDays),
        String(s.summary.daysOff),
        String(s.summary.sundaysOff),
        String(s.summary.overtimeHours),
        String(s.summary.coveragePercent),
        String(s.summary.estimatedHires),
        String(s.summary.violations),
        String(s.summary.attentions),
        String(s.summary.pending),
      ]),
      [],
      ['Individual por colaborador'],
      ['Regime', 'Funcionário', 'Horas', 'Dias', 'Folgas', 'Domingos de folga', 'Violações'],
      ...scenarios.flatMap((s) => s.perEmployee.map((e) => [
        s.label, e.employeeName, String(Math.round(e.workedMinutes / 60)), String(e.workedDays), String(e.offDays), String(e.sundayDaysOff), String(e.violations),
      ])),
    ];
    download(new Blob(['\uFEFF' + rows.map((r) => r.map(sanitizeCsvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `comparativo-regimes-${month}.csv`);
  }

  exportJsonBackup(json: string): void {
    download(new Blob([json], { type: 'application/json;charset=utf-8' }), `shift-planner-backup-${new Date().toISOString().slice(0, 10)}.json`);
  }

  print(): void {
    window.print();
  }

  legend(): string {
    return Object.entries(CELL_LABELS).map(([k, v]) => `${k} = ${v}`).join(' · ');
  }
}
