import zlib from 'node:zlib';
import { expect, test } from '@playwright/test';
import {
  fazerLoginAdmin,
  monitorarErrosCriticos,
  navegarPeloMenu,
  obterTokenAdminAPI,
} from './helpers/auth';
import { abrirDetalhePedidoNaLista, criarOrcamentoServicoLivre } from './helpers/pedidos';

/**
 * Calcula CRC32 IEEE 802.3 para chunks de arquivos PNG gerados em memória.
 *
 * @param {Buffer} buffer Conteúdo binário do chunk PNG (tipo + dados).
 * @returns {number} Valor CRC32 não assinado.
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
 * Monta um chunk PNG completo com comprimento, tipo, carga e CRC32.
 *
 * @param {string} tipo Código de 4 caracteres ASCII do chunk.
 * @param {Buffer} dados Conteúdo binário do chunk.
 * @returns {Buffer} Chunk serializado.
 */
function criarChunkPng(tipo, dados) {
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length, 0);
  const tipoBuf = Buffer.from(tipo, 'ascii');
  const corpo = Buffer.concat([tipoBuf, dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(calcularCrc32(corpo), 0);
  return Buffer.concat([tamanho, corpo, crc]);
}

/**
 * Gera um arquivo PNG RGB válido em memória para uploads reais nos testes E2E.
 *
 * @param {number} largura Largura em pixels.
 * @param {number} altura Altura em pixels.
 * @param {[number, number, number]} rgb Cor sólida RGB.
 * @returns {Buffer} Buffer PNG completo.
 */
function criarPngValido(largura, altura, rgb = [35, 83, 117]) {
  const assinatura = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = 1 + largura * 3;
  const raw = Buffer.alloc(stride * altura);
  for (let y = 0; y < altura; y += 1) {
    const baseLinha = y * stride;
    raw[baseLinha] = 0;
    for (let x = 0; x < largura; x += 1) {
      const idx = baseLinha + 1 + x * 3;
      raw[idx] = rgb[0];
      raw[idx + 1] = rgb[1];
      raw[idx + 2] = rgb[2];
    }
  }
  const comprimido = zlib.deflateSync(raw);

  return Buffer.concat([
    assinatura,
    criarChunkPng('IHDR', ihdr),
    criarChunkPng('IDAT', comprimido),
    criarChunkPng('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Retorna um vídeo WebM VP8 válido (628 bytes) para testar upload e reprodução real no Chromium.
 *
 * @returns {Buffer} Buffer WebM completo.
 */
function criarWebmValido() {
  return Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAJEEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEcTbuMU6uEHFO7a1OsggIu7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMy4xMDBXQYxMYXZmNjEuMy4xMDBEiYhAeQAAAAAAABZUrmvBrgEAAAAAAAA414EBc8WI6b5DnxpT4zOcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QF9eEA4ImwgUC6gUCagQISVMNn+nNzn2PAgGfImUWjh0VOQ09ERVJEh4xMYXZmNjEuMy4xMDBzc9VjwItjxYjpvkOfGlPjM2fIoEWjh0VOQ09ERVJEh5NMYXZjNjEuNS4xMDMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMC40MDAwMDAwMDAAH0O2dUCN54EAo8CBAACA0AMAnQEqQABAAABHCIWFiIWEiAICAnWqA/gD+AIHGkZGAXDHSEvEAP79vaD/1Z9NCL+0j/9jMftGf43go5aBAGQA0QEAARAQABgAGFgv9AAIjoAAo5aBAMgA0QEAARAQABgAGFgv9AAIjoAAo5aBASwA0QEAARAQABgAGFgv9AAIjoAAHFO7a5G7j7OBALeK94EB8YIBm/CBAw==',
    'base64',
  );
}

test.describe('Atividros E2E — Anexos de Mídia e Miniatura no Modo TV (#41)', () => {
  test('upload de imagens e vídeo, troca de capa, lightbox, exclusão, miniatura no TV e modo somente leitura pós-entrega', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await page.getByRole('navigation').getByRole('link', { name: /pedidos/i }).click();
    await expect(page).toHaveURL(/\/pedidos$/);

    const pedido = await criarOrcamentoServicoLivre(page, {
      descricaoServico: `Obra com fotos E2E ${Date.now()}`,
      precoUnitario: '320',
      fecharDetalheAutomatico: false,
    });

    const dialogDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedido.numero_pedido}`) });
    await expect(dialogDetalhe).toBeVisible();

    const secaoAnexos = dialogDetalhe.getByRole('region', { name: /fotos e vídeos do pedido/i });
    await expect(secaoAnexos).toBeVisible();
    await expect(secaoAnexos.getByText('0/10')).toBeVisible();

    const inputArquivo = secaoAnexos.locator('input[type="file"]');
    await inputArquivo.setInputFiles([
      {
        name: 'obra-frente.png',
        mimeType: 'image/png',
        buffer: criarPngValido(600, 400, [35, 83, 117]),
      },
      {
        name: 'obra-detalhe.png',
        mimeType: 'image/png',
        buffer: criarPngValido(500, 500, [200, 138, 54]),
      },
      {
        name: 'video-oficina.webm',
        mimeType: 'video/webm',
        buffer: criarWebmValido(),
      },
    ]);

    await expect(secaoAnexos.getByText('3/10')).toBeVisible({ timeout: 15000 });
    await expect(secaoAnexos.locator('.at-anexo-card__capa-badge')).toHaveCount(1);
    await expect(secaoAnexos.getByText('Vídeo · WEBM')).toBeVisible();

    // A primeira imagem vira capa automaticamente; promovemos a segunda imagem
    const cardDetalhe = secaoAnexos.locator('.at-anexo-card', { hasText: 'obra-detalhe.png' });
    await expect(cardDetalhe.getByRole('button', { name: /definir como capa/i })).toBeVisible();
    await cardDetalhe.getByRole('button', { name: /definir como capa/i }).click();
    await expect(cardDetalhe.locator('.at-anexo-card__capa-badge')).toBeVisible();
    await expect(cardDetalhe).toHaveClass(/at-anexo-card--capa/);

    // Abre lightbox da capa e navega até o player de vídeo
    await secaoAnexos.getByRole('button', { name: 'Visualizar anexo obra-detalhe.png' }).click();
    const dialogLightbox = page.getByRole('dialog', { name: 'obra-detalhe.png' });
    await expect(dialogLightbox).toBeVisible();
    const imgLightbox = dialogLightbox.locator('img.at-anexo-lightbox__img');
    await expect(imgLightbox).toBeVisible();
    const imgCarregada = await imgLightbox.evaluate((el) => el.complete && el.naturalWidth > 0);
    expect(imgCarregada).toBe(true);

    await dialogLightbox.getByRole('button', { name: /próximo/i }).click();
    const dialogVideo = page.getByRole('dialog', { name: 'video-oficina.webm' });
    await expect(dialogVideo).toBeVisible();
    const videoEl = dialogVideo.locator('video.at-anexo-lightbox__video');
    await expect(videoEl).toBeVisible();
    await expect(videoEl).toHaveAttribute('src', new RegExp(`/api/pedidos/${pedido.id}/anexos/`));
    await expect.poll(async () => videoEl.evaluate((el) => el.readyState)).toBeGreaterThanOrEqual(1);
    await dialogVideo.getByRole('button', { name: /fechar janela/i }).click();
    await expect(dialogVideo).toBeHidden();

    // Exclui a primeira imagem via ConfirmDialog (verificando foco inicial em Cancelar)
    await secaoAnexos.getByRole('button', { name: 'Excluir anexo obra-frente.png' }).click();
    const confirmDialog = page.getByRole('dialog', { name: /excluir anexo\?/i });
    await expect(confirmDialog).toBeVisible();
    const btnCancelar = confirmDialog.getByRole('button', { name: /^cancelar$/i });
    await expect(btnCancelar).toBeFocused();
    await confirmDialog.getByRole('button', { name: /^excluir anexo$/i }).click();
    await expect(confirmDialog).toBeHidden();
    await expect(secaoAnexos.getByText('2/10')).toBeVisible();

    // Confirma o pedido para ele aparecer no Modo TV
    await dialogDetalhe.getByRole('button', { name: /confirmar pedido/i }).click();
    await expect(dialogDetalhe.getByRole('button', { name: /baixar e produzir/i })).toBeVisible();
    await dialogDetalhe.getByRole('button', { name: /fechar janela/i }).click();

    // Verifica miniatura da capa no Modo TV em 1920x1080
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/pedidos/tv');
    await expect(page.getByRole('heading', { name: /produção em andamento/i })).toBeVisible();

    const cardTv = page.getByRole('article', { name: `Pedido ${pedido.numero_pedido}` });
    await expect(cardTv).toBeVisible();
    const thumbTv = cardTv.locator('img.at-tv-card__thumb');
    await expect(thumbTv).toBeVisible();
    await expect.poll(async () => thumbTv.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true);

    const semScrollTv = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(semScrollTv).toBe(true);
    const textoTv = await page.locator('.at-tv-page').innerText();
    expect(textoTv).not.toMatch(/R\$/);
    await expect(page.locator('.at-tv-card button, .at-tv-card a')).toHaveCount(0);

    // Conduz o pedido para Entregue pela API (baixa-estoque + etapas finais) e valida seção em modo somente leitura na UI
    const token = await obterTokenAdminAPI(request);
    const respBaixa = await request.post(`/api/pedidos/${pedido.id}/baixa-estoque`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { ajustes_molduras: [], observacao: 'Baixa E2E anexos' },
    });
    expect(respBaixa.ok()).toBeTruthy();

    for (const payload of [
      { eixo: 'producao', novo_status: 'embalando' },
      { eixo: 'producao', novo_status: 'pronto_entrega' },
      { eixo: 'geral', novo_status: 'entregue' },
    ]) {
      const respStatus = await request.patch(`/api/pedidos/${pedido.id}/status`, {
        headers: { Authorization: `Bearer ${token}` },
        data: payload,
      });
      expect(respStatus.ok()).toBeTruthy();
    }

    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/pedidos');
    const modalEntregue = await abrirDetalhePedidoNaLista(page, pedido.numero_pedido);
    const secaoSomenteLeitura = modalEntregue.getByRole('region', { name: /fotos e vídeos do pedido/i });
    await expect(secaoSomenteLeitura.getByText(/modo somente leitura para este status/i)).toBeVisible();
    await expect(secaoSomenteLeitura.getByRole('button', { name: /adicionar foto ou vídeo/i })).toHaveCount(0);
    await expect(secaoSomenteLeitura.getByRole('button', { name: /excluir anexo/i })).toHaveCount(0);
    await expect(secaoSomenteLeitura.locator('.at-anexo-card__capa-badge')).toBeVisible();

    // Limpeza do pedido entregue não cancela/deleta via API, mantém banco limpo para arquitetura existente (só arquiva)
    await request.patch(`/api/pedidos/${pedido.id}/status`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { eixo: 'geral', novo_status: 'arquivado' },
    });

    monitor.assertSemErros();
  });

  test('mobile 390x844 exibe grade de anexos em 2 colunas sem overflow e alvos >= 44px', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const monitor = monitorarErrosCriticos(page);
    await fazerLoginAdmin(page);

    await navegarPeloMenu(page, /pedidos/i);
    await expect(page).toHaveURL(/\/pedidos$/);

    const pedido = await criarOrcamentoServicoLivre(page, {
      descricaoServico: `Anexo Mobile E2E ${Date.now()}`,
      precoUnitario: '190',
      fecharDetalheAutomatico: false,
    });

    const dialogDetalhe = page.getByRole('dialog', { name: new RegExp(`Pedido ${pedido.numero_pedido}`) });
    const secaoAnexos = dialogDetalhe.getByRole('region', { name: /fotos e vídeos do pedido/i });
    await secaoAnexos.locator('input[type="file"]').setInputFiles([
      {
        name: 'mobile-1.png',
        mimeType: 'image/png',
        buffer: criarPngValido(320, 320, [35, 83, 117]),
      },
      {
        name: 'mobile-2.png',
        mimeType: 'image/png',
        buffer: criarPngValido(320, 320, [45, 130, 90]),
      },
    ]);

    await expect(secaoAnexos.getByText('2/10')).toBeVisible({ timeout: 15000 });

    const btnAdd = secaoAnexos.getByRole('button', { name: /adicionar foto ou vídeo/i });
    const btnCapa = secaoAnexos.getByRole('button', { name: /definir como capa/i }).first();
    const boxAdd = await btnAdd.boundingBox();
    const boxCapa = await btnCapa.boundingBox();
    expect(boxAdd?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(boxCapa?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Garante contenção dentro do card em todos os cards de anexo (ex.: Definir como capa + Excluir no mobile 390px)
    const cards = secaoAnexos.locator('.at-anexo-card');
    const totalCards = await cards.count();
    expect(totalCards).toBe(2);
    for (let idx = 0; idx < totalCards; idx += 1) {
      const card = cards.nth(idx);
      const cardBox = await card.boundingBox();
      expect(cardBox).not.toBeNull();
      const botoesCard = card.locator('.at-anexo-card__acoes button');
      const qtdBotoes = await botoesCard.count();
      expect(qtdBotoes).toBeGreaterThanOrEqual(1);
      for (let b = 0; b < qtdBotoes; b += 1) {
        const btn = botoesCard.nth(b);
        await expect(btn).toBeVisible();
        const btnBox = await btn.boundingBox();
        expect(btnBox).not.toBeNull();
        expect(btnBox.height).toBeGreaterThanOrEqual(44);
        expect(btnBox.width).toBeGreaterThanOrEqual(44);
        expect(btnBox.x).toBeGreaterThanOrEqual(cardBox.x - 0.5);
        expect(btnBox.x + btnBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 0.5);
        expect(btnBox.y).toBeGreaterThanOrEqual(cardBox.y - 0.5);
        expect(btnBox.y + btnBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 0.5);
      }
    }

    const gridCols = await secaoAnexos
      .locator('.at-anexos-grid')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
    expect(gridCols).toBe(2);

    const semOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(semOverflow).toBe(true);

    // Exclui rascunho criado pela API após fechar o detalhe
    await dialogDetalhe.getByRole('button', { name: /fechar janela/i }).click();
    const token = await obterTokenAdminAPI(request);
    const respDel = await request.delete(`/api/pedidos/${pedido.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(respDel.status()).toBe(204);

    monitor.assertSemErros();
  });
});
