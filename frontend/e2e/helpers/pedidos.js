import { expect } from '@playwright/test';

/**
 * Cria um orçamento rascunho na página /pedidos usando o modal Novo Orçamento e retorna os dados criados.
 *
 * @param {import('@playwright/test').Page} page Página ativa do Playwright.
 * @param {{
 *   descricaoServico?: string,
 *   quantidade?: string,
 *   precoUnitario?: string,
 *   frete?: string,
 *   descontoValor?: string,
 *   descontoTipo?: 'valor' | 'percentual',
 *   fecharDetalheAutomatico?: boolean
 * }} [opcoes] Dados opcionais de item livre e controle do modal de detalhe automático (#21).
 * @returns {Promise<object>} JSON do pedido criado retornado pela API.
 */
export async function criarOrcamentoServicoLivre(page, opcoes = {}) {
  const {
    descricaoServico = `Serviço E2E ${Date.now()}`,
    quantidade = '1',
    precoUnitario = '120',
    frete = '0',
    descontoValor = '0',
    descontoTipo = 'valor',
    fecharDetalheAutomatico = true,
  } = opcoes;

  await page.getByRole('button', { name: /novo orçamento/i }).click();
  const dialogPedido = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
  await expect(dialogPedido).toBeVisible();
  await expect(dialogPedido.getByLabel(/cliente/i)).not.toHaveValue('');

  await dialogPedido.getByRole('button', { name: /adicionar item/i }).click();
  const dialogItem = page.getByRole('dialog', { name: /adicionar item ao pedido/i });
  await expect(dialogItem).toBeVisible();

  await dialogItem.getByRole('button', { name: /serviço livre/i }).click();
  await dialogItem.locator('#srv-desc').fill(descricaoServico);
  await dialogItem.locator('#srv-qtd').fill(quantidade);
  await dialogItem.locator('#srv-preco').fill(precoUnitario);
  await dialogItem.getByRole('button', { name: /inserir no pedido/i }).click();

  await expect(dialogItem).toBeHidden();

  if (frete !== '0') {
    await dialogPedido.getByLabel(/frete/i).fill(frete);
  }
  if (descontoTipo !== 'valor') {
    await dialogPedido.getByLabel(/tipo de desconto/i).selectOption(descontoTipo);
  }
  if (descontoValor !== '0') {
    await dialogPedido.getByLabel(/^desconto/i).fill(descontoValor);
  }

  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/pedidos/') && resp.request().method() === 'POST',
  );
  await dialogPedido.getByRole('button', { name: /criar orçamento/i }).click();
  const resp = await respPromise;
  expect(resp.status()).toBe(201);
  const pedido = await resp.json();

  if (fecharDetalheAutomatico) {
    const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedido.numero_pedido}`) });
    await expect(modalDetalhe).toBeVisible();
    await modalDetalhe.getByRole('button', { name: /fechar janela/i }).click();
    await expect(modalDetalhe).toBeHidden();
  }

  return pedido;
}

/**
 * Abre o modal de detalhes de um pedido a partir da visão Lista (alternando para Lista se necessário).
 *
 * @param {import('@playwright/test').Page} page Página ativa do Playwright.
 * @param {string} numeroPedido Número sequencial do pedido (ex.: 202600010).
 * @returns {Promise<import('@playwright/test').Locator>} Locator do dialog de detalhe do pedido.
 */
export async function abrirDetalhePedidoNaLista(page, numeroPedido) {
  await page.getByRole('button', { name: /^lista$/i }).click();
  const filtroTodos = page.getByRole('button', { name: /^todos$/i });
  if (await filtroTodos.isVisible()) {
    await filtroTodos.click();
  }
  const linha = page.getByRole('row', { name: new RegExp(numeroPedido) });
  // Aguarda renderização inicial da lista paginada e avança páginas se o pedido for antigo
  await page.getByText(/Exibindo \d+ de \d+ pedidos/i).waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  const btnCarregarMais = page.getByRole('button', { name: /carregar mais/i });
  while ((await linha.count()) === 0 && (await btnCarregarMais.isVisible())) {
    const respPaginado = page.waitForResponse(
      (resp) => resp.url().includes('/pedidos/paginado') && resp.request().method() === 'GET',
    );
    await btnCarregarMais.click();
    await respPaginado;
  }
  await expect(linha).toBeVisible();
  await linha.getByRole('button', { name: /detalhes/i }).click();

  const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${numeroPedido}`) });
  await expect(modalDetalhe).toBeVisible();
  return modalDetalhe;
}

/**
 * Exclui um pedido de teste em estado rascunho ou cancelado (sem pagamentos ativos) via API para limpeza.
 *
 * @param {import('@playwright/test').APIRequestContext} request Contexto de requisição do Playwright.
 * @param {string} token Token Bearer de autenticação.
 * @param {number} pedidoId ID do pedido a remover.
 * @returns {Promise<void>}
 */
export async function limparPedidoTesteAPI(request, token, pedidoId) {
  const headers = { Authorization: `Bearer ${token}` };
  const detalhe = await request.get(`/api/pedidos/${pedidoId}`, { headers });
  if (!detalhe.ok()) return;
  const pedido = await detalhe.json();

  for (const pag of pedido.pagamentos || []) {
    if (!pag.estornado) {
      await request.post(`/api/pedidos/${pedidoId}/pagamentos/${pag.id}/estornar`, {
        headers,
        data: { motivo: 'Limpeza E2E' },
      });
    }
  }

  if (pedido.status_geral === 'confirmado') {
    await request.patch(`/api/pedidos/${pedidoId}/status`, {
      headers,
      data: { eixo: 'geral', novo_status: 'cancelado', observacao: 'Limpeza E2E' },
    });
  }

  await request.delete(`/api/pedidos/${pedidoId}`, { headers });
}
