import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { ExportService, sanitizeCsvCell } from './export.service';
import { computeEmployeeSummaries } from '../../domain/algorithms/schedule-metrics';
import { SHIFTS, makeConfig, makeEmployee, makeSchedule, makeCells } from '../../testing/fixtures';
import { validateSchedule } from '../../domain/validators/schedule-validator';

vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return { ...actual, writeFile: vi.fn() };
});

describe('sanitizeCsvCell — proteção contra injeção de fórmula', () => {
  it('neutraliza prefixos perigosos e escapa aspas', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("\"'=SUM(A1:A2)\"");
    expect(sanitizeCsvCell('+cmd')).toBe("\"'+cmd\"");
    expect(sanitizeCsvCell('-2+3')).toBe("\"'-2+3\"");
    expect(sanitizeCsvCell('@HYPERLINK("x")')).toBe("\"'@HYPERLINK(\"\"x\"\")\"");
    expect(sanitizeCsvCell('Ana "A" Silva')).toBe('"Ana ""A"" Silva"');
    expect(sanitizeCsvCell(null)).toBe('""');
  });
});

describe('ExportService — CSV, XLSX, relatórios e backup', () => {
  const captured: string[] = [];
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(XLSX.writeFile).mockClear();
    captured.length = 0;
  });

  function captureDownloads() {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) {
        void blob.arrayBuffer().then((buf) => captured.push(decoder.decode(buf)));
      }
      return 'blob:mock';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  }

  async function flush() {
    await new Promise((r) => setTimeout(r, 20));
  }

  it('exporta CSV com BOM, legenda e células sanitizadas', async () => {
    captureDownloads();
    const emp = makeEmployee({ fullName: '=HYPERLINK("evil")' });
    const config = makeConfig({ month: '2027-01' });
    const cells = makeCells('e1', '2027-01', 'F');
    const schedule = makeSchedule(config, cells);
    const validation = validateSchedule({ schedule, employees: [emp], shifts: SHIFTS });
    new ExportService().exportScheduleCsv(schedule, [emp], SHIFTS, validation);
    await flush();
    expect(captured).toHaveLength(1);
    expect(captured[0].startsWith('\uFEFF')).toBe(true);
    expect(captured[0]).toContain("\"'=HYPERLINK(\"\"evil\"\")\"");
    expect(captured[0]).toContain('"Funcionário";"Cargo";"Departamento"');
  });

  it('exporta XLSX com abas de escala, validações e metadados', () => {
    captureDownloads();
    const emp = makeEmployee();
    const schedule = makeSchedule(makeConfig({ month: '2027-01' }), makeCells('e1', '2027-01', 'F'));
    const validation = validateSchedule({ schedule, employees: [emp], shifts: SHIFTS });
    new ExportService().exportScheduleXlsx(schedule, [emp], SHIFTS, validation);
    expect(XLSX.writeFile).toHaveBeenCalledOnce();
    const [wb, filename] = vi.mocked(XLSX.writeFile).mock.calls[0];
    expect(filename).toBe('escala-2027-01.xlsx');
    expect(wb.SheetNames).toEqual(['Escala', 'Validações', 'Metadados']);
  });

  it('exporta relatório de conformidade e comparativo com dados reais', async () => {
    captureDownloads();
    const service = new ExportService();
    const emp = makeEmployee();
    const schedule = makeSchedule(makeConfig({ month: '2027-01' }), makeCells('e1', '2027-01', 'F'));
    const validation = validateSchedule({ schedule, employees: [emp], shifts: SHIFTS });
    const summaries = computeEmployeeSummaries(schedule, [emp], SHIFTS, validation);
    service.exportComplianceReport({ schedule, employees: [emp], shifts: SHIFTS, validation, summaries });
    service.exportComparisonReport([], '2027-01');
    await flush();
    expect(captured).toHaveLength(3);
    expect(captured[1]).toContain('RELATÓRIO DE CONFORMIDADE');
    expect(captured[1]).toContain('não substitui análise jurídica');
    expect(captured[2]).toContain('Relatório Comparativo entre Regimes');
  });

  it('exporta backup JSON e imprime', () => {
    captureDownloads();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const service = new ExportService();
    service.exportJsonBackup('{"schemaVersion":2}');
    service.print();
    expect(print).toHaveBeenCalledOnce();
    expect(service.legend()).toContain('T = Trabalho');
  });
});
