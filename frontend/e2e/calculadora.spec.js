import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos } from './helpers/auth';

test.describe('Atividros E2E — Calculadora Unificada', () => {
  test('calcula Quadro Sob Medida completo com paspatour, 2 molduras, vidro, fundo e mão de obra', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
    await expect(page).toHaveURL(/\/calculadora/);

    // Aguarda carregamento do catálogo inicial
    await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');

    await page.getByLabel(/largura obra/i).fill('50');
    await page.getByLabel(/altura obra/i).fill('40');
    await page.getByLabel(/quantidade/i).fill('2');

    // Ativa Paspatour (5cm)
    await page.getByLabel(/usar paspatour/i).check();
    await page.getByLabel(/borda \(cm\)/i).fill('5');
    await expect(page.getByLabel(/opção na tabela de paspatour/i)).not.toHaveValue('');

    // Adiciona 2 camadas de moldura
    await page.getByRole('button', { name: /adicionar moldura/i }).click();
    await page.getByLabel(/moldura camada 1/i).selectOption({ index: 1 });
    await page.getByRole('button', { name: /adicionar moldura/i }).click();
    await page.getByLabel(/moldura camada 2/i).selectOption({ index: 2 });

    // Seleciona fundo e mão de obra
    await page.locator('#calc-fundo-tipo').selectOption({ index: 1 });
    await page.locator('#calc-mao-obra').fill('25');

    const respPromise = page.waitForResponse(
      (resp) => resp.url().includes('/calculadora/quadro') && resp.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /calcular orçamento/i }).click();
    const resp = await respPromise;
    expect(resp.status()).toBe(200);
    const body = await resp.json();

    // Obra 50x40 + paspatour 5cm (10cm cada eixo) = vidro/fundo 60x50cm (0.3000 m²)
    expect(body.dimensoes.vidro.largura).toBe('60.00');
    expect(body.dimensoes.vidro.altura).toBe('50.00');
    expect(body.dimensoes.molduras).toHaveLength(2);

    await expect(page.getByText(/Total Sugerido \(2 unidades\)/i)).toBeVisible();
    await expect(page.getByText(/Dimensões Propagadas/i)).toBeVisible();
    await expect(page.getByText(/60\.00 × 50\.00 cm/i).first()).toBeVisible();
    await expect(page.getByText(/Moldura 1/i)).toBeVisible();
    await expect(page.getByText(/Moldura 2/i)).toBeVisible();
    await expect(page.getByText(/Quadro Final:/i)).toBeVisible();
    await expect(page.getByText(/Mão de obra \(1 un\)/i)).toBeVisible();

    // Testa botão Limpar Simulação
    await page.getByRole('button', { name: /limpar simulação/i }).click();
    await expect(page.getByText(/pronto para calcular/i)).toBeVisible();

    monitor.assertSemErros();
  });

  test('calcula Quadro Sob Medida sem moldura e sem fundo (apenas vidro)', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
    await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');

    await page.getByLabel(/largura obra/i).fill('50');
    await page.getByLabel(/altura obra/i).fill('40');
    await page.locator('#calc-fundo-tipo').selectOption('');

    const respPromise = page.waitForResponse(
      (resp) => resp.url().includes('/calculadora/quadro') && resp.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /calcular orçamento/i }).click();
    const resp = await respPromise;
    expect(resp.status()).toBe(200);

    await expect(page.getByText(/unitário sugerido:/i)).toBeVisible();
    await expect(page.getByText(/50\.00 × 40\.00 cm/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /adicionar ao pedido/i })).toBeVisible();

    monitor.assertSemErros();
  });

  test('calcula Vidro / Espelho Avulso aplicando área mínima comercial de 0.2500 m²', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
    await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');

    await page.getByRole('button', { name: /vidro \/ espelho avulso/i }).click();
    await page.getByLabel(/largura \(cm\)/i).fill('30');
    await page.getByLabel(/altura \(cm\)/i).fill('30');

    const respPromise = page.waitForResponse(
      (resp) => resp.url().includes('/calculadora/vidro-avulso') && resp.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /calcular orçamento/i }).click();
    const resp = await respPromise;
    expect(resp.status()).toBe(200);
    const body = await resp.json();

    expect(Number(body.areas.area_real_m2)).toBeCloseTo(0.09, 4);
    expect(Number(body.areas.area_cobrada_vidro_m2)).toBeCloseTo(0.25, 4);

    await expect(page.getByText(/área mínima cobrada \(vidro\):/i)).toBeVisible();
    await expect(page.getByText(/0,2500 m²/i)).toBeVisible();

    monitor.assertSemErros();
  });

  test('Issue #25: exibe Total Sugerido com fonte sans-serif e dígitos tabulares', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
    await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');

    await page.getByLabel(/largura obra/i).fill('50');
    await page.getByLabel(/altura obra/i).fill('40');
    await page.getByRole('button', { name: /calcular orçamento/i }).click();

    const totalValor = page.locator('.at-calc-result-total__valor');
    await expect(totalValor).toBeVisible();

    const estilo = await totalValor.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return {
        fontFamily: cs.fontFamily,
        fontVariantNumeric: cs.fontVariantNumeric,
      };
    });

    expect(estilo.fontFamily.toLowerCase()).not.toContain('playfair');
    expect(estilo.fontFamily.toLowerCase()).toContain('plus jakarta sans');
    expect(estilo.fontVariantNumeric).toContain('tabular-nums');

    monitor.assertSemErros();
  });
});
