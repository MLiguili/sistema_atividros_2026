import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import Pedidos from '../pages/Pedidos';
import PedidosTv from '../pages/PedidosTv';
import { ProvedorToast } from '../context/ContextoToast';
import ToastRegion from '../components/ui/ToastRegion';
import { obterDataHojeIsoLocal } from '../utils/datas';
import { classificarUrgenciaPrazo, ordenarCardsCelulaTv } from '../utils/kanban';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

/**
 * Soma ou subtrai dias corridos a partir de hoje retornando YYYY-MM-DD local.
 *
 * @param {number} deltaDias Quantidade de dias relativos a hoje.
 * @returns {string} Data YYYY-MM-DD.
 */
function diaRelativoIso(deltaDias) {
  const d = new Date();
  d.setDate(d.getDate() + deltaDias);
  return obterDataHojeIsoLocal(d);
}

describe('PedidosTv — Modo TV em Tela Cheia (/pedidos/tv | #39)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renderiza quadro read-only sem valores R$, sem botões nos cards, com 3 raias e urgência de prazos', async () => {
    const hoje = diaRelativoIso(0);
    const ontem = diaRelativoIso(-1);
    const amanha = diaRelativoIso(1);

    const pedidosMock = [
      {
        id: 1,
        numero_pedido: '202600101',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'sem_pagamento',
        prazo_entrega: amanha,
        valor_total: 450,
        saldo_devedor: 450,
        cliente: { nome: 'Alice', sobrenome: 'Prazo' },
      },
      {
        id: 2,
        numero_pedido: '202600102',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'sem_pagamento',
        prazo_entrega: ontem,
        valor_total: 720,
        saldo_devedor: 720,
        cliente: { nome: 'Bruno', sobrenome: 'Atrasado' },
      },
      {
        id: 3,
        numero_pedido: '202600103',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'sem_pagamento',
        prazo_entrega: hoje,
        valor_total: 390,
        saldo_devedor: 390,
        cliente: { nome: 'Carla', sobrenome: 'Hoje' },
      },
      {
        id: 4,
        numero_pedido: '202600104',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'estornado',
        prazo_entrega: null,
        valor_total: 980,
        saldo_devedor: 980,
        cliente: { nome: 'Daniel', sobrenome: 'Estornado' },
      },
      {
        id: 5,
        numero_pedido: '202600105',
        status_geral: 'confirmado',
        status_producao: 'em_producao',
        status_financeiro: 'pago_total',
        prazo_entrega: null,
        valor_total: 600,
        saldo_devedor: 0,
        cliente: { nome: 'Elena', sobrenome: 'Quitada' },
      },
    ];

    api.get.mockResolvedValue({
      data: {
        itens: pedidosMock,
        total: pedidosMock.length,
        limit: 200,
        offset: 0,
        tem_mais: false,
        contadores_geral: { todos: 5, confirmado: 5, rascunho: 0, entregue: 0, cancelado: 0, arquivado: 0 },
      },
    });

    const { container } = render(
      <ProvedorToast>
        <MemoryRouter initialEntries={['/pedidos/tv']}>
          <Routes>
            <Route path="/pedidos/tv" element={<PedidosTv />} />
          </Routes>
        </MemoryRouter>
        <ToastRegion />
      </ProvedorToast>,
    );

    expect(await screen.findByText('#202600104')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /produção em andamento/i })).toBeInTheDocument();
    expect(screen.getByText('5 ativos')).toBeInTheDocument();

    // Chamada leve padrão Onda 4 (#37)
    expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
      params: { status_geral: 'confirmado', limit: 200, offset: 0 },
    });

    // Zero R$ visível na página TV
    expect(container.textContent).not.toMatch(/R\$/);

    // Zero botões ou links dentro dos cartões
    expect(container.querySelectorAll('.at-tv-card button, .at-tv-card a')).toHaveLength(0);

    // Ordenação interna na célula Na Fila da raia Sem Pagamento: Estornado -> Atrasado -> Hoje -> Normal
    const raiaSem = screen.getByRole('region', { name: /Raia Sem Pagamento/i });
    expect(within(raiaSem).getByText(/· 1 estornado/i)).toBeInTheDocument();
    const cardsSem = within(raiaSem).getAllByRole('article');
    expect(cardsSem.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Pedido 202600104',
      'Pedido 202600102',
      'Pedido 202600103',
      'Pedido 202600101',
    ]);
    expect(within(cardsSem[0]).getByText('Estornado')).toBeInTheDocument();
    expect(within(cardsSem[1]).getByText(/Atrasado ·/i)).toBeInTheDocument();
    expect(within(cardsSem[2]).getByText('Entrega Hoje')).toBeInTheDocument();
    expect(within(cardsSem[3]).getByText(/Prazo /i)).toBeInTheDocument();

    // Raia vazia compacta (Pgto. Parcial = 0)
    const raiaParcial = screen.getByRole('region', { name: /Raia Pgto\. Parcial/i });
    expect(within(raiaParcial).getByText('Nenhum pedido nesta faixa')).toBeInTheDocument();
    expect(raiaParcial.querySelector('.at-tv-lane__grid')).toBeNull();

    // Raia Pago Total com pedido Sem prazo
    const raiaPago = screen.getByRole('region', { name: /Raia Pago Total/i });
    expect(within(raiaPago).getByText('Sem prazo')).toBeInTheDocument();
  });

  it('mantém último quadro válido e exibe aviso de reconexão quando polling de 30s falha', async () => {
    vi.useFakeTimers();

    api.get
      .mockResolvedValueOnce({
        data: {
          itens: [
            {
              id: 7,
              numero_pedido: '202600007',
              status_geral: 'confirmado',
              status_producao: 'em_producao',
              status_financeiro: 'pago_total',
              prazo_entrega: null,
              cliente: { nome: 'Marina', sobrenome: 'Costa' },
            },
          ],
          total: 1,
          limit: 200,
          offset: 0,
          tem_mais: false,
          contadores_geral: { todos: 1, confirmado: 1, rascunho: 0, entregue: 0, cancelado: 0, arquivado: 0 },
        },
      })
      .mockRejectedValueOnce(new Error('Falha de rede'));

    render(
      <ProvedorToast>
        <MemoryRouter initialEntries={['/pedidos/tv']}>
          <PedidosTv />
        </MemoryRouter>
        <ToastRegion />
      </ProvedorToast>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('#202600007')).toBeInTheDocument();
    expect(screen.getByText(/atualizado às/i)).toBeInTheDocument();

    // Avança 30 segundos para disparar polling que falha
    await act(async () => {
      vi.advanceTimersByTime(30000);
      await Promise.resolve();
    });

    expect(api.get).toHaveBeenCalledTimes(2);
    expect(screen.getByText('#202600007')).toBeInTheDocument();
    expect(screen.getByText(/reconectando · último sync às/i)).toBeInTheDocument();
  });

  it('aciona Fullscreen API ou orienta F11 ao clicar em Tela Cheia e expõe link Modo TV em Pedidos', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({
      data: {
        itens: [],
        total: 0,
        limit: 200,
        offset: 0,
        tem_mais: false,
        contadores_geral: { todos: 0, confirmado: 0, rascunho: 0, entregue: 0, cancelado: 0, arquivado: 0 },
      },
    });

    const originalRequestFullscreen = document.documentElement.requestFullscreen;
    document.documentElement.requestFullscreen = vi.fn().mockRejectedValueOnce(new Error('Bloqueado'));

    try {
      const { unmount } = render(
        <ProvedorToast>
          <MemoryRouter initialEntries={['/pedidos/tv']}>
            <PedidosTv />
          </MemoryRouter>
          <ToastRegion />
        </ProvedorToast>,
      );

      const btnTelaCheia = await screen.findByRole('button', { name: /tela cheia/i });
      await user.click(btnTelaCheia);
      expect(document.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
      expect(await screen.findByText(/use f11 para entrar em tela cheia/i)).toBeInTheDocument();
      unmount();

      render(
        <ProvedorToast>
          <MemoryRouter initialEntries={['/pedidos']}>
            <Pedidos />
          </MemoryRouter>
        </ProvedorToast>,
      );

      const linkTv = await screen.findByRole('link', { name: /modo tv/i });
      expect(linkTv).toHaveAttribute('href', '/pedidos/tv');
      expect(linkTv).toHaveAttribute('target', '_blank');
      expect(linkTv).toHaveAttribute('rel', 'noopener noreferrer');
    } finally {
      document.documentElement.requestFullscreen = originalRequestFullscreen;
    }
  });

  it('classifica urgência e ordena células TV determinísticamente', () => {
    expect(classificarUrgenciaPrazo('2026-12-10', '2026-12-15').label).toBe('Atrasado · 10/12');
    expect(classificarUrgenciaPrazo('2026-12-15', '2026-12-15').label).toBe('Entrega Hoje');
    expect(classificarUrgenciaPrazo('2026-12-20', '2026-12-15').label).toBe('Prazo 20/12');
    expect(classificarUrgenciaPrazo(null, '2026-12-15').label).toBe('Sem prazo');

    const ordenados = ordenarCardsCelulaTv(
      [
        { id: 1, status_financeiro: 'sem_pagamento', prazo_entrega: null },
        { id: 2, status_financeiro: 'sem_pagamento', prazo_entrega: '2026-12-20' },
        { id: 3, status_financeiro: 'sem_pagamento', prazo_entrega: '2026-12-15' },
        { id: 4, status_financeiro: 'sem_pagamento', prazo_entrega: '2026-12-10' },
        { id: 5, status_financeiro: 'estornado', prazo_entrega: null },
      ],
      '2026-12-15',
    );
    expect(ordenados.map((p) => p.id)).toEqual([5, 4, 3, 2, 1]);
  });

  it('exibe miniatura da capa quando capa_miniatura_url existe e oculta em fallback sem placeholder vazio', async () => {
    api.get.mockResolvedValue({
      data: {
        itens: [
          {
            id: 21,
            numero_pedido: '202600221',
            status_geral: 'confirmado',
            status_producao: 'em_producao',
            status_financeiro: 'pago_total',
            prazo_entrega: diaRelativoIso(2),
            valor_total: 400,
            saldo_devedor: 0,
            capa_anexo_id: 99,
            capa_miniatura_url: '/pedidos/21/anexos/99/miniatura',
            cliente: { nome: 'Lucia', sobrenome: 'Moldura' },
          },
          {
            id: 22,
            numero_pedido: '202600222',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'sem_pagamento',
            prazo_entrega: null,
            valor_total: 250,
            saldo_devedor: 250,
            capa_anexo_id: null,
            capa_miniatura_url: null,
            cliente: { nome: 'Marcos', sobrenome: 'Vidro' },
          },
        ],
        total: 2,
        limit: 200,
        offset: 0,
        tem_mais: false,
        contadores_geral: { todos: 2, confirmado: 2, rascunho: 0, entregue: 0, cancelado: 0, arquivado: 0 },
      },
    });

    const { container } = render(
      <ProvedorToast>
        <MemoryRouter initialEntries={['/pedidos/tv']}>
          <Routes>
            <Route path="/pedidos/tv" element={<PedidosTv />} />
          </Routes>
        </MemoryRouter>
        <ToastRegion />
      </ProvedorToast>,
    );

    const cardComFoto = await screen.findByRole('article', { name: 'Pedido 202600221' });
    const cardSemFoto = screen.getByRole('article', { name: 'Pedido 202600222' });

    const imgCapa = cardComFoto.querySelector('img.at-tv-card__thumb');
    expect(imgCapa).not.toBeNull();
    expect(imgCapa.getAttribute('src')).toBe('/api/pedidos/21/anexos/99/miniatura');
    expect(cardSemFoto.querySelector('.at-tv-card__body')).toBeNull();
    expect(cardSemFoto.querySelector('img')).toBeNull();

    expect(container.textContent).not.toMatch(/R\$/);
    expect(container.querySelectorAll('.at-tv-card button, .at-tv-card a')).toHaveLength(0);

    fireEvent.error(imgCapa);
    expect(cardComFoto.querySelector('img.at-tv-card__thumb')).toBeNull();
    expect(cardComFoto.getByText ? cardComFoto.getByText('Lucia Moldura') : within(cardComFoto).getByText('Lucia Moldura')).toBeInTheDocument();
  });

  it('renderiza chips de molduras (com foto oficial, fallback Frame e onError) mantendo 0 R$ e 0 botões (#45)', async () => {
    api.get.mockResolvedValue({
      data: {
        itens: [
          {
            id: 31,
            numero_pedido: '202600331',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'pago_total',
            prazo_entrega: diaRelativoIso(2),
            valor_total: 520,
            saldo_devedor: 0,
            capa_anexo_id: 88,
            capa_miniatura_url: '/pedidos/31/anexos/88/miniatura',
            molduras_resumo: [
              {
                moldura_id: 1,
                codigo: 'MLD-DOURADA-4CM',
                url_miniatura: '/estoque/molduras/1/miniatura',
              },
              {
                moldura_id: 2,
                codigo: 'MLD-PRETA-2CM',
                url_miniatura: null,
              },
            ],
            cliente: { nome: 'Marina', sobrenome: 'Artes' },
          },
          {
            id: 32,
            numero_pedido: '202600332',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'sem_pagamento',
            prazo_entrega: null,
            valor_total: 180,
            saldo_devedor: 180,
            capa_anexo_id: null,
            capa_miniatura_url: null,
            molduras_resumo: [],
            cliente: { nome: 'Joao', sobrenome: 'Vidro' },
          },
        ],
        total: 2,
        limit: 200,
        offset: 0,
        tem_mais: false,
        contadores_geral: { todos: 2, confirmado: 2, rascunho: 0, entregue: 0, cancelado: 0, arquivado: 0 },
      },
    });

    const { container } = render(
      <ProvedorToast>
        <MemoryRouter initialEntries={['/pedidos/tv']}>
          <Routes>
            <Route path="/pedidos/tv" element={<PedidosTv />} />
          </Routes>
        </MemoryRouter>
        <ToastRegion />
      </ProvedorToast>,
    );

    const cardComMolduras = await screen.findByRole('article', { name: 'Pedido 202600331' });
    const cardSemMolduras = screen.getByRole('article', { name: 'Pedido 202600332' });

    expect(cardComMolduras.querySelector('.at-tv-card__molduras')).not.toBeNull();
    expect(cardSemMolduras.querySelector('.at-tv-card__molduras')).toBeNull();
    expect(within(cardComMolduras).getByText('MLD-DOURADA-4CM')).toBeInTheDocument();
    expect(within(cardComMolduras).getByText('MLD-PRETA-2CM')).toBeInTheDocument();

    const thumbMoldura = cardComMolduras.querySelector('img.at-tv-moldura-chip__thumb');
    expect(thumbMoldura).not.toBeNull();
    expect(thumbMoldura.getAttribute('src')).toBe('/api/estoque/molduras/1/miniatura');

    expect(container.textContent).not.toMatch(/R\$/);
    expect(container.querySelectorAll('.at-tv-card button, .at-tv-card a')).toHaveLength(0);

    fireEvent.error(thumbMoldura);
    expect(cardComMolduras.querySelector('img.at-tv-moldura-chip__thumb')).toBeNull();
    expect(within(cardComMolduras).getByText('MLD-DOURADA-4CM')).toBeInTheDocument();
  });

  it('exibe destaque Início Automático no Modo TV apenas em na_fila com movido_automaticamente_fila=true (#46)', async () => {
    api.get.mockResolvedValue({
      data: {
        itens: [
          {
            id: 41,
            numero_pedido: '202600441',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'pago_total',
            prazo_entrega: diaRelativoIso(1),
            movido_automaticamente_fila: true,
            valor_total: 400,
            saldo_devedor: 0,
            cliente: { nome: 'Sofia', sobrenome: 'Auto' },
          },
          {
            id: 42,
            numero_pedido: '202600442',
            status_geral: 'confirmado',
            status_producao: 'em_producao',
            status_financeiro: 'pago_total',
            prazo_entrega: diaRelativoIso(1),
            movido_automaticamente_fila: true,
            valor_total: 400,
            saldo_devedor: 0,
            cliente: { nome: 'Tiago', sobrenome: 'Producao' },
          },
          {
            id: 43,
            numero_pedido: '202600443',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'sem_pagamento',
            prazo_entrega: diaRelativoIso(2),
            movido_automaticamente_fila: false,
            valor_total: 400,
            saldo_devedor: 400,
            cliente: { nome: 'Vera', sobrenome: 'Manual' },
          },
        ],
        total: 3,
        limit: 200,
        offset: 0,
        tem_mais: false,
        contadores_geral: { todos: 3, confirmado: 3, rascunho: 0, entregue: 0, cancelado: 0, arquivado: 0 },
      },
    });

    const { container } = render(
      <ProvedorToast>
        <MemoryRouter initialEntries={['/pedidos/tv']}>
          <Routes>
            <Route path="/pedidos/tv" element={<PedidosTv />} />
          </Routes>
        </MemoryRouter>
        <ToastRegion />
      </ProvedorToast>,
    );

    const cardAuto = await screen.findByRole('article', { name: 'Pedido 202600441' });
    const cardEmProducao = screen.getByRole('article', { name: 'Pedido 202600442' });
    const cardManual = screen.getByRole('article', { name: 'Pedido 202600443' });

    expect(cardAuto).toHaveClass('at-tv-card--auto-fila');
    expect(within(cardAuto).getByText('Início Automático')).toBeInTheDocument();

    expect(cardEmProducao).not.toHaveClass('at-tv-card--auto-fila');
    expect(within(cardEmProducao).queryByText('Início Automático')).not.toBeInTheDocument();

    expect(cardManual).not.toHaveClass('at-tv-card--auto-fila');
    expect(within(cardManual).queryByText('Início Automático')).not.toBeInTheDocument();

    expect(container.textContent).not.toMatch(/R\$/);
    expect(container.querySelectorAll('.at-tv-card button, .at-tv-card a')).toHaveLength(0);
  });
});
