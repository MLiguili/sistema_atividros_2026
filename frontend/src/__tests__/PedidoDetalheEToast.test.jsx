import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ProvedorToast, useToast } from '../context/ContextoToast';
import ToastRegion from '../components/ui/ToastRegion';
import PedidoDetalhe from '../components/pedidos/PedidoDetalhe';
import PedidoCard from '../components/pedidos/PedidoCard';
import PedidoLista from '../components/pedidos/PedidoLista';

const DisparadorToast = () => {
  const { notificar } = useToast();
  return (
    <button type="button" onClick={() => notificar('Pedido confirmado!')}>
      Disparar Toast
    </button>
  );
};

describe('PedidoDetalhe, ToastRegion top-layer (#20) e Nome Completo (#23 item 4)', () => {
  it('exibe nome + sobrenome do cliente com fallback seguro em PedidoDetalhe, PedidoCard e PedidoLista', () => {
    const pedidoCompleto = {
      id: 1,
      cliente_id: 10,
      numero_pedido: '202600001',
      status_geral: 'rascunho',
      status_producao: 'pendente',
      status_financeiro: 'sem_pagamento',
      valor_total: 150,
      saldo_devedor: 150,
      valor_pago: 0,
      criado_em: '2026-12-01T10:00:00Z',
      prazo_entrega: '2026-12-10',
      cliente: { nome: 'Marina', sobrenome: 'Liguili', telefone: '11999998888' },
      itens: [],
      pagamentos: [],
      eventos: [],
    };
    const pedidoSemSobrenome = {
      ...pedidoCompleto,
      id: 2,
      numero_pedido: '202600002',
      cliente_id: 11,
      cliente: { nome: 'Galeria', sobrenome: '' },
    };

    render(
      <>
        <PedidoDetalhe
          open
          onClose={vi.fn()}
          pedido={pedidoCompleto}
          onEditarRascunho={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAbrirPagamento={vi.fn()}
          onMudarStatus={vi.fn()}
          onBaixarPdf={vi.fn()}
          onExcluirPedido={vi.fn()}
        />
        <PedidoCard
          pedido={pedidoCompleto}
          onAbrirDetalhe={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAvancarProducao={vi.fn()}
          onMarcarEntregue={vi.fn()}
        />
        <PedidoLista
          pedidos={[pedidoCompleto, pedidoSemSobrenome]}
          filtroGeral=""
          onChangeFiltroGeral={vi.fn()}
          onAbrirDetalhe={vi.fn()}
          onEditarRascunho={vi.fn()}
          onBaixarPdf={vi.fn()}
        />
      </>,
    );

    expect(screen.getAllByText('Marina Liguili')).toHaveLength(3);
    expect(screen.getByText('Galeria')).toBeInTheDocument();
  });

  it('ativa estado loading (aria-busy e disabled) em Confirmar Pedido durante transição assíncrona', async () => {
    const user = userEvent.setup();
    let resolverStatus;
    const onMudarStatus = vi.fn(
      () =>
        new Promise((resolve) => {
          resolverStatus = resolve;
        }),
    );

    const pedido = {
      id: 5,
      cliente_id: 2,
      numero_pedido: '202600005',
      status_geral: 'rascunho',
      status_producao: 'pendente',
      status_financeiro: 'sem_pagamento',
      valor_total: 200,
      saldo_devedor: 200,
      valor_pago: 0,
      criado_em: '2026-12-01T10:00:00Z',
      cliente: { nome: 'João', sobrenome: 'Silva' },
      itens: [],
      pagamentos: [],
      eventos: [],
    };

    render(
      <PedidoDetalhe
        open
        onClose={vi.fn()}
        pedido={pedido}
        onEditarRascunho={vi.fn()}
        onAbrirBaixa={vi.fn()}
        onAbrirPagamento={vi.fn()}
        onMudarStatus={onMudarStatus}
        onBaixarPdf={vi.fn()}
        onExcluirPedido={vi.fn()}
      />,
    );

    const btnConfirmar = screen.getByRole('button', { name: /confirmar pedido/i });
    await user.click(btnConfirmar);

    expect(btnConfirmar).toBeDisabled();
    expect(btnConfirmar).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      resolverStatus();
    });

    await waitFor(() => {
      expect(btnConfirmar).not.toBeDisabled();
      expect(btnConfirmar).not.toHaveAttribute('aria-busy', 'true');
    });
  });

  it('promove ToastRegion na top-layer via Popover API ao notificar e ao abrir <dialog>', async () => {
    const user = userEvent.setup();
    const showPopoverSpy = vi.fn();
    const hidePopoverSpy = vi.fn();

    const originalShow = HTMLElement.prototype.showPopover;
    const originalHide = HTMLElement.prototype.hidePopover;
    const originalMatches = HTMLElement.prototype.matches;

    let popoverAberto = false;
    HTMLElement.prototype.showPopover = function showPopover() {
      popoverAberto = true;
      showPopoverSpy();
    };
    HTMLElement.prototype.hidePopover = function hidePopover() {
      popoverAberto = false;
      hidePopoverSpy();
    };
    HTMLElement.prototype.matches = function matches(seletor) {
      if (seletor === ':popover-open') return popoverAberto;
      return originalMatches ? originalMatches.call(this, seletor) : false;
    };

    try {
      const { container } = render(
        <ProvedorToast>
          <DisparadorToast />
          <ToastRegion />
        </ProvedorToast>,
      );

      const region = container.querySelector('.at-toast-region');
      expect(region).toHaveAttribute('popover', 'manual');

      await user.click(screen.getByRole('button', { name: /disparar toast/i }));
      expect(screen.getByText('Pedido confirmado!')).toBeInTheDocument();
      expect(showPopoverSpy).toHaveBeenCalledTimes(1);

      act(() => {
        window.dispatchEvent(new CustomEvent('atividros:dialog-aberto'));
      });
      expect(hidePopoverSpy).toHaveBeenCalledTimes(1);
      expect(showPopoverSpy).toHaveBeenCalledTimes(2);

      await user.click(screen.getByRole('button', { name: /dispensar notificação/i, hidden: true }));
      expect(hidePopoverSpy).toHaveBeenCalledTimes(2);
    } finally {
      HTMLElement.prototype.showPopover = originalShow;
      HTMLElement.prototype.hidePopover = originalHide;
      HTMLElement.prototype.matches = originalMatches;
    }
  });
});
