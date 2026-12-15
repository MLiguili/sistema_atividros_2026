import { expect, test } from '@playwright/test';
import { fazerLoginAdmin, monitorarErrosCriticos, obterTokenAdminAPI } from './helpers/auth';
import { abrirDetalhePedidoNaLista, criarOrcamentoServicoLivre, limparPedidoTesteAPI } from './helpers/pedidos';

test.describe('Atividros E2E — Pedidos, Pagamentos, Kanban e Ciclo Completo', () => {
  test('cria orçamento via PedidoForm com Cadastro Rápido de Cliente, Serviço Livre, frete e desconto, edita e exclui', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    const sufixo = Date.now();
    let clienteCriadoId = null;
    let pedidoCriadoId = null;

    try {
      await fazerLoginAdmin(page);
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
      await expect(page).toHaveURL(/\/pedidos/);

      await page.getByRole('button', { name: /novo orçamento/i }).click();
      const dialogPedido = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
      await expect(dialogPedido).toBeVisible();

      // Cadastro Rápido de Cliente
      await dialogPedido.getByRole('button', { name: /novo cliente/i }).click();
      const dialogCliente = page.getByRole('dialog', { name: /cadastro rápido de cliente/i });
      await expect(dialogCliente).toBeVisible();
      await dialogCliente.locator('#qc-nome').fill(`ClienteQA${sufixo}`);
      await dialogCliente.locator('#qc-sobrenome').fill('TesteE2E');
      await dialogCliente.locator('#qc-tel').fill('(11) 99999-0001');

      const respCliPromise = page.waitForResponse(
        (resp) => resp.url().includes('/clientes/') && resp.request().method() === 'POST',
      );
      await dialogCliente.getByRole('button', { name: /cadastrar/i }).click();
      const respCli = await respCliPromise;
      expect(respCli.status()).toBe(201);
      const cliJson = await respCli.json();
      clienteCriadoId = cliJson.id;
      await expect(dialogCliente).toBeHidden();
      await expect(dialogPedido.getByLabel(/cliente/i)).toHaveValue(String(clienteCriadoId));

      // Adiciona Serviço Livre
      await dialogPedido.getByRole('button', { name: /adicionar item/i }).click();
      const dialogItem = page.getByRole('dialog', { name: /adicionar item ao pedido/i });
      await dialogItem.getByRole('button', { name: /serviço livre/i }).click();
      await dialogItem.locator('#srv-desc').fill(`Instalação QA ${sufixo}`);
      await dialogItem.locator('#srv-qtd').fill('2');
      await dialogItem.locator('#srv-preco').fill('100');
      await dialogItem.getByRole('button', { name: /inserir no pedido/i }).click();
      await expect(dialogItem).toBeHidden();

      // Frete + Desconto percentual (200 + 30 - 10% de 200 = 210)
      await dialogPedido.getByLabel(/frete/i).fill('30');
      await dialogPedido.getByLabel(/tipo de desconto/i).selectOption('percentual');
      await dialogPedido.getByLabel(/desconto \(%\)/i).fill('10');
      await expect(dialogPedido.getByText(/R\$\s*210,00/)).toBeVisible();

      const respPedPromise = page.waitForResponse(
        (resp) => resp.url().includes('/pedidos/') && resp.request().method() === 'POST',
      );
      await dialogPedido.getByRole('button', { name: /criar orçamento/i }).click();
      const respPed = await respPedPromise;
      expect(respPed.status()).toBe(201);
      const pedJson = await respPed.json();
      pedidoCriadoId = pedJson.id;

      // Onda 2 (#21): PedidoDetalhe abre automaticamente após criar o rascunho; fecha para testar edição pela Lista
      const modalAuto = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedJson.numero_pedido}`) });
      await expect(modalAuto).toBeVisible();
      await modalAuto.getByRole('button', { name: /fechar janela/i }).click();
      await expect(modalAuto).toBeHidden();

      // Edita o rascunho na Lista (validando stopPropagation em Editar — #23 item 1)
      await page.getByRole('button', { name: /^lista$/i }).click();
      await page.getByRole('button', { name: /orçamentos \(rascunho\)/i }).click();
      const linha = page.getByRole('row', { name: new RegExp(pedJson.numero_pedido) });
      await expect(linha).toBeVisible();
      await linha.getByRole('button', { name: /editar/i }).click();

      const dialogEditar = page.getByRole('dialog', { name: new RegExp(`Editar Orçamento ${pedJson.numero_pedido}`) });
      await expect(dialogEditar).toBeVisible();
      await expect(page.getByRole('dialog', { name: new RegExp(`Pedido ${pedJson.numero_pedido}`) })).toHaveCount(0);
      await dialogEditar.getByLabel(/observações/i).fill('Observação editada E2E');
      await dialogEditar.getByRole('button', { name: /salvar alterações/i }).click();
      await expect(dialogEditar).toBeHidden();

      // Abre detalhes clicando diretamente na linha (#23 item 1) e exclui o rascunho
      await linha.click();
      const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedJson.numero_pedido}`) });
      await expect(modalDetalhe).toBeVisible();
      await modalDetalhe.getByRole('button', { name: /^excluir$/i }).click();

      const confirmDialog = page.getByRole('dialog', { name: new RegExp(`Excluir ${pedJson.numero_pedido}`) });
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole('button', { name: /excluir permanentemente/i }).click();

      await expect(modalDetalhe).toBeHidden();
      await expect(page.getByRole('row', { name: new RegExp(pedJson.numero_pedido) })).toHaveCount(0);
      pedidoCriadoId = null;

      monitor.assertSemErros();
    } finally {
      if (pedidoCriadoId) {
        await limparPedidoTesteAPI(request, token, pedidoCriadoId);
      }
      if (clienteCriadoId) {
        await request.delete(`/api/clientes/${clienteCriadoId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  });

  test('executa ciclo completo: confirmação manual, pré-produção no Kanban, baixa com stepper, pagamento, estorno, entrega, arquivamento e PDF', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    let pedidoCriado = null;

    try {
      await fazerLoginAdmin(page);

      // Cria item com moldura via Calculadora para exercitar stepper na Baixa Assistida
      await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
      await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');
      await page.getByRole('button', { name: /adicionar moldura/i }).click();
      await page.getByLabel(/moldura camada 1/i).selectOption({ index: 1 });
      await page.getByLabel(/largura obra/i).fill('40');
      await page.getByLabel(/altura obra/i).fill('30');
      await page.getByRole('button', { name: /calcular orçamento/i }).click();
      await expect(page.getByText(/unitário sugerido:/i)).toBeVisible();
      await page.getByRole('button', { name: /adicionar ao pedido/i }).click();

      const dialogNovo = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
      await expect(dialogNovo).toBeVisible();
      await expect(dialogNovo.getByLabel(/cliente/i)).not.toHaveValue('');
      const respCriarPromise = page.waitForResponse(
        (resp) => resp.url().includes('/pedidos/') && resp.request().method() === 'POST',
      );
      await dialogNovo.getByRole('button', { name: /criar orçamento/i }).click();
      const respCriar = await respCriarPromise;
      expect(respCriar.status()).toBe(201);
      pedidoCriado = await respCriar.json();

      // Onda 2 (#21): PedidoDetalhe abre automaticamente após criação e botão Confirmar Pedido usa variante verde (#23 item 3)
      const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedidoCriado.numero_pedido}`) });
      await expect(modalDetalhe).toBeVisible();
      const btnConfirmar = modalDetalhe.getByRole('button', { name: /confirmar pedido/i });
      await expect(btnConfirmar).toHaveClass(/at-btn--success/);
      await btnConfirmar.click();
      await expect(modalDetalhe.getByText(/^Confirmado$/i).first()).toBeVisible();

      // Transições pré-produção: Aguardando Material -> Na Fila
      await modalDetalhe.getByRole('button', { name: /aguardando material/i }).click();
      await expect(modalDetalhe.getByText(/Aguard\. Material/i).first()).toBeVisible();
      await modalDetalhe.getByRole('button', { name: /enviar p\/ fila/i }).click();
      await expect(modalDetalhe.getByText(/Na Fila/i).first()).toBeVisible();

      // Baixa Assistida ajustando barras pelo stepper (+ e -)
      await modalDetalhe.getByRole('button', { name: /baixar e produzir/i }).click();
      const modalBaixa = page.getByRole('dialog', { name: new RegExp(`Baixa Assistida — ${pedidoCriado.numero_pedido}`) });
      await expect(modalBaixa).toBeVisible();
      const btnAumentar = modalBaixa.getByRole('button', { name: /aumentar barras/i }).first();
      const btnDiminuir = modalBaixa.getByRole('button', { name: /diminuir barras/i }).first();
      await btnAumentar.click();
      await btnDiminuir.click();
      await modalBaixa.getByLabel(/observação da oficina/i).fill('Baixa validada no QA E2E');
      await modalBaixa.getByRole('button', { name: /confirmar baixa e iniciar produção/i }).click();

      await expect(modalDetalhe.getByText(/Em Produção/i).first()).toBeVisible();

      // Pagamento parcial, pagamento restante, e estorno de um lançamento
      await modalDetalhe.getByRole('button', { name: /^pagamentos$/i }).click();
      const modalPag = page.getByRole('dialog', { name: new RegExp(`Pagamentos — ${pedidoCriado.numero_pedido}`) });
      await expect(modalPag).toBeVisible();

      await modalPag.getByLabel(/valor \(R\$\)/i).fill('50');
      await modalPag.getByRole('button', { name: /registrar pagamento/i }).click();
      await expect(modalPag.getByRole('button', { name: /estornar/i })).toHaveCount(1);

      // Estorna e valida retorno do saldo
      await modalPag.getByRole('button', { name: /estornar/i }).first().click();
      await expect(modalPag.getByText(/ESTORNADO/i)).toBeVisible();

      // Paga integralmente
      const valorTotalNum = Number(pedidoCriado.valor_total).toFixed(2);
      await modalPag.getByLabel(/valor \(R\$\)/i).fill(valorTotalNum);
      await modalPag.getByRole('button', { name: /registrar pagamento/i }).click();
      await expect(modalPag.getByRole('heading', { name: /novo recebimento/i })).toBeHidden();
      await modalPag.getByRole('button', { name: /fechar janela/i }).click();
      await expect(modalPag).toBeHidden();

      await expect(modalDetalhe.getByText(/Pago Total/i).first()).toBeVisible();

      // Avança Em Produção -> Embalando -> Pronto p/ Entrega -> Entregue -> Arquivado
      await modalDetalhe.getByRole('button', { name: /mover para embalando/i }).click();
      await expect(modalDetalhe.getByText(/Embalando/i).first()).toBeVisible();

      await modalDetalhe.getByRole('button', { name: /pronto para entrega/i }).click();
      await expect(modalDetalhe.getByText(/Pronto p\/ Entrega/i).first()).toBeVisible();

      // Valida PDF antes da entrega
      const respPdfPromise = page.waitForResponse(
        (resp) => resp.url().includes(`/pedidos/${pedidoCriado.id}/pdf`) && resp.request().method() === 'GET',
      );
      await modalDetalhe.getByRole('button', { name: /baixar pdf/i }).click();
      const respPdf = await respPdfPromise;
      expect(respPdf.status()).toBe(200);
      expect(respPdf.headers()['content-type']).toContain('application/pdf');
      const pdfBytes = await respPdf.body();
      expect(pdfBytes.length).toBeGreaterThan(500);

      await modalDetalhe.getByRole('button', { name: /marcar entregue/i }).click();
      await expect(modalDetalhe.getByText(/^Entregue$/i).first()).toBeVisible();

      await modalDetalhe.getByRole('button', { name: /^arquivar$/i }).click();
      await expect(modalDetalhe.getByText(/Arquivado/i).first()).toBeVisible();

      monitor.assertSemErros();
    } finally {
      // Nota: pedidos arquivados não podem ser excluídos via DELETE; se necessário ficam no histórico de QA
      // Caso o teste falhe antes do arquivamento, limpa automaticamente
      if (pedidoCriado) {
        await limparPedidoTesteAPI(request, token, pedidoCriado.id);
      }
    }
  });

  test('cancela pedido confirmado com pagamento exibindo alerta de estorno pendente', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    let pedidoCriado = null;

    try {
      await fazerLoginAdmin(page);
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();

      pedidoCriado = await criarOrcamentoServicoLivre(page, {
        descricaoServico: `Cancelamento E2E ${Date.now()}`,
        precoUnitario: '150',
      });

      const modalDetalhe = await abrirDetalhePedidoNaLista(page, pedidoCriado.numero_pedido);

      // Paga R$ 50 para confirmar automaticamente
      await modalDetalhe.getByRole('button', { name: /^pagamentos$/i }).click();
      const modalPag = page.getByRole('dialog', { name: new RegExp(`Pagamentos — ${pedidoCriado.numero_pedido}`) });
      await modalPag.getByLabel(/valor \(R\$\)/i).fill('50');
      await modalPag.getByRole('button', { name: /registrar pagamento/i }).click();
      await expect(modalPag.getByRole('button', { name: /estornar/i })).toBeVisible();
      await modalPag.getByRole('button', { name: /fechar/i }).click();

      // Cancela pedido e verifica aviso de estorno pendente
      await modalDetalhe.getByRole('button', { name: /cancelar pedido/i }).click();
      const confirmCancelar = page.getByRole('dialog', { name: new RegExp(`Cancelar ${pedidoCriado.numero_pedido}`) });
      await expect(confirmCancelar.getByText(/já pagos neste pedido/i)).toBeVisible();
      await confirmCancelar.getByRole('button', { name: /sim, cancelar pedido/i }).click();

      await expect(modalDetalhe.getByText(/Pedido cancelado com pagamento ativo/i)).toBeVisible();
      monitor.assertSemErros();
    } finally {
      if (pedidoCriado) {
        await limparPedidoTesteAPI(request, token, pedidoCriado.id);
      }
    }
  });

  test('Issue #18: ModalBaixaEstoque limpa previsão anterior, desabilita confirmação em erro e recupera ao tentar novamente', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page, { ignorarStatus500Urls: [/\/previsao-baixa$/] });
    const token = await obterTokenAdminAPI(request);
    let pedidoSemInsumo = null;

    try {
      await fazerLoginAdmin(page);
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();

      // Cria um pedido de serviço livre sem insumos e confirma via API
      pedidoSemInsumo = await criarOrcamentoServicoLivre(page, {
        descricaoServico: `Sem Insumo E2E ${Date.now()}`,
        precoUnitario: '90',
      });
      await request.patch(`/api/pedidos/${pedidoSemInsumo.id}/status`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { eixo: 'geral', novo_status: 'confirmado', observacao: 'Setup E2E #18' },
      });

      // 1) Abre Baixa Assistida de um pedido com moldura (202600002) para popular estado
      const detalheComMoldura = await abrirDetalhePedidoNaLista(page, '202600002');
      await detalheComMoldura.getByRole('button', { name: /baixar e produzir/i }).click();
      const modalBaixa1 = page.getByRole('dialog', { name: /Baixa Assistida — 202600002/i });
      await expect(modalBaixa1).toBeVisible();
      await expect(modalBaixa1.getByText(/MLD-FREIJO-3CM/i)).toBeVisible();
      await modalBaixa1.getByRole('button', { name: /cancelar/i }).click();
      await expect(modalBaixa1).toBeHidden();
      await detalheComMoldura.getByRole('button', { name: /fechar janela/i }).click();

      // 2) Intercepta previsao-baixa com erro 500 e abre Baixa Assistida do pedido sem insumo
      await page.reload();
      const detalheSemInsumo = await abrirDetalhePedidoNaLista(page, pedidoSemInsumo.numero_pedido);
      const urlPrevisao = `**/pedidos/${pedidoSemInsumo.id}/previsao-baixa`;
      await page.route(urlPrevisao, async (route) => {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Falha simulada na previsão de baixa' }),
        });
      });

      await detalheSemInsumo.getByRole('button', { name: /baixar e produzir/i }).click();
      const modalBaixa2 = page.getByRole('dialog', { name: new RegExp(`Baixa Assistida — ${pedidoSemInsumo.numero_pedido}`) });
      await expect(modalBaixa2).toBeVisible();
      await expect(modalBaixa2.getByText(/Falha simulada na previsão de baixa/i)).toBeVisible();
      // Não deve manter moldura/insumo fantasma do pedido anterior
      await expect(modalBaixa2.getByText(/MLD-FREIJO-3CM/i)).toHaveCount(0);
      await expect(modalBaixa2.getByRole('button', { name: /confirmar baixa e iniciar produção/i })).toBeDisabled();

      // 3) Remove interceptação, tenta novamente e verifica recuperação limpa
      await page.unroute(urlPrevisao);
      await modalBaixa2.getByRole('button', { name: /tentar novamente/i }).click();
      await expect(modalBaixa2.getByText(/não possui insumos vinculados ao estoque físico/i)).toBeVisible();
      await expect(modalBaixa2.getByRole('button', { name: /confirmar baixa e iniciar produção/i })).toBeEnabled();
      await modalBaixa2.getByRole('button', { name: /cancelar/i }).click();

      monitor.assertSemErros();
    } finally {
      if (pedidoSemInsumo) {
        await limparPedidoTesteAPI(request, token, pedidoSemInsumo.id);
      }
    }
  });

  test('Issue #20: Confirmar Pedido exibe loading imediato e toast permanece visível acima do <dialog>', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    let pedidoCriado = null;

    try {
      await fazerLoginAdmin(page);
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();

      pedidoCriado = await criarOrcamentoServicoLivre(page, {
        descricaoServico: `Toast Modal E2E ${Date.now()}`,
        precoUnitario: '110',
      });

      const modalDetalhe = await abrirDetalhePedidoNaLista(page, pedidoCriado.numero_pedido);

      // Adiciona latência controlada para observar estado loading no botão Confirmar Pedido
      const urlStatus = `**/pedidos/${pedidoCriado.id}/status`;
      await page.route(urlStatus, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400));
        await route.continue();
      });

      const btnConfirmar = modalDetalhe.getByRole('button', { name: /confirmar pedido/i });
      await btnConfirmar.click();
      await expect(btnConfirmar).toBeDisabled();
      await expect(btnConfirmar.locator('.at-spin')).toBeVisible();

      await expect(modalDetalhe.getByText(/^Confirmado$/i).first()).toBeVisible();
      await page.unroute(urlStatus);

      // O toast promovido por popover="manual" fica visível acima do <dialog> aberto
      // (nota: o botão de fechar dentro do toast permanece inert enquanto <dialog>.showModal() estiver aberto)
      const toastRegiao = page.locator('.at-toast-region');
      const toastMsg = toastRegiao.getByText(new RegExp(`Pedido ${pedidoCriado.numero_pedido} atualizado com sucesso`, 'i'));
      await expect(toastMsg).toBeVisible();
      const estaEmPopoverAberto = await toastRegiao.evaluate((el) => el.matches(':popover-open'));
      expect(estaEmPopoverAberto).toBe(true);

      monitor.assertSemErros();
    } finally {
      if (pedidoCriado) {
        await limparPedidoTesteAPI(request, token, pedidoCriado.id);
      }
    }
  });

  test('Issue #17: PDF gerado para pedido com pronto_entrega e pagamento parcial retorna PDF válido', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    const modalDetalhe = await abrirDetalhePedidoNaLista(page, '202600007');

    const respPdfPromise = page.waitForResponse(
      (resp) => resp.url().includes('/pedidos/') && resp.url().includes('/pdf') && resp.request().method() === 'GET',
    );
    await modalDetalhe.getByRole('button', { name: /baixar pdf/i }).click();
    const respPdf = await respPdfPromise;

    expect(respPdf.status()).toBe(200);
    expect(respPdf.headers()['content-type']).toContain('application/pdf');
    const pdfBytes = await respPdf.body();
    expect(pdfBytes.length).toBeGreaterThan(500);
    expect(pdfBytes.subarray(0, 5).toString('utf-8')).toBe('%PDF-');

    monitor.assertSemErros();
  });

  test('Issue #23 (item 4) e #29 (parte 1): exibe nome completo e filtra pedidos por ?q= no Kanban e na Lista', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos/);

    // Valida nome completo no Kanban
    await expect(page.getByText('Marina Albuquerque').first()).toBeVisible();
    await expect(page.getByText('Galeria Horizonte').first()).toBeVisible();

    const inputBusca = page.locator('#busca-pedidos');
    await expect(inputBusca).toBeVisible();

    // Busca por sobrenome + nome completo e valida sincronização com ?q=
    await inputBusca.fill('Albuquerque');
    await expect(page).toHaveURL(/\?q=Albuquerque/);
    await expect(page.getByRole('article', { name: /Pedido 202600002/i })).toHaveCount(0);
    await expect(page.getByRole('article', { name: /Pedido 202600006/i })).toBeVisible();

    await inputBusca.fill('Marina Albuquerque');
    await expect(page).toHaveURL(/\?q=Marina(\+|%20)Albuquerque/);
    await expect(page.getByRole('article', { name: /Pedido 202600006/i })).toBeVisible();

    // Alterna para Lista e confirma nome completo e busca por número do pedido
    await page.getByRole('button', { name: /^lista$/i }).click();
    await expect(page.getByRole('cell', { name: /Marina Albuquerque/i }).first()).toBeVisible();

    await inputBusca.fill('202600008');
    await expect(page).toHaveURL(/\?q=202600008/);
    await expect(page.getByRole('row', { name: /202600008/ })).toBeVisible();
    await expect(page.getByRole('cell', { name: /Studio Vértice Arquitetura/ })).toBeVisible();

    // Limpa busca e confirma restauração da URL e da paginação sem depender do volume do banco
    const reqListaLimpa = page.waitForResponse(
      (resp) => resp.url().includes('/pedidos/paginado') && !resp.url().includes('q=') && resp.request().method() === 'GET',
    );
    await page.getByRole('button', { name: /limpar busca/i }).click();
    const respListaLimpa = await reqListaLimpa;
    expect(respListaLimpa.status()).toBe(200);
    const dadosListaLimpa = await respListaLimpa.json();
    await expect(page).toHaveURL(/\/pedidos$/);
    await expect(
      page.getByText(`Exibindo ${dadosListaLimpa.itens.length} de ${dadosListaLimpa.total} pedidos`),
    ).toBeVisible();
    await expect.poll(async () => page.locator('tbody tr').count()).toBe(dadosListaLimpa.itens.length);
    expect(dadosListaLimpa.itens.length).toBeGreaterThan(1);

    monitor.assertSemErros();
  });

  test('Issue #21 e #24: rascunho criado no Kanban abre PedidoDetalhe automático, exibe faixa de rascunhos e coluna A Iniciar', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    let pedidoCriado = null;

    try {
      await fazerLoginAdmin(page);
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
      await expect(page).toHaveURL(/\/pedidos/);

      // Issue #24: primeira coluna do Kanban deve ser "A Iniciar" (não "Pendente")
      await expect(page.getByRole('region', { name: /Coluna A Iniciar/i })).toBeVisible();
      await expect(page.getByRole('region', { name: /Coluna Pendente/i })).toHaveCount(0);

      // Cria rascunho estando na visão Kanban sem fechar o detalhe automaticamente
      pedidoCriado = await criarOrcamentoServicoLivre(page, {
        descricaoServico: `Rascunho Kanban E2E ${Date.now()}`,
        precoUnitario: '140',
        fecharDetalheAutomatico: false,
      });

      const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedidoCriado.numero_pedido}`) });
      await expect(modalDetalhe).toBeVisible();
      await expect(modalDetalhe.getByText(/salvo como rascunho/i)).toBeVisible();
      await expect(modalDetalhe.getByRole('button', { name: /confirmar pedido/i })).toHaveClass(/at-btn--success/);

      await modalDetalhe.getByRole('button', { name: /fechar janela/i }).click();
      await expect(modalDetalhe).toBeHidden();

      // Faixa de rascunhos no Kanban com atalho "Ver rascunhos"
      const faixa = page.getByRole('region', { name: /orçamentos em rascunho/i });
      await expect(faixa).toBeVisible();
      await faixa.getByRole('button', { name: /ver rascunhos/i }).click();

      await expect(page.getByRole('button', { name: /^lista$/i })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('row', { name: new RegExp(pedidoCriado.numero_pedido) })).toBeVisible();

      monitor.assertSemErros();
    } finally {
      if (pedidoCriado) {
        await limparPedidoTesteAPI(request, token, pedidoCriado.id);
      }
    }
  });

  test('Issue #26: validade padrão de 5 dias úteis, prazo em dias úteis, labels (opcional) e preservação na edição', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    let pedidoCriado = null;

    try {
      // Validação de contrato da API: parâmetros e exclusão mútua prazo_entrega vs prazo_entrega_dias_uteis
      const respParams = await request.get('/api/pedidos/parametros', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(respParams.status()).toBe(200);
      const parametros = await respParams.json();
      expect(parametros.validade_orcamento_dias_uteis).toBe(5);
      expect(parametros.validade_padrao_sugerida).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const respClientes = await request.get('/api/clientes/', {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(respClientes.status()).toBe(200);
      const clientes = await respClientes.json();
      expect(clientes.length).toBeGreaterThan(0);

      const respConflito = await request.post('/api/pedidos/', {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          cliente_id: clientes[0].id,
          prazo_entrega: '2026-12-22',
          prazo_entrega_dias_uteis: 3,
          itens: [
            {
              tipo_item: 'servico_livre',
              descricao_livre: 'Teste conflito prazo E2E',
              quantidade: 1,
              preco_unitario: 100,
              valor_sugerido: 100,
            },
          ],
        },
      });
      expect(respConflito.status()).toBe(422);

      await fazerLoginAdmin(page);
      await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
      await expect(page).toHaveURL(/\/pedidos/);

      // Abre modal de novo orçamento e valida defaults e labels (opcional) / obrigatórios
      const respParamsUiPromise = page.waitForResponse(
        (resp) => resp.url().includes('/pedidos/parametros') && resp.request().method() === 'GET',
      );
      await page.getByRole('button', { name: /novo orçamento/i }).click();
      const respParamsUi = await respParamsUiPromise;
      expect(respParamsUi.status()).toBe(200);

      const modalForm = page.getByRole('dialog', { name: /novo orçamento/i });
      await expect(modalForm).toBeVisible();
      await expect(modalForm.locator('#ped-validade')).toHaveValue(parametros.validade_padrao_sugerida);
      await expect(modalForm.getByText(/Padrão da loja: 5 dias úteis \(seg–sex\)/i)).toBeVisible();
      await expect(modalForm.getByText('(opcional)').first()).toBeVisible();
      await expect(modalForm.getByText(/\(mínimo 1 item\)/i)).toBeVisible();

      // Seleciona cliente e alterna prazo para Dias úteis = 3
      await modalForm.getByLabel(/cliente/i).selectOption({ index: 1 });
      const grupoPrazo = modalForm.getByRole('group', { name: /formato de preenchimento/i });
      await grupoPrazo.getByRole('button', { name: /dias úteis/i }).click();

      const inputDiasUteis = modalForm.locator('#ped-prazo-dias');
      await expect(inputDiasUteis).toBeVisible();
      await inputDiasUteis.fill('3');
      const textoPrevisao = modalForm.getByText(/Previsão: \d{2}\/\d{2}\/\d{4} \(seg–sex\)/i);
      await expect(textoPrevisao).toBeVisible();
      const previsaoStr = await textoPrevisao.innerText();
      const dataBrEsperada = previsaoStr.match(/(\d{2}\/\d{2}\/\d{4})/)[1];

      // Adiciona item de Serviço Livre
      await modalForm.getByRole('button', { name: /adicionar item/i }).click();
      const modalItem = page.getByRole('dialog', { name: /adicionar item/i });
      await expect(modalItem).toBeVisible();
      await modalItem.getByRole('button', { name: /serviço livre/i }).click();
      await modalItem.locator('#srv-desc').fill('Reteste E2E Onda 3 Prazo');
      await modalItem.locator('#srv-preco').fill('150');
      await modalItem.getByRole('button', { name: /inserir no pedido/i }).click();
      await expect(modalItem).toBeHidden();

      // Salva orçamento e confirma Prazo calculado no PedidoDetalhe
      const respCriarPromise = page.waitForResponse(
        (resp) => resp.url().endsWith('/pedidos/') && resp.request().method() === 'POST',
      );
      await modalForm.getByRole('button', { name: /criar orçamento/i }).click();
      const respCriar = await respCriarPromise;
      expect(respCriar.status()).toBe(201);
      pedidoCriado = await respCriar.json();
      expect(pedidoCriado.data_validade_orcamento).toBe(parametros.validade_padrao_sugerida);

      const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedidoCriado.numero_pedido}`) });
      await expect(modalDetalhe).toBeVisible();
      await expect(modalDetalhe.getByText(dataBrEsperada).first()).toBeVisible();

      // Edita validade para data customizada e confirma preservação sem recálculo automático
      await modalDetalhe.getByRole('button', { name: /editar rascunho/i }).click();
      const modalEditar = page.getByRole('dialog').filter({ has: page.locator('#ped-validade') });
      await expect(modalEditar).toBeVisible();
      await expect(modalEditar.locator('#ped-validade')).toHaveValue(parametros.validade_padrao_sugerida);
      await modalEditar.locator('#ped-validade').fill('2027-01-15');

      const respEditarPromise = page.waitForResponse(
        (resp) => resp.url().includes(`/pedidos/${pedidoCriado.id}`) && resp.request().method() === 'PUT',
      );
      await modalEditar.getByRole('button', { name: /salvar/i }).click();
      const respEditar = await respEditarPromise;
      expect(respEditar.status()).toBe(200);
      await expect(modalEditar).toBeHidden();

      // Reabre pedido pela Lista e depois Edição para comprovar persistência da validade customizada
      const detalheReaberto = await abrirDetalhePedidoNaLista(page, pedidoCriado.numero_pedido);
      await detalheReaberto.getByRole('button', { name: /editar rascunho/i }).click();
      await expect(modalEditar).toBeVisible();
      await expect(modalEditar.locator('#ped-validade')).toHaveValue('2027-01-15');
      await modalEditar.getByRole('button', { name: /cancelar/i }).click();
      await expect(modalEditar).toBeHidden();

      monitor.assertSemErros();
    } finally {
      if (pedidoCriado) {
        await limparPedidoTesteAPI(request, token, pedidoCriado.id);
      }
    }
  });

  test('Issue #29 (parte 2): Kanban em chamada única (#37), paginação na Lista e debounce sem reversão', async ({ page }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    const reqKanbanPaginado = page.waitForResponse(
      (resp) =>
        resp.url().includes('/pedidos/paginado') &&
        resp.url().includes('status_geral=confirmado') &&
        resp.url().includes('limit=200') &&
        resp.url().includes('offset=0') &&
        resp.request().method() === 'GET',
    );
    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos/);
    const respKanban = await reqKanbanPaginado;
    expect(respKanban.status()).toBe(200);
    const dadosKanban = await respKanban.json();
    if (dadosKanban.itens.length > 0) {
      expect(dadosKanban.itens[0]).not.toHaveProperty('itens');
      expect(dadosKanban.itens[0]).not.toHaveProperty('pagamentos');
      expect(dadosKanban.itens[0]).not.toHaveProperty('eventos');
    }

    // Alterna para Lista e valida endpoint /pedidos/paginado com limit=20 e contadores nas abas
    const reqListaInicial = page.waitForResponse((resp) => {
      if (!resp.url().includes('/pedidos/paginado') || resp.request().method() !== 'GET') return false;
      const sp = new URL(resp.url()).searchParams;
      return sp.get('limit') === '20' && sp.get('offset') === '0';
    });
    await page.getByRole('button', { name: /^lista$/i }).click();
    const respListaInicial = await reqListaInicial;
    expect(respListaInicial.status()).toBe(200);
    const dadosInicial = await respListaInicial.json();

    expect(dadosInicial.limit).toBe(20);
    expect(dadosInicial.offset).toBe(0);
    await expect(
      page.getByText(`Exibindo ${dadosInicial.itens.length} de ${dadosInicial.total} pedidos`),
    ).toBeVisible();

    const grupoFiltros = page.getByRole('group', { name: /filtrar por status do pedido/i });
    await expect(
      grupoFiltros.getByRole('button', { name: new RegExp(`Todos \\(${dadosInicial.contadores_geral.todos}\\)`) }),
    ).toBeVisible();
    await expect(
      grupoFiltros.getByRole('button', { name: new RegExp(`Confirmados \\(${dadosInicial.contadores_geral.confirmado}\\)`) }),
    ).toBeVisible();

    // Se houver próxima página, carrega e garante ausência de duplicatas na tabela
    if (dadosInicial.tem_mais) {
      const reqProximaPagina = page.waitForResponse(
        (resp) => resp.url().includes('/pedidos/paginado') && resp.url().includes('offset=20') && resp.request().method() === 'GET',
      );
      await page.getByRole('button', { name: /carregar mais/i }).click();
      const respProximaPagina = await reqProximaPagina;
      expect(respProximaPagina.status()).toBe(200);

      await expect(
        page.getByText(`Exibindo ${dadosInicial.total} de ${dadosInicial.total} pedidos`),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /carregar mais/i })).toHaveCount(0);

      const linhas = page.locator('tbody tr');
      const qtdLinhas = await linhas.count();
      expect(qtdLinhas).toBe(dadosInicial.total);
      const textosPrimeiraColuna = await page.locator('tbody tr td:first-child').allInnerTexts();
      expect(new Set(textosPrimeiraColuna).size).toBe(qtdLinhas);
    }

    // Troca de aba reseta offset=0 e filtra no servidor
    const reqAbaConfirmados = page.waitForResponse(
      (resp) =>
        resp.url().includes('/pedidos/paginado') &&
        resp.url().includes('status_geral=confirmado') &&
        resp.url().includes('offset=0') &&
        resp.request().method() === 'GET',
    );
    await grupoFiltros.getByRole('button', { name: /^Confirmados/i }).click();
    expect((await reqAbaConfirmados).status()).toBe(200);

    const reqAbaTodos = page.waitForResponse(
      (resp) =>
        resp.url().includes('/pedidos/paginado') &&
        !resp.url().includes('status_geral=') &&
        resp.url().includes('offset=0') &&
        resp.request().method() === 'GET',
    );
    await grupoFiltros.getByRole('button', { name: /^Todos/i }).click();
    expect((await reqAbaTodos).status()).toBe(200);

    // Valida fix de debounce sem reversão do texto durante digitação contínua acima de 250ms
    const inputBusca = page.locator('#busca-pedidos');
    await inputBusca.click();
    await inputBusca.pressSequentially('Marina ', { delay: 30 });
    await page.waitForTimeout(280);
    await inputBusca.pressSequentially('Albuquerque', { delay: 30 });

    await expect(page).toHaveURL(/\?q=Marina(\+|%20)Albuquerque/);
    await expect(inputBusca).toHaveValue('Marina Albuquerque');
    await expect(page.getByRole('cell', { name: /Marina Albuquerque/i }).first()).toBeVisible();

    await page.getByRole('button', { name: /limpar busca/i }).click();
    await expect(page).toHaveURL(/\/pedidos$/);
    await expect(
      page.getByText(`Exibindo ${dadosInicial.itens.length} de ${dadosInicial.total} pedidos`),
    ).toBeVisible();

    monitor.assertSemErros();
  });

  test('Onda 4 (#37 e #36): 1 request no mount de /pedidos, lazy load com cache, detalhe sob demanda e 3 raias financeiras sincronizadas', async ({ page, request }) => {
    const monitor = monitorarErrosCriticos(page);
    const token = await obterTokenAdminAPI(request);
    await fazerLoginAdmin(page);

    const requestsEmMount = [];
    const listenerRequest = (req) => {
      if (req.url().includes('/api/')) {
        requestsEmMount.push(req.url());
      }
    };
    page.on('request', listenerRequest);

    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos/);

    // 3 raias financeiras e cabeçalho único sincronizado visíveis
    const raiaSem = page.getByRole('region', { name: /Raia Sem Pagamento/i });
    const raiaParcial = page.getByRole('region', { name: /Raia Pgto\. Parcial/i });
    const raiaPago = page.getByRole('region', { name: /Raia Pago Total/i });
    await expect(raiaSem).toBeVisible();
    await expect(raiaParcial).toBeVisible();
    await expect(raiaPago).toBeVisible();
    await expect(page.locator('.at-kanban__header-row')).toBeVisible();

    page.off('request', listenerRequest);

    // Meta #37: 1 endpoint /pedidos/paginado no mount (tolerando 2x em React StrictMode dev) e zero catálogos
    const chamadasPedidos = requestsEmMount.filter((u) => u.includes('/pedidos/'));
    expect(new Set(chamadasPedidos).size).toBe(1);
    expect(chamadasPedidos.length).toBeLessThanOrEqual(2);
    expect(chamadasPedidos[0]).toContain('/pedidos/paginado');
    expect(requestsEmMount.some((u) => u.includes('/clientes/') || u.includes('/estoque/') || u.includes('/calculadora/') || u.includes('/pedidos/parametros'))).toBe(false);

    // Verifica alinhamento das colunas entre cabeçalho e raia expandida no desktop 1280x800
    const colHeadBox = await page.locator('.at-kanban__col-head').first().boundingBox();
    const laneCellBox = await page.locator('.at-kanban-lane__grid .at-kanban__cell').first().boundingBox();
    expect(colHeadBox).not.toBeNull();
    expect(laneCellBox).not.toBeNull();
    expect(Math.abs(colHeadBox.x - laneCellBox.x)).toBeLessThan(2);
    expect(Math.abs(colHeadBox.width - laneCellBox.width)).toBeLessThan(2);

    // Garante que apenas 1 scrollbar horizontal é usada (.at-kanban) e modal detalhe carrega sob demanda
    const primeiroCard = page.locator('.at-pedido-card').first();
    await expect(primeiroCard).toBeVisible();
    const reqDetalhePromise = page.waitForResponse(
      (resp) => /\/api\/pedidos\/\d+$/.test(resp.url()) && resp.request().method() === 'GET',
    );
    await primeiroCard.getByRole('button', { name: /detalhes/i }).click();
    const respDetalhe = await reqDetalhePromise;
    expect(respDetalhe.status()).toBe(200);
    const detalheJson = await respDetalhe.json();
    const modalDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${detalheJson.numero_pedido}`) });
    await expect(modalDetalhe.getByText(/Itens e Especificações de Corte/i)).toBeVisible();
    await modalDetalhe.getByRole('button', { name: /fechar janela/i }).click();
    await expect(modalDetalhe).toBeHidden();

    // Catálogos lazy na 1ª abertura de Novo Orçamento e reuso via cache na 2ª
    let chamadasCatalogosClientes = 0;
    const contarCatalogos = (req) => {
      if (req.url().includes('/api/clientes/')) chamadasCatalogosClientes += 1;
    };
    page.on('request', contarCatalogos);

    await page.getByRole('button', { name: /novo orçamento/i }).click();
    const dialogNovo = page.getByRole('dialog', { name: /novo orçamento/i });
    await expect(dialogNovo.locator('#ped-cliente')).toBeVisible();
    expect(chamadasCatalogosClientes).toBe(1);
    await dialogNovo.getByRole('button', { name: /cancelar/i }).click();

    await page.getByRole('button', { name: /novo orçamento/i }).click();
    await expect(dialogNovo.locator('#ped-cliente')).toBeVisible();
    expect(chamadasCatalogosClientes).toBe(1);
    page.off('request', contarCatalogos);
    await dialogNovo.getByRole('button', { name: /cancelar/i }).click();

    // Verifica que abas da Lista não desmontam na troca de filtro
    await page.getByRole('button', { name: /^lista$/i }).click();
    const grupoAbas = page.getByRole('group', { name: /filtrar por status do pedido/i });
    await expect(grupoAbas).toBeVisible();
    await grupoAbas.getByRole('button', { name: /^Confirmados/i }).click();
    await expect(grupoAbas).toBeVisible();
    expect(token).toBeTruthy();

    monitor.assertSemErros();
  });
});
