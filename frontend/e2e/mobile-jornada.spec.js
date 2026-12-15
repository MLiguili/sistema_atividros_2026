import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos, navegarPeloMenu } from './helpers/auth';

test.describe('Atividros E2E — Jornada Mobile (390x844)', () => {
  test('Issue #22 e #28: login mobile abre Calculadora, navega para Painel Geral via drawer e lista sem overflow horizontal', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    // Issue #22: mobile inicia na Calculadora e exibe botão de menu
    await expect(page).toHaveURL(/\/calculadora/);
    const btnMenu = page.getByRole('button', { name: /abrir menu/i });
    await expect(btnMenu).toBeVisible();

    // Abre drawer, confirma botão Fechar menu e navega para /dashboard sem loop de redirect
    await btnMenu.click();
    await expect(page.locator('#at-sidebar-nav').getByRole('button', { name: /fechar menu/i })).toBeVisible();
    await page.getByRole('navigation', { name: /menu principal/i }).getByRole('link', { name: /painel geral/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: /painel geral/i })).toBeVisible();

    // Volta para Calculadora via drawer e executa simulação simples sem moldura/fundo
    await navegarPeloMenu(page, /calculadora/i);
    await expect(page).toHaveURL(/\/calculadora/);
    await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');
    await page.getByLabel(/largura obra/i).fill('50');
    await page.getByLabel(/altura obra/i).fill('40');
    await page.locator('#calc-fundo-tipo').selectOption('');
    await page.getByRole('button', { name: /calcular orçamento/i }).click();
    await expect(page.getByText(/unitário sugerido:/i)).toBeVisible();

    // Navega para Pedidos, valida Kanban mobile e Lista sem scroll horizontal (#28)
    await navegarPeloMenu(page, /pedidos/i);
    await expect(page).toHaveURL(/\/pedidos/);
    await expect(page.getByRole('tablist', { name: /etapas do kanban/i })).toBeVisible();

    await page.getByRole('button', { name: /^lista$/i }).click();
    await expect(page.getByRole('button', { name: /orçamentos \(rascunho\)/i })).toBeVisible();

    const semOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(semOverflow).toBe(true);

    monitor.assertSemErros();
  });

  test('Issue #19: controles segmentados (.at-segmented) permanecem alinhados na mesma linha e >= 44px no mobile', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    // 1) Calculadora Unificada
    await expect(page).toHaveURL(/\/calculadora/);
    const btnQuadro = page.getByRole('button', { name: /quadro sob medida/i });
    const btnVidro = page.getByRole('button', { name: /vidro \/ espelho avulso/i });
    const box1 = await btnQuadro.boundingBox();
    const box2 = await btnVidro.boundingBox();
    expect(box1).not.toBeNull();
    expect(box2).not.toBeNull();
    expect(Math.abs(box1.y - box2.y)).toBeLessThan(4);
    expect(box1.height).toBeGreaterThanOrEqual(44);
    expect(box2.height).toBeGreaterThanOrEqual(44);

    // 2) Modal Adicionar Item ao Pedido
    await navegarPeloMenu(page, /pedidos/i);
    await page.getByRole('button', { name: /novo orçamento/i }).click();
    const dialogPedido = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
    await dialogPedido.getByRole('button', { name: /adicionar item/i }).click();
    const dialogItem = page.getByRole('dialog', { name: /adicionar item ao pedido/i });
    await expect(dialogItem).toBeVisible();

    const btnCalc = dialogItem.getByRole('button', { name: /calculado \(quadro \/ vidro\)/i });
    const btnServ = dialogItem.getByRole('button', { name: /serviço livre/i });
    const mBox1 = await btnCalc.boundingBox();
    const mBox2 = await btnServ.boundingBox();
    expect(mBox1).not.toBeNull();
    expect(mBox2).not.toBeNull();
    expect(Math.abs(mBox1.y - mBox2.y)).toBeLessThan(4);
    expect(mBox1.height).toBeGreaterThanOrEqual(44);
    expect(mBox2.height).toBeGreaterThanOrEqual(44);

    await dialogItem.getByRole('button', { name: /fechar janela/i }).click();
    await dialogPedido.getByRole('button', { name: /cancelar/i }).click();

    monitor.assertSemErros();
  });

  test('Issue #27: modais de formulário não fecham ao tocar no backdrop no mobile', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await navegarPeloMenu(page, /pedidos/i);
    await expect(page).toHaveURL(/\/pedidos/);

    await page.getByRole('button', { name: /novo orçamento/i }).click();
    const dialogPedido = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
    await expect(dialogPedido).toBeVisible();

    // Tocar no canto superior esquerdo (backdrop fora da caixa do dialog) não deve fechar
    await page.mouse.click(5, 5);
    await expect(dialogPedido).toBeVisible();

    // Abre Cadastro Rápido de Cliente e testa o mesmo bloqueio de backdrop
    await dialogPedido.getByRole('button', { name: /novo cliente/i }).click();
    const dialogCliente = page.getByRole('dialog', { name: /cadastro rápido de cliente/i });
    await expect(dialogCliente).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialogCliente).toBeVisible();

    // Fechamento explícito por Cancelar continua funcionando
    await dialogCliente.getByRole('button', { name: /cancelar/i }).click();
    await expect(dialogCliente).toBeHidden();
    await dialogPedido.getByRole('button', { name: /cancelar/i }).click();
    await expect(dialogPedido).toBeHidden();

    monitor.assertSemErros();
  });

  test('Issue #36: raias financeiras recolhíveis no mobile (>= 44px) sem overflow horizontal', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await navegarPeloMenu(page, /pedidos/i);
    await expect(page).toHaveURL(/\/pedidos/);

    const raias = page.locator('.at-kanban-lane');
    await expect(raias).toHaveCount(3);

    const toggles = page.locator('.at-kanban-lane__toggle');
    const qtdToggles = await toggles.count();
    for (let i = 0; i < qtdToggles; i += 1) {
      const box = await toggles.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    // Se houver raia recolhida na etapa atual, testa expansão tocando no cabeçalho
    const primeiraRecolhida = page.locator('.at-kanban-lane[data-mobile-expanded="false"]').first();
    if ((await primeiraRecolhida.count()) > 0) {
      const labelRaia = await primeiraRecolhida.getAttribute('aria-label');
      const raiaAlvo = page.getByRole('region', { name: labelRaia });
      const btnToggle = raiaAlvo.locator('.at-kanban-lane__toggle');
      await expect(btnToggle).toHaveAttribute('aria-expanded', 'false');
      await btnToggle.click();
      await expect(raiaAlvo).toHaveAttribute('data-mobile-expanded', 'true');
      await expect(btnToggle).toHaveAttribute('aria-expanded', 'true');
      const celulaAtiva = raiaAlvo.locator('.at-kanban__cell:not(.at-kanban__cell--hidden-mobile)');
      await expect(celulaAtiva.getByText('Sem pedidos nesta etapa.')).toBeVisible();
    }

    const semOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(semOverflow).toBe(true);

    monitor.assertSemErros();
  });
});
