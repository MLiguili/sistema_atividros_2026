import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import KanbanBoard, { COLUNAS_KANBAN, RAIAS_FINANCEIRAS } from '../components/pedidos/KanbanBoard';

describe('KanbanBoard — 6 Colunas e 3 Raias Financeiras (#36)', () => {
  it('renderiza exatamente 6 colunas operacionais sem coluna Entregue e exibe apenas confirmados', async () => {
    const user = userEvent.setup();
    expect(COLUNAS_KANBAN.map((c) => c.key)).toEqual([
      'pendente',
      'aguardando_material',
      'na_fila',
      'em_producao',
      'embalando',
      'pronto_entrega',
    ]);
    expect(RAIAS_FINANCEIRAS.map((r) => r.key)).toEqual([
      'sem_pagamento',
      'pagamento_parcial',
      'pago_total',
    ]);

    const pedidos = [
      {
        id: 1,
        numero_pedido: 'PED-CONFIRMADO',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'sem_pagamento',
        valor_total: 250,
        saldo_devedor: 250,
        cliente: { nome: 'Maria', sobrenome: 'Silva' },
      },
      {
        id: 2,
        numero_pedido: 'PED-RASCUNHO',
        status_geral: 'rascunho',
        status_producao: 'pendente',
        status_financeiro: 'sem_pagamento',
        valor_total: 100,
        saldo_devedor: 100,
        cliente: { nome: 'João' },
      },
      {
        id: 3,
        numero_pedido: 'PED-ENTREGUE',
        status_geral: 'entregue',
        status_producao: 'pronto_entrega',
        status_financeiro: 'pago_total',
        valor_total: 400,
        saldo_devedor: 0,
        cliente: { nome: 'Carlos' },
      },
    ];

    render(
      <KanbanBoard
        pedidos={pedidos}
        onAbrirDetalhe={vi.fn()}
        onAbrirBaixa={vi.fn()}
        onAvancarProducao={vi.fn()}
        onMarcarEntregue={vi.fn()}
      />,
    );

    expect(screen.getByText('PED-CONFIRMADO')).toBeInTheDocument();
    expect(screen.queryByText('PED-RASCUNHO')).not.toBeInTheDocument();
    expect(screen.queryByText('PED-ENTREGUE')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /Coluna Entregue/i })).not.toBeInTheDocument();

    const tabNaFila = screen.getByRole('tab', { name: /Na Fila \(1\)/i });
    await user.click(tabNaFila);
    expect(tabNaFila).toHaveAttribute('aria-selected', 'true');

    expect(COLUNAS_KANBAN[0].label).toBe('A Iniciar');
    expect(screen.getByRole('region', { name: /Coluna A Iniciar/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /A Iniciar \(0\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /A Iniciar\s*0/i })).toBeInTheDocument();

    // Raias vazias permanecem colapsadas no desktop sem grade de células mortas
    const raiaParcial = screen.getByRole('region', { name: /Raia Pgto\. Parcial/i });
    expect(raiaParcial).toHaveAttribute('data-desktop-expanded', 'false');
    expect(within(raiaParcial).getByText(/nenhum pedido confirmado nesta faixa/i)).toBeInTheDocument();
    expect(within(raiaParcial).queryByText(/sem pedidos nesta etapa/i)).not.toBeInTheDocument();
  });

  it('distribui nas 3 raias, prioriza estornado no topo com badge e preserva Falta R$', () => {
    const pedidos = [
      {
        id: 10,
        numero_pedido: 'PED-SEM-PGTO',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'sem_pagamento',
        prazo_entrega: '2026-12-16',
        valor_total: 200,
        saldo_devedor: 200,
        cliente: { nome: 'Ana', sobrenome: 'Sem' },
      },
      {
        id: 11,
        numero_pedido: 'PED-ESTORNADO',
        status_geral: 'confirmado',
        status_producao: 'na_fila',
        status_financeiro: 'estornado',
        prazo_entrega: '2026-12-28',
        valor_total: 350,
        saldo_devedor: 350,
        cliente: { nome: 'Bia', sobrenome: 'Estorno' },
      },
      {
        id: 12,
        numero_pedido: 'PED-PARCIAL',
        status_geral: 'confirmado',
        status_producao: 'em_producao',
        status_financeiro: 'pagamento_parcial',
        prazo_entrega: '2026-12-20',
        valor_total: 500,
        saldo_devedor: 250,
        cliente: { nome: 'Caio', sobrenome: 'Parcial' },
      },
      {
        id: 13,
        numero_pedido: 'PED-PAGO',
        status_geral: 'confirmado',
        status_producao: 'pronto_entrega',
        status_financeiro: 'pago_total',
        prazo_entrega: '2026-12-21',
        valor_total: 400,
        saldo_devedor: 0,
        cliente: { nome: 'Duda', sobrenome: 'Pago' },
      },
    ];

    render(
      <KanbanBoard
        pedidos={pedidos}
        onAbrirDetalhe={vi.fn()}
        onAbrirBaixa={vi.fn()}
        onAvancarProducao={vi.fn()}
        onMarcarEntregue={vi.fn()}
      />,
    );

    const raiaSem = screen.getByRole('region', { name: /Raia Sem Pagamento/i });
    const raiaParcial = screen.getByRole('region', { name: /Raia Pgto\. Parcial/i });
    const raiaPago = screen.getByRole('region', { name: /Raia Pago Total/i });

    expect(within(raiaSem).getByText('1 estornado')).toBeInTheDocument();
    const cardsSem = within(raiaSem).getAllByRole('article');
    expect(cardsSem.map((el) => el.getAttribute('aria-label'))).toEqual([
      'Pedido PED-ESTORNADO',
      'Pedido PED-SEM-PGTO',
    ]);
    expect(within(cardsSem[0]).getByText('Estornado')).toBeInTheDocument();
    expect(within(cardsSem[1]).queryByText('Sem Pagamento')).not.toBeInTheDocument();
    expect(within(cardsSem[1]).getByText(/Falta R\$\s*200,00/i)).toBeInTheDocument();

    const cardParcial = within(raiaParcial).getByRole('article', { name: 'Pedido PED-PARCIAL' });
    expect(within(cardParcial).queryByText('Pgto. Parcial')).not.toBeInTheDocument();
    expect(within(cardParcial).getByText(/Falta R\$\s*250,00/i)).toBeInTheDocument();

    const cardPago = within(raiaPago).getByRole('article', { name: 'Pedido PED-PAGO' });
    expect(within(cardPago).queryByText('Pago Total')).not.toBeInTheDocument();
  });

  it('recolhe raias vazias por padrão no mobile e permite expandir ao tocar', async () => {
    const user = userEvent.setup();
    const originalMatchMedia = window.matchMedia;

    try {
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: query === '(max-width: 767px)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }));

      render(
        <KanbanBoard
          pedidos={[
            {
              id: 21,
              numero_pedido: 'PED-MOB-1',
              status_geral: 'confirmado',
              status_producao: 'pendente',
              status_financeiro: 'pago_total',
              valor_total: 100,
              saldo_devedor: 0,
              cliente: { nome: 'Marina' },
            },
          ]}
          onAbrirDetalhe={vi.fn()}
          onAbrirBaixa={vi.fn()}
          onAvancarProducao={vi.fn()}
          onMarcarEntregue={vi.fn()}
        />,
      );

      const raiaSem = screen.getByRole('region', { name: /Raia Sem Pagamento/i });
      const raiaPago = screen.getByRole('region', { name: /Raia Pago Total/i });

      expect(raiaSem).toHaveAttribute('data-mobile-expanded', 'false');
      expect(raiaPago).toHaveAttribute('data-mobile-expanded', 'true');

      const toggleSem = within(raiaSem).getByRole('button');
      expect(toggleSem).toHaveAttribute('aria-expanded', 'false');
      expect(toggleSem).not.toBeDisabled();

      await user.click(toggleSem);
      expect(raiaSem).toHaveAttribute('data-mobile-expanded', 'true');
      expect(toggleSem).toHaveAttribute('aria-expanded', 'true');
      expect(within(raiaSem).getAllByText('Sem pedidos nesta etapa.').length).toBeGreaterThanOrEqual(1);
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('destaca com selo Início Automático e classe --auto-fila apenas cards em na_fila movidos automaticamente (#46)', () => {
    render(
      <KanbanBoard
        pedidos={[
          {
            id: 31,
            numero_pedido: 'PED-AUTO-PAGO',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'pago_total',
            movido_automaticamente_fila: true,
            valor_total: 300,
            saldo_devedor: 0,
            cliente: { nome: 'Clara', sobrenome: 'Auto' },
          },
          {
            id: 32,
            numero_pedido: 'PED-EM-PROD',
            status_geral: 'confirmado',
            status_producao: 'em_producao',
            status_financeiro: 'pago_total',
            movido_automaticamente_fila: true,
            valor_total: 300,
            saldo_devedor: 0,
            cliente: { nome: 'Bruno', sobrenome: 'Prod' },
          },
          {
            id: 33,
            numero_pedido: 'PED-MANUAL-FILA',
            status_geral: 'confirmado',
            status_producao: 'na_fila',
            status_financeiro: 'sem_pagamento',
            movido_automaticamente_fila: false,
            valor_total: 250,
            saldo_devedor: 250,
            cliente: { nome: 'Diego', sobrenome: 'Manual' },
          },
        ]}
        onAbrirDetalhe={vi.fn()}
        onAbrirBaixa={vi.fn()}
        onAvancarProducao={vi.fn()}
        onMarcarEntregue={vi.fn()}
      />,
    );

    const cardAuto = screen.getByRole('article', { name: 'Pedido PED-AUTO-PAGO' });
    const cardProd = screen.getByRole('article', { name: 'Pedido PED-EM-PROD' });
    const cardManual = screen.getByRole('article', { name: 'Pedido PED-MANUAL-FILA' });

    expect(cardAuto).toHaveClass('at-pedido-card--auto-fila');
    expect(within(cardAuto).getByText('Início Automático')).toBeInTheDocument();

    expect(cardProd).not.toHaveClass('at-pedido-card--auto-fila');
    expect(within(cardProd).queryByText('Início Automático')).not.toBeInTheDocument();

    expect(cardManual).not.toHaveClass('at-pedido-card--auto-fila');
    expect(within(cardManual).queryByText('Início Automático')).not.toBeInTheDocument();
  });
});
