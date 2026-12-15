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

const CATALOGOS_VAZIOS = {
  molduras: [],
  vidros: [],
  fundos: [],
  tabelaVidro: [],
  tabelaFundo: [],
  tabelaPaspatour: [],
};

const CLIENTES_BASE = [
  { id: 1, nome: 'Ana', sobrenome: 'Clara', telefone: '11999990000' },
];

const ITEM_BASE = {
  tipo_item: 'servico_livre',
  descricao: 'Restauração simples',
  quantidade: 1,
  valor_sugerido: 120,
  preco_unitario: 120,
  molduras: [],
};

describe('PedidoForm — Validade padrão, prazo em dias úteis e marcação opcional (#26)', () => {
  it('pré-preenche validade com parâmetros da loja, marca opcionais e envia prazo em dias úteis', async () => {
    const user = userEvent.setup();
    const onSalvo = vi.fn();
    const onClose = vi.fn();

    api.post.mockResolvedValueOnce({
      data: { id: 10, numero_pedido: '202600010', status_geral: 'rascunho' },
    });

    render(
      <PedidoForm
        open
        onClose={onClose}
        itemInicialCalculadora={ITEM_BASE}
        clientes={CLIENTES_BASE}
        onClienteCriado={vi.fn()}
        catalogos={CATALOGOS_VAZIOS}
        parametros={{
          validade_orcamento_dias_uteis: 5,
          data_hoje_loja: '2026-12-11',
          validade_padrao_sugerida: '2026-12-18',
        }}
        onSalvo={onSalvo}
      />,
    );

    expect(screen.getByLabelText(/validade do orçamento/i)).toHaveValue('2026-12-18');
    expect(screen.getByText(/padrão da loja: 5 dias úteis/i)).toBeInTheDocument();
    expect(screen.getAllByText('(opcional)').length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText(/\(mínimo 1 item\)/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/^cliente/i), '1');
    await user.click(screen.getByRole('button', { name: /dias úteis/i }));

    const inputDias = screen.getByPlaceholderText(/ex\.: 7/i);
    await user.type(inputDias, '3');

    expect(screen.getByText(/previsão: 16\/12\/2026 \(seg–sex\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /criar orçamento \(rascunho\)/i }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/pedidos/',
        expect.objectContaining({
          cliente_id: 1,
          data_validade_orcamento: '2026-12-18',
          prazo_entrega: null,
          prazo_entrega_dias_uteis: 3,
        }),
      );
    });
    expect(onSalvo).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('preserva a validade existente ao editar um pedido em rascunho', () => {
    render(
      <PedidoForm
        open
        onClose={vi.fn()}
        pedidoEdicao={{
          id: 5,
          numero_pedido: '202600005',
          cliente_id: 1,
          data_validade_orcamento: '2026-11-30',
          prazo_entrega: '2026-12-05',
          itens: [{ ...ITEM_BASE, id: 1, molduras: [] }],
        }}
        clientes={CLIENTES_BASE}
        onClienteCriado={vi.fn()}
        catalogos={CATALOGOS_VAZIOS}
        parametros={{
          validade_orcamento_dias_uteis: 5,
          data_hoje_loja: '2026-12-15',
          validade_padrao_sugerida: '2026-12-22',
        }}
        onSalvo={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/validade do orçamento/i)).toHaveValue('2026-11-30');
    expect(screen.getByLabelText(/^prazo de entrega/i)).toHaveValue('2026-12-05');
  });
});
