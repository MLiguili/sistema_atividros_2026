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

  it('exibe e edita tempo estimado de produção em pedido confirmado no PedidoDetalhe e oculta edição em entregue (#46)', async () => {
    const user = userEvent.setup();
    const onAtualizarTempoProducao = vi.fn().mockResolvedValue({});

    const { rerender } = render(
      <ProvedorToast>
        <PedidoDetalhe
          open
          onClose={vi.fn()}
          pedido={{
            id: 50,
            cliente_id: 1,
            numero_pedido: '202600050',
            status_geral: 'confirmado',
            status_producao: 'pendente',
            status_financeiro: 'sem_pagamento',
            prazo_entrega: '2026-12-21',
            tempo_estimado_producao_dias: 3,
            data_entrada_fila_prevista: '2026-12-16',
            valor_total: 200,
            saldo_devedor: 200,
            valor_pago: 0,
            criado_em: '2026-12-10T10:00:00Z',
            cliente: { nome: 'Laura', sobrenome: 'Tempo' },
            itens: [],
            pagamentos: [],
            eventos: [],
          }}
          onEditarRascunho={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAbrirPagamento={vi.fn()}
          onMudarStatus={vi.fn()}
          onBaixarPdf={vi.fn()}
          onExcluirPedido={vi.fn()}
          onAtualizarTempoProducao={onAtualizarTempoProducao}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    expect(screen.getByText(/Produção est\.: 3 dias úteis/i)).toBeInTheDocument();
    expect(screen.getByText(/Entrada na fila: 16\/12\/2026/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /ajustar prazos/i }));
    const inputTempo = screen.getByLabelText('Tempo estimado de produção (dias úteis)');
    await user.clear(inputTempo);
    await user.type(inputTempo, '5');
    expect(screen.getByText(/Nova entrada prevista: 14\/12\/2026/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onAtualizarTempoProducao).toHaveBeenCalledWith(expect.objectContaining({ id: 50 }), 5));

    rerender(
      <ProvedorToast>
        <PedidoDetalhe
          open
          onClose={vi.fn()}
          pedido={{
            id: 50,
            cliente_id: 1,
            numero_pedido: '202600050',
            status_geral: 'entregue',
            status_producao: 'pronto_entrega',
            status_financeiro: 'pago_total',
            prazo_entrega: '2026-12-21',
            tempo_estimado_producao_dias: 5,
            data_entrada_fila_prevista: '2026-12-14',
            valor_total: 200,
            saldo_devedor: 0,
            valor_pago: 200,
            criado_em: '2026-12-10T10:00:00Z',
            cliente: { nome: 'Laura', sobrenome: 'Tempo' },
            itens: [],
            pagamentos: [],
            eventos: [],
          }}
          onEditarRascunho={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAbrirPagamento={vi.fn()}
          onMudarStatus={vi.fn()}
          onBaixarPdf={vi.fn()}
          onExcluirPedido={vi.fn()}
          onAtualizarTempoProducao={onAtualizarTempoProducao}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    expect(screen.queryByRole('button', { name: /ajustar prazos/i })).not.toBeInTheDocument();
  });

  it('permite ajustar prazo fixo, dias úteis, validade em rascunho e tempo estimado via onAtualizarPrazos', async () => {
    const user = userEvent.setup();
    const onAtualizarPrazos = vi.fn().mockResolvedValue({});

    render(
      <ProvedorToast>
        <PedidoDetalhe
          open
          onClose={vi.fn()}
          pedido={{
            id: 55,
            cliente_id: 1,
            numero_pedido: '202600055',
            status_geral: 'rascunho',
            status_producao: 'pendente',
            status_financeiro: 'sem_pagamento',
            data_validade_orcamento: '2026-12-23',
            prazo_entrega: null,
            tempo_estimado_producao_dias: 3,
            valor_total: 100,
            saldo_devedor: 100,
            valor_pago: 0,
            criado_em: '2026-12-10T10:00:00Z',
            cliente: { nome: 'Carlos', sobrenome: 'Prazo' },
            itens: [],
            pagamentos: [],
            eventos: [],
          }}
          onEditarRascunho={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAbrirPagamento={vi.fn()}
          onMudarStatus={vi.fn()}
          onBaixarPdf={vi.fn()}
          onExcluirPedido={vi.fn()}
          onAtualizarPrazos={onAtualizarPrazos}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    await user.click(screen.getByRole('button', { name: /ajustar prazos/i }));
    await user.type(screen.getByLabelText('Prazo de entrega (data)'), '2026-12-30');
    const inputValidade = screen.getByLabelText('Validade do orçamento');
    await user.clear(inputValidade);
    await user.type(inputValidade, '2026-12-28');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(onAtualizarPrazos).toHaveBeenCalledWith(
        expect.objectContaining({ id: 55 }),
        {
          prazo_entrega: '2026-12-30',
          data_validade_orcamento: '2026-12-28',
          tempo_estimado_producao_dias: 3,
        },
      ),
    );
  });

  it('exibe Plano de Corte Consolidado do Pedido apenas quando planos_corte_molduras está presente e oculta em pedido histórico (#47)', () => {
    const basePedido = {
      id: 91,
      cliente_id: 1,
      numero_pedido: '202600091',
      status_geral: 'confirmado',
      status_producao: 'pendente',
      status_financeiro: 'sem_pagamento',
      valor_total: 200,
      saldo_devedor: 200,
      valor_pago: 0,
      criado_em: '2026-12-10T10:00:00Z',
      cliente: { nome: 'Marina', sobrenome: 'Corte' },
      itens: [],
      pagamentos: [],
      eventos: [],
    };

    const { rerender } = render(
      <ProvedorToast>
        <PedidoDetalhe
          open
          onClose={vi.fn()}
          pedido={{ ...basePedido, planos_corte_molduras: [] }}
          onEditarRascunho={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAbrirPagamento={vi.fn()}
          onMudarStatus={vi.fn()}
          onBaixarPdf={vi.fn()}
          onExcluirPedido={vi.fn()}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    expect(screen.queryByText('Plano de Corte Consolidado do Pedido')).not.toBeInTheDocument();

    rerender(
      <ProvedorToast>
        <PedidoDetalhe
          open
          onClose={vi.fn()}
          pedido={{
            ...basePedido,
            planos_corte_molduras: [
              {
                moldura_id: 5,
                codigo: 'MLD-CONS-01',
                cor: 'Preta',
                tamanho_barra_cm: '270.00',
                largura_barra_cm: '5.00',
                serra_kerf_cm: '0.05',
                folga_encaixe_cm: '0.05',
                limiar_ponta_aproveitavel_cm: '30.00',
                barras_necessarias: 3,
                cortes_serra_total: 16,
                metragem_consumo_fisico_m: '5.6120',
                metragem_cobrada_total_m: '6.0015',
                aproveitamento_percentual: '69.19',
                barras: [
                  {
                    indice_barra: 1,
                    tamanho_barra_cm: '270.00',
                    pernas: [{ etiqueta: 'Item 1 · Altura', lado_interno_cm: '70.00', comprimento_cm: '80.05' }],
                    cortes_serra: 2,
                    consumo_pernas_cm: '80.05',
                    consumo_serra_cm: '0.10',
                    consumo_total_cm: '80.15',
                    sobra_cm: '189.85',
                    ponta_nao_aproveitavel: false,
                    ponta_perdida_cm: '0.00',
                    retalho_aproveitavel_cm: '189.85',
                    metragem_cobrada_cm: '80.15',
                  },
                ],
              },
            ],
          }}
          onEditarRascunho={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAbrirPagamento={vi.fn()}
          onMudarStatus={vi.fn()}
          onBaixarPdf={vi.fn()}
          onExcluirPedido={vi.fn()}
        />
        <ToastRegion />
      </ProvedorToast>,
    );

    expect(screen.getByText('Plano de Corte Consolidado do Pedido')).toBeInTheDocument();
    expect(screen.getByText('MLD-CONS-01')).toBeInTheDocument();
    expect(screen.getByText(/Retalho útil: 189,85 cm/i)).toBeInTheDocument();
  });
});
