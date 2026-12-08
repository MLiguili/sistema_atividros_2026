import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import PedidoForm from '../components/pedidos/PedidoForm';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

describe('PedidoForm — Cadastro Rápido de Cliente', () => {
  it('envia nome, sobrenome e telefone obrigatórios e seleciona o cliente recém-criado', async () => {
    const user = userEvent.setup();
    const onClienteCriado = vi.fn();
    const clienteCriado = {
      id: 42,
      nome: 'Lucas',
      sobrenome: 'Oliveira',
      telefone: '11999887766',
    };
    api.post.mockResolvedValueOnce({ data: clienteCriado });

    render(
      <PedidoForm
        open
        onClose={vi.fn()}
        clientes={[]}
        onClienteCriado={onClienteCriado}
        catalogos={{ molduras: [], vidros: [], fundos: [], tabelaVidro: [], tabelaFundo: [], tabelaPaspatour: [] }}
        onSalvo={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /novo cliente/i }));

    await user.type(screen.getByLabelText(/^nome/i), 'Lucas');
    await user.type(screen.getByLabelText(/sobrenome/i), 'Oliveira');
    await user.type(screen.getByLabelText(/telefone \/ whatsapp/i), '11999887766');
    await user.click(screen.getByRole('button', { name: /^cadastrar$/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/clientes/', {
        nome: 'Lucas',
        sobrenome: 'Oliveira',
        telefone: '11999887766',
      });
      expect(onClienteCriado).toHaveBeenCalledWith(clienteCriado);
    });
  });
});
