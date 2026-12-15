import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import ModalBaixaEstoque from '../components/pedidos/ModalBaixaEstoque';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe('ModalBaixaEstoque', () => {
  it('ajusta barras com stepper, exibe alerta não bloqueante em ruptura e envia baixa-estoque', async () => {
    const user = userEvent.setup();
    const onConfirmado = vi.fn();

    api.get.mockResolvedValueOnce({
      data: {
        possui_insumos_estoque: true,
        molduras: [
          {
            moldura_id: 7,
            codigo: 'MLD-001',
            cor: 'Preto',
            barras_sugeridas: 1,
            estoque_atual_barras: 1,
            saldo_projetado: 0,
            em_ruptura: false,
          },
        ],
        vidros: [],
        fundos: [],
        materiais_para_compra: ["Fundo 'Foam Board' (0.4000 m²) não cadastrado no estoque — precisa ser comprado."],
      },
    });
    api.post.mockResolvedValueOnce({
      data: {
        pedido: { id: 10, numero_pedido: 'PED-2026-0001' },
        materiais_baixados: [],
        alertas_ruptura: ['Moldura MLD-001 ficou negativa (-1)'],
      },
    });

    render(
      <ModalBaixaEstoque
        open
        onClose={() => {}}
        pedido={{ id: 10, numero_pedido: 'PED-2026-0001' }}
        onConfirmado={onConfirmado}
      />,
    );

    expect(await screen.findByText(/MLD-001 — Preto/)).toBeInTheDocument();
    expect(screen.getByText(/compra de material necessária/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /aumentar barras de MLD-001/i }));

    expect(await screen.findByText(/ruptura de estoque projetada/i)).toBeInTheDocument();
    const confirmBtn = screen.getByRole('button', { name: /confirmar baixa e iniciar produção/i });
    expect(confirmBtn).toBeEnabled();

    await user.click(confirmBtn);
    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/pedidos/10/baixa-estoque', {
        ajustes_molduras: [{ moldura_id: 7, barras_baixadas: 2 }],
        observacao: null,
      });
      expect(onConfirmado).toHaveBeenCalled();
    });
  });

  it('limpa insumos fantasmas ao trocar para pedido com erro, bloqueia confirmação e permite tentar novamente (Issue #18)', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValueOnce({
      data: {
        possui_insumos_estoque: true,
        molduras: [
          {
            moldura_id: 7,
            codigo: 'MLD-001',
            cor: 'Preto',
            barras_sugeridas: 1,
            estoque_atual_barras: 3,
            saldo_projetado: 2,
            em_ruptura: false,
          },
        ],
        vidros: [],
        fundos: [],
        materiais_para_compra: [],
      },
    });

    const { rerender } = render(
      <ModalBaixaEstoque
        open
        onClose={() => {}}
        pedido={{ id: 10, numero_pedido: '202600002' }}
        onConfirmado={vi.fn()}
      />,
    );

    expect(await screen.findByText(/MLD-001 — Preto/)).toBeInTheDocument();

    api.get.mockRejectedValueOnce({
      response: { data: { detail: 'Falha ao consultar estoque do pedido.' } },
    });

    rerender(
      <ModalBaixaEstoque
        open
        onClose={() => {}}
        pedido={{ id: 11, numero_pedido: '202600010' }}
        onConfirmado={vi.fn()}
      />,
    );

    expect(await screen.findByText(/Falha ao consultar estoque do pedido\./i)).toBeInTheDocument();
    expect(screen.queryByText(/MLD-001 — Preto/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /confirmar baixa e iniciar produção/i })).toBeDisabled();

    api.get.mockResolvedValueOnce({
      data: {
        possui_insumos_estoque: false,
        molduras: [],
        vidros: [],
        fundos: [],
        materiais_para_compra: [],
      },
    });

    await user.click(screen.getByRole('button', { name: /tentar novamente/i }));
    expect(await screen.findByText(/não possui insumos vinculados ao estoque físico/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /confirmar baixa e iniciar produção/i })).toBeEnabled();
  });

  it('ignora resposta fora de ordem de pedido anterior quando o usuário troca de pedido rapidamente (Issue #18)', async () => {
    let resolverPedidoAntigo;
    const promessaAntiga = new Promise((resolve) => {
      resolverPedidoAntigo = resolve;
    });

    api.get.mockReturnValueOnce(promessaAntiga);

    const { rerender } = render(
      <ModalBaixaEstoque
        open
        onClose={() => {}}
        pedido={{ id: 20, numero_pedido: '202600020' }}
        onConfirmado={vi.fn()}
      />,
    );

    api.get.mockResolvedValueOnce({
      data: {
        possui_insumos_estoque: true,
        molduras: [
          {
            moldura_id: 99,
            codigo: 'MLD-NOVO',
            cor: 'Dourado',
            barras_sugeridas: 1,
            estoque_atual_barras: 5,
            saldo_projetado: 4,
            em_ruptura: false,
          },
        ],
        vidros: [],
        fundos: [],
        materiais_para_compra: [],
      },
    });

    rerender(
      <ModalBaixaEstoque
        open
        onClose={() => {}}
        pedido={{ id: 21, numero_pedido: '202600021' }}
        onConfirmado={vi.fn()}
      />,
    );

    expect(await screen.findByText(/MLD-NOVO — Dourado/)).toBeInTheDocument();

    resolverPedidoAntigo({
      data: {
        possui_insumos_estoque: true,
        molduras: [
          {
            moldura_id: 88,
            codigo: 'MLD-VELHO',
            cor: 'Prata',
            barras_sugeridas: 1,
            estoque_atual_barras: 2,
            saldo_projetado: 1,
            em_ruptura: false,
          },
        ],
        vidros: [],
        fundos: [],
        materiais_para_compra: [],
      },
    });

    await waitFor(() => {
      expect(screen.queryByText(/MLD-VELHO — Prata/)).not.toBeInTheDocument();
      expect(screen.getByText(/MLD-NOVO — Dourado/)).toBeInTheDocument();
    });
  });
});
