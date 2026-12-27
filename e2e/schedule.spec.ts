import { expect, test } from '@playwright/test';

test.describe('geração, edição e persistência da escala', () => {
  test('gera escala, edita células, desfaz/refaz, exporta CSV e persiste após recarregar', async ({ page }) => {
    await page.goto('/escalas');
    await page.getByRole('button', { name: 'Gerar / Regerar' }).click();

    const cells = page.locator('button[aria-label*=" para "]');
    await expect(cells.first()).toBeVisible();
    expect(await cells.count()).toBeGreaterThan(20);

    const first = cells.nth(0);
    const second = cells.nth(1);
    const firstLabel = await first.getAttribute('aria-label');
    expect(firstLabel).toBeTruthy();

    await first.click();
    await second.click();
    await page.locator('button[aria-label^="Selecionar código A "]').click();
    await page.getByRole('button', { name: 'Aplicar a 2 célula(s)' }).click();

    await expect(first.locator('span').first()).toHaveText('A');
    await expect(second.locator('span').first()).toHaveText('A');

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(first.locator('span').first()).not.toHaveText('A');

    await page.getByRole('button', { name: 'Refazer' }).click();
    await expect(first.locator('span').first()).toHaveText('A');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'CSV', exact: true }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^escala-.*\.csv$/);

    await page.reload();
    const persisted = page.locator('button[aria-label*=" para "]').nth(0);
    await expect(persisted.locator('span').first()).toHaveText('A');
  });

  test('filtra funcionários e navega entre meses', async ({ page }) => {
    await page.goto('/escalas');
    await page.getByRole('button', { name: 'Gerar / Regerar' }).click();
    const cells = page.locator('button[aria-label*=" para "]');
    await expect(cells.first()).toBeVisible();
    const total = await cells.count();
    expect(total).toBeGreaterThan(20);

    const filter = page.getByRole('textbox', { name: 'Filtrar funcionário' });
    await filter.fill('MARIA');
    await expect(cells).toHaveCount(0);

    await filter.fill('');
    await page.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(page.getByRole('heading', { name: /^Nenhuma escala para/ })).toBeVisible();
  });

  test('dashboard desenha todos os gráficos após gerar a escala', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Gerar escala do mês' }).click();
    await expect(page.locator('canvas')).toHaveCount(5);
    // Um canvas que o Chart.js não inicializou não recebe estilo de exibição.
    await expect(page.locator('canvas[style*="display: block"]')).toHaveCount(5);
    expect(errors).toEqual([]);
  });

  test('seletores refletem a configuração usada na geração', async ({ page }) => {
    await page.goto('/escalas');
    await expect(page.getByLabel('Regime', { exact: true })).toHaveValue('5x2-42');
    await expect(page.getByLabel('Preset do setor')).toHaveValue('comercio-varejo');
  });

  test('gera cenário comparativo e o reabre pelo histórico', async ({ page }) => {
    await page.goto('/escalas');
    await page.getByLabel('Cenário').selectOption('comparativo');
    await page.getByRole('button', { name: 'Gerar / Regerar' }).click();
    await expect(page.locator('button[aria-label*=" para "]').first()).toBeVisible();
    await page.getByLabel('Cenário').selectOption('vigente');
    await page.getByLabel('Preset do setor').selectOption('ti-escritorio');
    await page.getByLabel('Regime', { exact: true }).selectOption('5x2-40');
    await expect(page.getByRole('heading', { name: /^Nenhuma escala para/ })).toBeVisible();

    await page.goto('/historico');
    await page.getByRole('button', { name: 'Abrir no gerador' }).click();
    await expect(page).toHaveURL(/\/escalas$/);
    await expect(page.getByLabel('Cenário')).toHaveValue('comparativo');
    await expect(page.getByLabel('Preset do setor')).toHaveValue('comercio-varejo');
    await expect(page.getByLabel('Regime', { exact: true })).toHaveValue('5x2-42');
    await expect(page.locator('button[aria-label*=" para "]').first()).toBeVisible();
  });
});
