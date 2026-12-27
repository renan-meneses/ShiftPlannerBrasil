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
    const total = await cells.count();
    expect(total).toBeGreaterThan(20);

    const filter = page.getByRole('textbox', { name: 'Filtrar funcionário' });
    await filter.fill('MARIA');
    expect(await cells.count()).toBeLessThan(total);

    await filter.fill('');
    await page.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(page.getByRole('button', { name: 'Gerar / Regerar' })).toBeVisible();
  });
});
