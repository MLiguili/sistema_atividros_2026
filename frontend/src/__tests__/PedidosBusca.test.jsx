import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import Pedidos from '../pages/Pedidos';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const PEDIDO_CONFIRMADO = {
  id: 1,
  cliente_id: 10,
  numero_pedido: '202600001',
  status_geral: 'confirmado',
  status_producao: 'pendente',
  status_financeiro: 'sem_pagamento',
  valor_total: 300,
  saldo_devedor: 300,
  criado_em: '2026-12-01T10:00:00Z',
  cliente: { nome: 'Carlos', sobrenome: 'Mendes' },
};

const PEDIDO_RASCUNHO = {
  id: 2,
  cliente_id: 11,
  numero_pedido: '202600002',
  status_geral: 'rascunho',
  status_producao: 'pendente',
  status_financeiro: 'sem_pagamento',
  valor_total: 150,
  saldo_devedor: 150,
  criado_em: '2026-12-02T10:00:00Z',
  cliente: { nome: 'Maria', sobrenome: 'Silva' },
};

describe('Pedidos — Busca ?q=, debounce estável, Kanban confirmado e Paginação (#29)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filtra por ?q= no Kanban confirmado e na Lista paginada com debounce e limpar busca', async () => {
    const user = userEvent.setup();

    api.get.mockImplementation((url, config) => {
      if (url === '/pedidos/parametros') {
        return Promise.resolve({
          data: {
            validade_orcamento_dias_uteis: 5,
            data_hoje_loja: '2026-12-15',
            validade_padrao_sugerida: '2026-12-22',
          },
        });
      }
      if (url === '/pedidos/') {
        const q = config?.params?.q;
        return Promise.resolve({ data: q && q !== 'Carlos' ? [] : [PEDIDO_CONFIRMADO] });
      }
      if (url === '/pedidos/paginado') {
        return Promise.resolve({
          data: {
            itens: [PEDIDO_CONFIRMADO, PEDIDO_RASCUNHO],
            total: 2,
            limit: config?.params?.limit ?? 20,
            offset: config?.params?.offset ?? 0,
            tem_mais: false,
            contadores_geral: {
              todos: 2,
              rascunho: 1,
              confirmado: 1,
              entregue: 0,
              cancelado: 0,
              arquivado: 0,
            },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/pedidos']}>
        <Pedidos />
      </MemoryRouter>,
    );

    const inputBusca = await screen.findByPlaceholderText(/buscar por número do pedido ou nome do cliente/i);
    expect(await screen.findByText('202600001')).toBeInTheDocument();
    expect(screen.getByText(/1 orçamento em rascunho aguardando confirmação/i)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/pedidos/', { params: { status_geral: 'confirmado' } });

    await user.type(inputBusca, 'Carlos');
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/', {
        params: { status_geral: 'confirmado', q: 'Carlos' },
      });
    });

    const btnLimpar = await screen.findByRole('button', { name: /limpar busca/i });
    await user.click(btnLimpar);

    await waitFor(() => {
      expect(inputBusca).toHaveValue('');
      expect(api.get).toHaveBeenCalledWith('/pedidos/', { params: { status_geral: 'confirmado' } });
    });

    await user.click(screen.getByRole('button', { name: /^lista$/i }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
        params: { limit: 20, offset: 0 },
      });
    });
    expect(await screen.findByText('Exibindo 2 de 2 pedidos')).toBeInTheDocument();
  });

  it('suporta "Carregar mais", reset de paginação por aba e não reverte digitação contínua no debounce', async () => {
    const user = userEvent.setup();

    api.get.mockImplementation((url, config) => {
      if (url === '/pedidos/paginado') {
        const { offset = 0, status_geral: statusGeral, limit = 20 } = config?.params || {};
        if (limit === 1) {
          return Promise.resolve({
            data: {
              itens: [PEDIDO_CONFIRMADO],
              total: 3,
              limit: 1,
              offset: 0,
              tem_mais: true,
              contadores_geral: {
                todos: 3,
                rascunho: 1,
                confirmado: 2,
                entregue: 0,
                cancelado: 0,
                arquivado: 0,
              },
            },
          });
        }
        if (statusGeral === 'rascunho') {
          return Promise.resolve({
            data: {
              itens: [PEDIDO_RASCUNHO],
              total: 1,
              limit,
              offset,
              tem_mais: false,
              contadores_geral: {
                todos: 3,
                rascunho: 1,
                confirmado: 2,
                entregue: 0,
                cancelado: 0,
                arquivado: 0,
              },
            },
          });
        }
        if (offset === 0) {
          return Promise.resolve({
            data: {
              itens: [PEDIDO_CONFIRMADO],
              total: 3,
              limit,
              offset: 0,
              tem_mais: true,
              contadores_geral: {
                todos: 3,
                rascunho: 1,
                confirmado: 2,
                entregue: 0,
                cancelado: 0,
                arquivado: 0,
              },
            },
          });
        }
        return Promise.resolve({
          data: {
            itens: [PEDIDO_CONFIRMADO, PEDIDO_RASCUNHO],
            total: 3,
            limit,
            offset,
            tem_mais: false,
            contadores_geral: {
              todos: 3,
              rascunho: 1,
              confirmado: 2,
              entregue: 0,
              cancelado: 0,
              arquivado: 0,
            },
          },
        });
      }
      if (url === '/pedidos/') {
        return Promise.resolve({ data: [PEDIDO_CONFIRMADO] });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/pedidos']}>
        <Pedidos />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: /^lista$/i }));
    expect(await screen.findByText('Exibindo 1 de 3 pedidos')).toBeInTheDocument();

    const btnCarregarMais = screen.getByRole('button', { name: /carregar mais/i });
    await user.click(btnCarregarMais);

    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
        params: { limit: 20, offset: 1 },
      });
    });
    expect(await screen.findByText('Exibindo 2 de 3 pedidos')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /carregar mais/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /orçamentos \(rascunho\)/i }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
        params: { limit: 20, offset: 0, status_geral: 'rascunho' },
      });
    });
    expect(await screen.findByText('Exibindo 1 de 1 pedidos')).toBeInTheDocument();

    const inputBusca = screen.getByPlaceholderText(/buscar por número do pedido ou nome do cliente/i);
    await user.type(inputBusca, 'Mar');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    await user.type(inputBusca, 'ia');
    expect(inputBusca).toHaveValue('Maria');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(inputBusca).toHaveValue('Maria');
  });

  it('inicializa o input de busca a partir de ?q= na URL', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/pedidos/') {
        return Promise.resolve({ data: [] });
      }
      if (url === '/pedidos/paginado') {
        return Promise.resolve({
          data: {
            itens: [],
            total: 0,
            limit: 1,
            offset: 0,
            tem_mais: false,
            contadores_geral: {
              todos: 0,
              rascunho: 0,
              confirmado: 0,
              entregue: 0,
              cancelado: 0,
              arquivado: 0,
            },
          },
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/pedidos?q=Marina']}>
        <Pedidos />
      </MemoryRouter>,
    );

    const inputBusca = await screen.findByPlaceholderText(/buscar por número do pedido ou nome do cliente/i);
    expect(inputBusca).toHaveValue('Marina');
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/', {
        params: { status_geral: 'confirmado', q: 'Marina' },
      });
    });
  });
});
