import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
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

describe('Pedidos — Busca textual ?q= (#29 parte 1)', () => {
  it('filtra por ?q= no Kanban e na Lista com debounce e botão limpar busca', async () => {
    const user = userEvent.setup();
    const pedidosBase = [
      {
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
      },
    ];

    api.get.mockImplementation((url, config) => {
      if (url === '/pedidos/') {
        const q = config?.params?.q;
        if (q === '202600001') {
          return Promise.resolve({ data: pedidosBase });
        }
        return Promise.resolve({ data: q ? [] : pedidosBase });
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

    await user.type(inputBusca, 'Carlos');
    await waitFor(() => {
      expect(api.get).toHaveBeenCalledWith('/pedidos/', { params: { q: 'Carlos' } });
    });

    const btnLimpar = await screen.findByRole('button', { name: /limpar busca/i });
    await user.click(btnLimpar);

    await waitFor(() => {
      expect(inputBusca).toHaveValue('');
      expect(api.get).toHaveBeenLastCalledWith('/pedidos/', { params: {} });
    });

    // Alterna para Lista e confirma que o campo de busca permanece visível e funcional
    await user.click(screen.getByRole('button', { name: /^lista$/i }));
    expect(screen.getByPlaceholderText(/buscar por número do pedido ou nome do cliente/i)).toBeInTheDocument();
  });

  it('inicializa o input de busca a partir de ?q= na URL', async () => {
    api.get.mockImplementation((url) => {
      if (url === '/pedidos/') {
        return Promise.resolve({ data: [] });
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
      expect(api.get).toHaveBeenCalledWith('/pedidos/', { params: { q: 'Marina' } });
    });
  });
});
