import { expect, test } from '@playwright/test';

test.describe('comparativo, catálogo legal e configurações', () => {
  test('compara regimes com dados reais e exibe gráfico', async ({ page }) => {
    await page.goto('/comparativo');
    await page.getByRole('button', { name: 'Comparar cenários' }).click();
    await expect(page.getByRole('img', { name: 'Gráfico comparativo entre regimes' })).toBeVisible();
    await expect(page.getByText('Indicadores consolidados')).toBeVisible();
    await expect(page.getByText('Validação por cenário')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exportar relatório' }).click();
    expect((await downloadPromise).suggestedFilename()).toMatch(/\.csv$/);
  });

  test('exibe fontes oficiais e limitações na página de regras', async ({ page }) => {
    await page.goto('/regras');
    await expect(page.getByText(/CF.*Art\. 7º|Constituição Federal/).first()).toBeVisible();
    await expect(page.getByText(/Portaria MTE/).first()).toBeVisible();
    await expect(page.getByText(/não atesta|não substitui|não garante/i).first()).toBeVisible();
  });

  test('alterna tema e persiste preferência', async ({ page }) => {
    await page.goto('/configuracoes');
    await page.getByRole('button', { name: 'Tema escuro' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('button', { name: 'Tema claro' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });
});
