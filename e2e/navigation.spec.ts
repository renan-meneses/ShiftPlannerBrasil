import { expect, test } from '@playwright/test';

const ROUTES = [
  ['/dashboard', 'Dashboard'],
  ['/funcionarios', 'Funcionários'],
  ['/turnos', 'Turnos'],
  ['/escalas', 'Gerador de Escalas'],
  ['/comparativo', 'Comparativo de Regimes'],
  ['/dimensionamento', 'Dimensionamento de Equipes'],
  ['/historico', 'Histórico de Escalas'],
  ['/regras', 'Regras Trabalhistas'],
  ['/configuracoes', 'Configurações'],
];

test.describe('navegação e responsividade', () => {
  test('todas as rotas carregam sem erros de console', async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');
    if (testInfo.project.name === 'mobile-chromium') await page.getByRole('button', { name: 'Abrir menu' }).click();
    await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();

    for (const [path, heading] of ROUTES) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    }

    expect(errors).toEqual([]);
  });

  test('menu mobile abre e navega entre páginas', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'específico para viewport mobile');
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeVisible();
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Regras Trabalhistas' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Regras Trabalhistas' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeVisible();
  });

  test('layout desktop não apresenta rolagem horizontal', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'específico para viewport desktop');
    await page.goto('/dashboard');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
  });
});
