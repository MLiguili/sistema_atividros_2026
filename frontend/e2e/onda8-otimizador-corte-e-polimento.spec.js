import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos, obterTokenAdminAPI } from './helpers/auth';

test.describe('Atividros E2E — Onda 8 (#47 Otimizador Corte 1D e #50 Polimento QA)', () => {
  test('#47 Calculadora exibe acordeão 1D recolhido, expande retalho/perda, valida 422 e consolida pedido + Baixa Assistida (desktop e mobile)', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    const sufixo = String(Date.now()).slice(-6);
    const codigoMoldura = `MLD-O8-${sufixo}`;

    // Cria moldura canônica ADR-016 via API (B=2.70m, W=5cm, venda=R$50/m)
    const respMol = await request.post('/api/estoque/molduras', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        codigo: codigoMoldura,
        cor: 'Ouro Onda 8',
        tamanho_barra: '2.70',
        largura_barra: '5.00',
        preco_custo: '20.00',
        preco_venda: '50.00',
        quantidade: 10,
        estoque_minimo: 2,
      },
    });
    expect(respMol.status()).toBe(201);
    const molduraCriada = await respMol.json();

    let pedidoCriado = null;
    try {
      await fazerLoginAdmin(page);

      // 1. Calculadora: 50x70, qtd=2 -> 3 barras, 69,19% aprov., Retalho útil + Perda
      await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
      await expect(page).toHaveURL(/\/calculadora/);
      await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');

      await page.getByLabel(/largura obra/i).fill('50');
      await page.getByLabel(/altura obra/i).fill('70');
      await page.getByLabel(/quantidade/i).fill('2');
      await page.locator('#calc-vidro-tipo').selectOption('');
      await page.locator('#calc-fundo-tipo').selectOption('');

      await page.getByRole('button', { name: /adicionar moldura/i }).click();
      const selectMolCalc = page.getByLabel(/moldura camada 1/i);
      const valMol = await selectMolCalc
        .locator('option', { hasText: codigoMoldura })
        .first()
        .getAttribute('value');
      expect(valMol).toBeTruthy();
      await selectMolCalc.selectOption(valMol);

      await page.getByRole('button', { name: /calcular orçamento/i }).click();

      const toggleCalc = page.getByRole('button', { name: /ver plano de corte 1d/i });
      await expect(toggleCalc).toBeVisible();
      await expect(toggleCalc).toHaveAttribute('aria-expanded', 'false');
      await toggleCalc.click();
      await expect(toggleCalc).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByText(/3 bar\. \(270,00 cm\)/i)).toBeVisible();
      await expect(page.getByText('69,19%')).toBeVisible();
      await expect(page.getByText(/Retalho útil: 209,85 cm/i)).toBeVisible();
      await expect(page.getByText(/Perda: 29,55 cm/i)).toBeVisible();

      // 1b. Valida HTTP 422 quando perna excede o tamanho da barra
      await page.getByLabel(/largura obra/i).fill('280');
      const resp422Promise = page.waitForResponse(
        (r) => r.url().includes('/calculadora/quadro') && r.request().method() === 'POST',
      );
      await page.getByRole('button', { name: /calcular orçamento/i }).click();
      const resp422 = await resp422Promise;
      expect(resp422.status()).toBe(422);
      await expect(page.getByText(/excede a barra da moldura/i)).toBeVisible();

      // 2. Pedido com 2 itens separados (cada um 50x70 qtd=1) usando a mesma moldura -> consolida em 3 barras
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
      await expect(page).toHaveURL(/\/pedidos$/);

      await page.getByRole('button', { name: /novo orçamento/i }).click();
      const dialogPedido = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
      await expect(dialogPedido).toBeVisible();
      await expect(dialogPedido.getByLabel(/cliente/i)).not.toHaveValue('');

      for (let i = 0; i < 2; i += 1) {
        await dialogPedido.getByRole('button', { name: /adicionar item/i }).click();
        const dialogItem = page.getByRole('dialog', { name: /adicionar item ao pedido/i });
        await expect(dialogItem).toBeVisible();
        await expect(dialogItem.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');
        await dialogItem.getByLabel(/largura obra/i).fill('50');
        await dialogItem.getByLabel(/altura obra/i).fill('70');
        await dialogItem.locator('#calc-vidro-tipo').selectOption('');
        await dialogItem.locator('#calc-fundo-tipo').selectOption('');
        await dialogItem.getByRole('button', { name: /adicionar moldura/i }).click();
        await dialogItem.getByLabel(/moldura camada 1/i).selectOption(valMol);
        await dialogItem.getByRole('button', { name: /calcular orçamento/i }).click();
        await expect(dialogItem.getByRole('button', { name: /inserir no pedido/i })).toBeVisible();
        await dialogItem.getByRole('button', { name: /inserir no pedido/i }).click();
        await expect(dialogItem).toBeHidden();
      }

      const respCriarPromise = page.waitForResponse(
        (r) => r.url().endsWith('/pedidos/') && r.request().method() === 'POST',
      );
      await dialogPedido.getByRole('button', { name: /criar orçamento/i }).click();
      const respCriar = await respCriarPromise;
      expect(respCriar.status()).toBe(201);
      pedidoCriado = await respCriar.json();
      expect(pedidoCriado.planos_corte_molduras).toHaveLength(1);
      expect(pedidoCriado.planos_corte_molduras[0].barras_necessarias).toBe(3);

      // PedidoDetalhe abre automático com Plano de Corte Consolidado do Pedido
      const dialogDetalhe = page.getByRole('dialog', {
        name: new RegExp(`Pedido ${pedidoCriado.numero_pedido}`),
      });
      await expect(dialogDetalhe).toBeVisible();
      await expect(dialogDetalhe.getByText('Plano de Corte Consolidado do Pedido')).toBeVisible();
      await expect(dialogDetalhe.getByText(/3 bar\. \(270,00 cm\)/i)).toBeVisible();

      // Confirma e abre Baixa Assistida -> valida plano sugerido aberto + divergência manual no stepper
      await dialogDetalhe.getByRole('button', { name: /confirmar pedido/i }).click();
      await expect(dialogDetalhe.getByRole('button', { name: /baixar e produzir/i })).toBeVisible();
      await dialogDetalhe.getByRole('button', { name: /baixar e produzir/i }).click();

      const dialogBaixa = page.getByRole('dialog', {
        name: new RegExp(`Baixa Assistida — ${pedidoCriado.numero_pedido}`),
      });
      await expect(dialogBaixa).toBeVisible();
      const toggleBaixa = dialogBaixa.getByRole('button', { name: /ver plano de corte sugerido/i });
      await expect(toggleBaixa).toHaveAttribute('aria-expanded', 'true');
      await expect(dialogBaixa.getByText(/Retalho útil: 209,85 cm/i)).toBeVisible();

      // Altera stepper manualmente -> exibe alerta de divergência sem quebrar seletores existentes
      await dialogBaixa.getByRole('button', { name: `Diminuir barras de ${codigoMoldura}` }).click();
      await expect(dialogBaixa.getByText(/Baixa manual ajustada para/i)).toBeVisible();

      // Fecha Baixa Assistida e verifica PedidoDetalhe no mobile 390x844 (>= 44px e sem overflow)
      await dialogBaixa.getByRole('button', { name: /cancelar/i }).click();
      await expect(dialogBaixa).toBeHidden();

      await page.setViewportSize({ width: 390, height: 844 });
      const toggleDetalhe = dialogDetalhe.locator('.at-corte-toggle').first();
      const boxToggleMob = await toggleDetalhe.boundingBox();
      expect(boxToggleMob?.height ?? 0).toBeGreaterThanOrEqual(44);
      const semOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(semOverflow).toBe(true);

      await dialogDetalhe.getByRole('button', { name: /fechar janela/i }).click();
    } finally {
      if (pedidoCriado?.id) {
        await request.patch(`/api/pedidos/${pedidoCriado.id}/status`, {
          headers: { Authorization: `Bearer ${token}` },
          data: { eixo: 'geral', novo_status: 'cancelado' },
        });
        await request.delete(`/api/pedidos/${pedidoCriado.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      if (molduraCriada?.id) {
        await request.delete(`/api/estoque/molduras/${molduraCriada.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }

    monitor.assertSemErros();
  });

  test('#50 Troca rápida de abas em Tabelas de Preço sem corrida e filtro Somente críticos >= 44px no /estoque mobile', async ({
    page,
  }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    // 1. Troca rápida entre abas em /precos (Vidros -> Fundos -> Paspatour -> Molduras)
    await page.getByRole('navigation').getByRole('link', { name: /tabelas de preço/i }).click();
    await expect(page).toHaveURL(/\/precos/);

    await page.getByRole('tab', { name: /fundos/i }).click();
    await expect(page.getByRole('tab', { name: /fundos/i })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('cell', { name: /MDF 3mm/i }).first()).toBeVisible();

    await page.getByRole('tab', { name: /paspatour/i }).click();
    await page.getByRole('tab', { name: /molduras/i }).click();
    await expect(page.getByRole('button', { name: /nova moldura/i })).toBeVisible();
    await page.getByRole('tab', { name: /fundos/i }).click();
    await expect(page.getByRole('cell', { name: /MDF 3mm/i }).first()).toBeVisible();

    // 2. Mobile 390x844 em /estoque: Somente críticos >= 44px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/estoque');
    const btnCriticos = page.getByRole('button', { name: /somente críticos/i });
    await expect(btnCriticos).toBeVisible();
    const boxCriticos = await btnCriticos.boundingBox();
    expect(boxCriticos?.height ?? 0).toBeGreaterThanOrEqual(44);

    monitor.assertSemErros();
  });
});
