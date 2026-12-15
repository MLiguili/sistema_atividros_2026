import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import Pedidos from '../pages/Pedidos';
import { limparCacheBaseOperacao } from '../services/baseOperacaoPedidosCache';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const PEDIDO_CONFIRMADO_RESUMO = {
  id: 1,
  cliente_id: 10,
  numero_pedido: '202600001',
  status_geral: 'confirmado',
  status_producao: 'pendente',
  status_financeiro: 'sem_pagamento',
  valor_total: 300,
  valor_pago: 0,
  saldo_devedor: 300,
  criado_em: '2026-12-01T10:00:00Z',
  atualizado_em: '2026-12-01T10:00:00Z',
  requer_estorno: false,
  cliente: { id: 10, nome: 'Carlos', sobrenome: 'Mendes', telefone: '11999990001' },
};

const PEDIDO_CONFIRMADO_COMPLETO = {
  ...PEDIDO_CONFIRMADO_RESUMO,
  frete: 0,
  desconto_valor: 0,
  desconto_tipo: 'valor',
  subtotal_itens: 300,
  itens: [
    {
      id: 101,
      tipo_item: 'servico_livre',
      descricao: 'Quadro Sob Demanda',
      quantidade: 1,
      preco_unitario: 300,
      valor_sugerido: 300,
      subtotal: 300,
      molduras: [],
    },
  ],
  pagamentos: [],
  eventos: [
    { id: 1, eixo: 'geral', status_anterior: null, status_novo: 'rascunho', criado_em: '2026-12-01T10:00:00Z' },
  ],
};

const PEDIDO_RASCUNHO_RESUMO = {
  id: 2,
  cliente_id: 11,
  numero_pedido: '202600002',
  status_geral: 'rascunho',
  status_producao: 'pendente',
  status_financeiro: 'sem_pagamento',
  valor_total: 150,
  valor_pago: 0,
  saldo_devedor: 150,
  criado_em: '2026-12-02T10:00:00Z',
  atualizado_em: '2026-12-02T10:00:00Z',
  requer_estorno: false,
  cliente: { id: 11, nome: 'Maria', sobrenome: 'Silva', telefone: '11999990002' },
};

const PEDIDO_RASCUNHO_COMPLETO = {
  ...PEDIDO_RASCUNHO_RESUMO,
  frete: 0,
  desconto_valor: 0,
  desconto_tipo: 'valor',
  subtotal_itens: 150,
  itens: [
    {
      id: 202,
      tipo_item: 'servico_livre',
      descricao: 'Espelho Bisote',
      quantidade: 1,
      preco_unitario: 150,
      valor_sugerido: 150,
      subtotal: 150,
      molduras: [],
    },
  ],
  pagamentos: [],
  eventos: [],
};

describe('Pedidos — Performance (#37), Busca ?q= e Paginação (#29)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    limparCacheBaseOperacao();
  });

  it('monta Kanban em 1 única requisição (limit=200), busca ?q= e alterna para Lista paginada', async () => {
    const user = userEvent.setup();

    api.get.mockImplementation((url, config) => {
      if (url === '/pedidos/paginado') {
        const q = config?.params?.q;
        const statusGeral = config?.params?.status_geral;
        const limit = config?.params?.limit ?? 20;
        const itensBase =
          statusGeral === 'confirmado'
            ? [PEDIDO_CONFIRMADO_RESUMO]
            : [PEDIDO_CONFIRMADO_RESUMO, PEDIDO_RASCUNHO_RESUMO];
        const itens = q && q !== 'Carlos' ? [] : itensBase;
        return Promise.resolve({
          data: {
            itens,
            total: itens.length,
            limit,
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

    // 1 única chamada no mount (zero catálogos e zero GET /pedidos/)
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
      params: { status_geral: 'confirmado', limit: 200, offset: 0 },
    });

    await user.type(inputBusca, 'Carlos');
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
        params: { status_geral: 'confirmado', limit: 200, offset: 0, q: 'Carlos' },
      });
    });

    const btnLimpar = await screen.findByRole('button', { name: /limpar busca/i });
    await user.click(btnLimpar);

    await waitFor(() => {
      expect(inputBusca).toHaveValue('');
      expect(api.get).toHaveBeenLastCalledWith('/pedidos/paginado', {
        params: { status_geral: 'confirmado', limit: 200, offset: 0 },
      });
    });

    await user.click(screen.getByRole('button', { name: /^lista$/i }));
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
        params: { limit: 20, offset: 0 },
      });
    });
    expect(await screen.findByText('Exibindo 2 de 2 pedidos')).toBeInTheDocument();
  });

  it('carrega catálogos lazy com cache e abre Detalhe/Edição sob demanda via GET /pedidos/{id} (#37)', async () => {
    const user = userEvent.setup();

    api.get.mockImplementation((url, config) => {
      if (url === '/pedidos/paginado') {
        const statusGeral = config?.params?.status_geral;
        return Promise.resolve({
          data: {
            itens: statusGeral === 'confirmado' ? [PEDIDO_CONFIRMADO_RESUMO] : [PEDIDO_RASCUNHO_RESUMO],
            total: 1,
            limit: config?.params?.limit ?? 20,
            offset: 0,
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
      if (url === '/pedidos/1') {
        return Promise.resolve({ data: PEDIDO_CONFIRMADO_COMPLETO });
      }
      if (url === '/pedidos/2') {
        return Promise.resolve({ data: PEDIDO_RASCUNHO_COMPLETO });
      }
      if (url === '/pedidos/parametros') {
        return Promise.resolve({
          data: {
            validade_orcamento_dias_uteis: 5,
            data_hoje_loja: '2026-12-15',
            validade_padrao_sugerida: '2026-12-22',
          },
        });
      }
      if (url === '/clientes/') {
        return Promise.resolve({ data: [{ id: 10, nome: 'Carlos', sobrenome: 'Mendes', telefone: '11999990001' }] });
      }
      return Promise.resolve({ data: [] });
    });

    render(
      <MemoryRouter initialEntries={['/pedidos']}>
        <Pedidos />
      </MemoryRouter>,
    );

    expect(await screen.findByText('202600001')).toBeInTheDocument();
    expect(api.get.mock.calls.filter(([u]) => u === '/clientes/').length).toBe(0);

    // Abre detalhe de resumo -> dispara GET /pedidos/1 sob demanda
    await user.click(screen.getByRole('button', { name: /detalhes de 202600001/i }));
    expect(await screen.findByText(/1× quadro sob demanda/i)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/pedidos/1');

    await user.click(screen.getByRole('button', { name: /fechar janela/i }));

    // 1ª abertura de Novo Orçamento -> dispara lote de catálogos
    await user.click(screen.getByRole('button', { name: /novo orçamento/i }));
    const dialogNovo = await screen.findByRole('dialog', { name: /novo orçamento \/ pedido/i });
    await waitFor(() => {
      expect(dialogNovo.querySelector('#ped-cliente')).toBeInTheDocument();
    });
    expect(api.get.mock.calls.filter(([u]) => u === '/clientes/').length).toBe(1);
    expect(api.get.mock.calls.filter(([u]) => u === '/pedidos/parametros').length).toBe(1);

    await user.click(screen.getByRole('button', { name: /fechar janela/i }));

    // 2ª abertura de Novo Orçamento -> reutiliza cache em sessão (0 novas chamadas de catálogos)
    await user.click(screen.getByRole('button', { name: /novo orçamento/i }));
    await screen.findByRole('dialog', { name: /novo orçamento \/ pedido/i });
    expect(api.get.mock.calls.filter(([u]) => u === '/clientes/').length).toBe(1);
    await user.click(screen.getByRole('button', { name: /fechar janela/i }));

    // Alterna para Lista e edita rascunho resumo -> busca GET /pedidos/2 mantendo cache dos catálogos
    await user.click(screen.getByRole('button', { name: /^lista$/i }));
    await user.click(await screen.findByRole('button', { name: /editar/i }));
    expect(await screen.findByText(/espelho bisote/i)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/pedidos/2');
    expect(api.get.mock.calls.filter(([u]) => u === '/clientes/').length).toBe(1);
  });

  it('suporta "Carregar mais", mantém .at-tabs montada ao trocar aba e não reverte digitação no debounce', async () => {
    const user = userEvent.setup();
    let resolverAbaRascunho = null;

    api.get.mockImplementation((url, config) => {
      if (url === '/pedidos/paginado') {
        const { offset = 0, status_geral: statusGeral, limit = 20 } = config?.params || {};
        if (statusGeral === 'rascunho') {
          return new Promise((resolve) => {
            resolverAbaRascunho = () =>
              resolve({
                data: {
                  itens: [PEDIDO_RASCUNHO_RESUMO],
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
          });
        }
        if (offset === 0) {
          return Promise.resolve({
            data: {
              itens: [PEDIDO_CONFIRMADO_RESUMO],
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
            itens: [PEDIDO_CONFIRMADO_RESUMO, PEDIDO_RASCUNHO_RESUMO],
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

    // Durante troca de aba, .at-tabs não desmonta e exibe aria-busy
    await user.click(screen.getByRole('button', { name: /orçamentos \(rascunho\)/i }));
    const grupoTabs = screen.getByRole('group', { name: /filtrar por status do pedido/i });
    expect(grupoTabs).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Atualizando...')).toBeInTheDocument();

    await act(async () => {
      resolverAbaRascunho?.();
    });

    await waitFor(() => {
      expect(grupoTabs).toHaveAttribute('aria-busy', 'false');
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
      if (url === '/pedidos/paginado') {
        return Promise.resolve({
          data: {
            itens: [],
            total: 0,
            limit: 200,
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
      expect(api.get).toHaveBeenCalledWith('/pedidos/paginado', {
        params: { status_geral: 'confirmado', limit: 200, offset: 0, q: 'Marina' },
      });
    });
  });
});
