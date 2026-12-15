import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PedidoForm from '../components/pedidos/PedidoForm';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

describe('Modais de formulário com closeOnBackdrop={false} (#27)', () => {
  it('não fecha PedidoForm nem Cadastro Rápido de Cliente ao clicar no backdrop, mas fecha no botão Fechar/Cancelar', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <PedidoForm
        open
        onClose={onClose}
        clientes={[{ id: 1, nome: 'Ana', sobrenome: 'Costa', telefone: '11999990000' }]}
        onClienteCriado={vi.fn()}
        catalogos={{ molduras: [], vidros: [], fundos: [], tabelaVidro: [], tabelaFundo: [], tabelaPaspatour: [] }}
        onSalvo={vi.fn()}
      />,
    );

    const dialogPedido = screen.getByRole('dialog', { name: /novo orçamento \/ pedido/i });
    fireEvent.click(dialogPedido);
    expect(onClose).not.toHaveBeenCalled();

    // Abre Cadastro Rápido de Cliente e testa clique no backdrop dele também
    await user.click(screen.getByRole('button', { name: /novo cliente/i }));
    const dialogCliente = screen.getByRole('dialog', { name: /cadastro rápido de cliente/i });
    fireEvent.click(dialogCliente);
    expect(dialogCliente).toBeVisible();

    const cancelarBtns = screen.getAllByRole('button', { name: /^cancelar$/i });
    await user.click(cancelarBtns[cancelarBtns.length - 1]);
    expect(screen.queryByRole('dialog', { name: /cadastro rápido de cliente/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /fechar janela/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
