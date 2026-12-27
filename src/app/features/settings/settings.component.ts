import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AppStateService } from '../../core/services/app-state.service';
import { SCHEMA_VERSION, StorageService } from '../../core/storage/storage.service';
import { ExportService } from '../../core/services/export.service';
import { IconComponent } from '../../shared/components/icon.component';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-6 max-w-3xl">
      <div>
        <h1 class="text-2xl font-bold tracking-tight">Configurações</h1>
        <p class="text-sm muted mt-1">Preferências, backup e privacidade dos dados</p>
      </div>

      <div class="card p-5 border-indigo-200 bg-indigo-50/50 dark:bg-indigo-950/30 text-sm">
        <div class="font-semibold">Armazenamento local e LGPD</div>
        <p class="mt-1">Todos os dados permanecem exclusivamente neste navegador (LocalStorage), sem sincronização entre dispositivos, sem backend e sem autenticação. Cadastre apenas dados estritamente necessários ao planejamento de escalas; não informe CPF, salário ou dados sensíveis.</p>
        <p class="mt-1 text-xs muted">Schema v{{ schemaVersion }} · {{ state.storageError() ? 'Erro de armazenamento detectado' : 'Armazenamento operacional' }}</p>
      </div>

      <section class="card p-5 space-y-4">
        <h2 class="font-semibold text-sm">Aparência</h2>
        <div class="flex flex-wrap gap-3">
          <button type="button" class="btn" [class.btn-primary]="state.preferences().theme === 'light'" (click)="state.setTheme('light')">☀️ Tema claro</button>
          <button type="button" class="btn" [class.btn-primary]="state.preferences().theme === 'dark'" (click)="state.setTheme('dark')">🌙 Tema escuro</button>
        </div>
        <div>
          <label class="label" for="density">Densidade da interface</label>
          <select id="density" class="input !w-56" [value]="state.preferences().density" (change)="state.updatePreferences({ density: $any($event.target).value })">
            <option value="comfortable">Confortável</option><option value="compact">Compacta</option>
          </select>
        </div>
      </section>

      <section class="card p-5 space-y-3">
        <h2 class="font-semibold text-sm">Backup e restauração</h2>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-primary" (click)="backup()"><app-icon name="download" [size]="16" /> Exportar backup JSON</button>
          <label class="btn cursor-pointer"><app-icon name="upload" [size]="16" /> Importar backup JSON
            <input type="file" accept=".json,application/json" class="hidden" (change)="restore($event)" />
          </label>
          <button type="button" class="btn" (click)="exporter.print()"><app-icon name="printer" [size]="16" /> Imprimir / PDF</button>
        </div>
        @if (importError()) {
          <div role="alert" class="text-sm text-red-600 dark:text-red-400">{{ importError() }}</div>
        }
        <p class="text-xs muted">Backups incluem funcionários, turnos, configurações, escalas, ausências e cenários comparativos. Arquivos importados são validados e migrados conforme a versão do schema.</p>
      </section>

      <section class="card p-5 space-y-3">
        <h2 class="font-semibold text-sm">Dados de demonstração e exclusão definitiva</h2>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn" (click)="resetDemo()">Restaurar dados de demonstração</button>
          <button type="button" class="btn btn-danger" (click)="wipe()"><app-icon name="trash" [size]="16" /> Excluir todos os dados locais</button>
        </div>
        <p class="text-xs muted">A exclusão definitiva remove funcionários, turnos, escalas e preferências deste navegador e não pode ser desfeita sem um backup.</p>
      </section>
    </div>
  `,
})
export class SettingsComponent {
  protected readonly state = inject(AppStateService);
  protected readonly storage = inject(StorageService);
  readonly schemaVersion = SCHEMA_VERSION;
  protected readonly exporter = inject(ExportService);
  readonly importError = signal<string | null>(null);

  backup(): void {
    this.exporter.exportJsonBackup(this.storage.exportBackup(this.state.exportSnapshot()));
  }

  async restore(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { this.importError.set('Arquivo de backup muito grande (máx. 10 MB).'); return; }
    try {
      const state = this.storage.parseBackup(await file.text());
      this.importError.set(null);
      this.state.restoreState(state);
    } catch (e) {
      this.importError.set(`Backup inválido: ${e instanceof Error ? e.message : 'erro desconhecido'}`);
    }
    input.value = '';
  }

  resetDemo(): void {
    if (confirm('Substituir os dados atuais pelos dados fictícios de demonstração? Recomenda-se exportar um backup antes.')) {
      this.state.resetDemo();
    }
  }

  wipe(): void {
    if (confirm('EXCLUIR DEFINITIVAMENTE todos os dados locais deste navegador? Esta ação não pode ser desfeita.')) {
      this.storage.clear();
      this.state.resetDemo();
      this.state.notify('info', 'Dados locais excluídos e estado inicial restaurado.');
    }
  }
}
