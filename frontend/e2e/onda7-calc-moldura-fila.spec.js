import zlib from 'node:zlib';
import { expect, test } from '@playwright/test';
import {
  fazerLoginAdmin,
  monitorarErrosCriticos,
  obterTokenAdminAPI,
} from './helpers/auth';

/**
 * Calcula CRC32 IEEE 802.3 para chunks PNG em memória.
 *
 * @param {Buffer} buffer Dados do chunk.
 * @returns {number} Checksum CRC32.
 */
function calcularCrc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Gera PNG RGB válido em memória para testes E2E de foto oficial da moldura.
 *
 * @param {number} largura Largura em pixels.
 * @param {number} altura Altura em pixels.
 * @param {[number, number, number]} rgb Cor sólida RGB.
 * @returns {Buffer} Buffer PNG completo.
 */
function criarPngValido(largura, altura, rgb = [200, 138, 54]) {
  const criarChunk = (tipo, dados) => {
    const tam = Buffer.alloc(4);
    tam.writeUInt32BE(dados.length, 0);
    const tipoBuf = Buffer.from(tipo, 'ascii');
    const corpo = Buffer.concat([tipoBuf, dados]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(calcularCrc32(corpo), 0);
    return Buffer.concat([tam, corpo, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;

  const stride = 1 + largura * 3;
  const raw = Buffer.alloc(stride * altura);
  for (let y = 0; y < altura; y += 1) {
    const base = y * stride;
    raw[base] = 0;
    for (let x = 0; x < largura; x += 1) {
      const idx = base + 1 + x * 3;
      raw[idx] = rgb[0];
      raw[idx + 1] = rgb[1];
      raw[idx + 2] = rgb[2];
    }
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    criarChunk('IHDR', ihdr),
    criarChunk('IDAT', zlib.deflateSync(raw)),
    criarChunk('IEND', Buffer.alloc(0)),
  ]);
}

test.describe('Atividros E2E — Onda 7 (#44 Cálculo Interno, #45 Foto Moldura, #46 Fila Automática)', () => {
  test('#44 Calculadora oculta Vidro/Fundo quando ausentes e separa metragem comercial de consumo 45°', async ({
    page,
  }) => {
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /calculadora/i }).click();
    await expect(page).toHaveURL(/\/calculadora/);

    // Aguarda carregamento do catálogo inicial antes de limpar vidro/fundo
    await expect(page.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');

    await page.getByLabel(/largura obra/i).fill('50');
    await page.getByLabel(/altura obra/i).fill('70');
    await page.locator('#calc-vidro-tipo').selectOption('');
    await page.locator('#calc-fundo-tipo').selectOption('');

    await page.getByRole('button', { name: /adicionar moldura/i }).click();
    await page.getByLabel(/moldura camada 1/i).selectOption({ index: 1 });

    const respPromise = page.waitForResponse(
      (resp) => resp.url().includes('/calculadora/quadro') && resp.request().method() === 'POST',
    );
    await page.getByRole('button', { name: /calcular orçamento/i }).click();
    const resp = await respPromise;
    expect(resp.status()).toBe(200);
    const body = await resp.json();

    expect(body.dimensoes.possui_vidro).toBe(false);
    expect(body.dimensoes.possui_fundo).toBe(false);
    expect(body.dimensoes.molduras[0].plano_corte).toBeTruthy();
    expect(body.dimensoes.molduras[0].metragem_comercial_m).toBe(
      body.dimensoes.molduras[0].plano_corte.metragem_cobrada_total_m,
    );

    await expect(page.getByText('Obra:')).toBeVisible();
    await expect(page.getByText(/Vidro \/ Fundo:/i)).toHaveCount(0);
    await expect(page.getByText(/^Vidro:/i)).toHaveCount(0);
    await expect(page.getByText(/^Fundo:/i)).toHaveCount(0);
    await expect(page.getByText(/Área mínima cobrada/i)).toHaveCount(0);
    await expect(page.getByText(/orç\.\s*\d+,\d{2,4}\s*m/i)).toBeVisible();

    monitor.assertSemErros();
  });

  test('#45 e #46 Foto oficial da moldura, tempo estimado padrão 3, ajuste pós-confirmação e destaque Início Automático no Kanban e Modo TV', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const monitor = monitorarErrosCriticos(page);
    const sufixo = String(Date.now()).slice(-6);
    const codigoMoldura = `MLD-O7-${sufixo}`;

    await fazerLoginAdmin(page);

    // 1. Cadastra moldura já com foto oficial no Estoque (#45)
    await page.getByRole('navigation').getByRole('link', { name: /estoque/i }).click();
    await expect(page).toHaveURL(/\/estoque/);

    await page.getByRole('button', { name: /novo item/i }).click();
    const dialogNovo = page.getByRole('dialog', { name: /novo item em molduras/i });
    await dialogNovo.locator('#est-cod').fill(codigoMoldura);
    await dialogNovo.locator('#est-cor').fill('Dourado Onda 7');
    await dialogNovo.locator('#est-custo').fill('25');
    await dialogNovo.locator('#est-venda').fill('75');
    await dialogNovo.locator('#est-qtd').fill('10');

    await dialogNovo.locator('input[type="file"]').setInputFiles({
      name: 'moldura-oficial.png',
      mimeType: 'image/png',
      buffer: criarPngValido(480, 480, [200, 138, 54]),
    });
    await expect(dialogNovo.getByText('Selecionada: moldura-oficial.png')).toBeVisible();

    await dialogNovo.getByRole('button', { name: /salvar/i }).click();
    await expect(dialogNovo).toBeHidden({ timeout: 10000 });

    await page.getByLabel(/buscar no estoque/i).fill(codigoMoldura);
    const linhaMoldura = page.getByRole('row', { name: new RegExp(codigoMoldura) });
    await expect(linhaMoldura).toBeVisible();
    const thumbTabela = linhaMoldura.locator('.at-moldura-thumb-sm img');
    await expect(thumbTabela).toBeVisible();
    await expect
      .poll(async () => thumbTabela.evaluate((el) => el.complete && el.naturalWidth > 0))
      .toBe(true);

    // 2. Cria orçamento usando a moldura e validando campo padrão Tempo Estimado = 3 (#46)
    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos$/);

    await page.getByRole('button', { name: /novo orçamento/i }).click();
    const dialogPedido = page.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
    await expect(dialogPedido).toBeVisible();
    await expect(dialogPedido.getByLabel(/cliente/i)).not.toHaveValue('');

    const inputTempoForm = dialogPedido.locator('#ped-tempo-producao');
    await expect(inputTempoForm).toHaveValue('3');
    await expect(
      dialogPedido.getByText(/Defina um prazo de entrega para ativar a entrada automática/i),
    ).toBeVisible();

    // Seleciona prazo relativo de 5 dias úteis -> com tempo 3 ainda entra em A Iniciar ao confirmar
    await dialogPedido
      .getByRole('group', { name: /formato de preenchimento/i })
      .getByRole('button', { name: /dias úteis/i })
      .click();
    await dialogPedido.locator('#ped-prazo-dias').fill('5');
    await expect(
      dialogPedido.getByText(/Entra automaticamente em Na Fila em \d{2}\/\d{2}\/\d{4}/i),
    ).toBeVisible();

    // Adiciona item Quadro Sob Medida com a moldura MLD-O7-...
    await dialogPedido.getByRole('button', { name: /adicionar item/i }).click();
    const dialogItem = page.getByRole('dialog', { name: /adicionar item ao pedido/i });
    await expect(dialogItem).toBeVisible();
    await expect(dialogItem.getByLabel(/vidro \/ espelho/i)).not.toHaveValue('');
    await dialogItem.getByLabel(/largura obra/i).fill('40');
    await dialogItem.getByLabel(/altura obra/i).fill('50');
    await dialogItem.getByRole('button', { name: /adicionar moldura/i }).click();
    const selectMoldura = dialogItem.getByLabel(/moldura camada 1/i);
    const valorMoldura = await selectMoldura
      .locator('option', { hasText: codigoMoldura })
      .first()
      .getAttribute('value');
    expect(valorMoldura).toBeTruthy();
    await selectMoldura.selectOption(valorMoldura);

    await dialogItem.getByRole('button', { name: /calcular orçamento/i }).click();
    await expect(dialogItem.getByRole('button', { name: /inserir no pedido/i })).toBeVisible();
    await dialogItem.getByRole('button', { name: /inserir no pedido/i }).click();
    await expect(dialogItem).toBeHidden();

    const respPedidoPromise = page.waitForResponse(
      (r) => r.url().endsWith('/pedidos/') && r.request().method() === 'POST',
    );
    await dialogPedido.getByRole('button', { name: /criar orçamento/i }).click();
    const respPedido = await respPedidoPromise;
    expect(respPedido.status()).toBe(201);
    const pedido = await respPedido.json();

    // PedidoDetalhe abre automaticamente para rascunho
    const dialogDetalhe = page.getByRole('dialog', {
      name: new RegExp(`Pedido ${pedido.numero_pedido}`),
    });
    await expect(dialogDetalhe).toBeVisible();
    await expect(dialogDetalhe.getByText(/Produção est\.: 3 dias úteis/i)).toBeVisible();

    // Confirma o pedido -> vai para A Iniciar (falta 5 dias > 3 dias)
    await dialogDetalhe.getByRole('button', { name: /confirmar pedido/i }).click();
    await expect(dialogDetalhe.getByText('A Iniciar').first()).toBeVisible();

    // Valida foto oficial da moldura em PedidoDetalhe + ampliação
    const btnAmpliarMoldura = dialogDetalhe.getByRole('button', {
      name: new RegExp(`Ampliar foto oficial da moldura ${codigoMoldura}`),
    });
    await expect(btnAmpliarMoldura).toBeVisible();
    await expect
      .poll(async () =>
        btnAmpliarMoldura.locator('img').evaluate((el) => el.complete && el.naturalWidth > 0),
      )
      .toBe(true);
    await btnAmpliarMoldura.click();
    const dialogAmpliar = page.getByRole('dialog', { name: `Moldura ${codigoMoldura}` });
    await expect(dialogAmpliar).toBeVisible();
    await dialogAmpliar.getByRole('button', { name: /fechar janela/i }).click();

    // Ajusta tempo estimado para 10 dias úteis em pedido já confirmado -> promove para Na Fila
    await dialogDetalhe.getByRole('button', { name: /ajustar prazos/i }).click();
    const inputTempoDetalhe = dialogDetalhe.getByLabel(
      'Tempo estimado de produção (dias úteis)',
    );
    await inputTempoDetalhe.fill('10');
    await dialogDetalhe.getByRole('button', { name: /^salvar$/i }).click();

    await expect(dialogDetalhe.getByText(/Produção est\.: 10 dias úteis/i)).toBeVisible();
    await expect(dialogDetalhe.getByText('Na Fila').first()).toBeVisible();
    await dialogDetalhe.getByRole('button', { name: /fechar janela/i }).click();

    // Confirma destaque Início Automático no Kanban
    const cardKanban = page.getByRole('article', { name: `Pedido ${pedido.numero_pedido}` });
    await expect(cardKanban).toHaveClass(/at-pedido-card--auto-fila/);
    await expect(cardKanban.getByText('Início Automático')).toBeVisible();

    // 3. Verifica Modo TV em 1920x1080 (#45 chip + #46 Início Automático)
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/pedidos/tv');
    await expect(page.getByRole('heading', { name: /produção em andamento/i })).toBeVisible();

    const cardTv = page.getByRole('article', { name: `Pedido ${pedido.numero_pedido}` });
    await expect(cardTv).toBeVisible();
    await expect(cardTv).toHaveClass(/at-tv-card--auto-fila/);
    await expect(cardTv.getByText('Início Automático')).toBeVisible();
    await expect(cardTv.getByText(codigoMoldura)).toBeVisible();

    const chipThumbTv = cardTv.locator('img.at-tv-moldura-chip__thumb');
    await expect(chipThumbTv).toBeVisible();
    await expect
      .poll(async () => chipThumbTv.evaluate((el) => el.complete && el.naturalWidth > 0))
      .toBe(true);

    const semScrollTv = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(semScrollTv).toBe(true);
    const textoTv = await page.locator('.at-tv-page').innerText();
    expect(textoTv).not.toMatch(/R\$/);
    await expect(page.locator('.at-tv-card button, .at-tv-card a')).toHaveCount(0);

    // 4. Mobile 390x844: alvos >= 44px no PedidoDetalhe (miniatura da moldura + Ajustar tempo)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/pedidos');
    await page.getByRole('tab', { name: /na fila/i }).click();
    await cardKanban.getByRole('button', { name: /detalhes/i }).click();
    await expect(dialogDetalhe).toBeVisible();

    const boxThumbMob = await btnAmpliarMoldura.boundingBox();
    const btnAjustarTempo = dialogDetalhe.getByRole('button', { name: /ajustar prazos/i });
    const boxAjustarMob = await btnAjustarTempo.boundingBox();
    expect(boxThumbMob?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(boxThumbMob?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(boxAjustarMob?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Limpeza: cancela pedido criado e remove foto da moldura
    await dialogDetalhe.getByRole('button', { name: /fechar janela/i }).click();
    const token = await obterTokenAdminAPI(request);
    await request.patch(`/api/pedidos/${pedido.id}/status`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { eixo: 'geral', novo_status: 'cancelado' },
    });
    await request.delete(`/api/pedidos/${pedido.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    monitor.assertSemErros();
  });
});
