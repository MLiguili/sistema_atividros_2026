import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import { limparCacheBaseOperacao } from '../services/baseOperacaoPedidosCache';
import { RotaInicial } from '../App';
import Layout from '../components/Layout';
import StatusBadge from '../components/ui/StatusBadge';
import FaixaRascunhosKanban from '../components/pedidos/FaixaRascunhosKanban';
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

vi.mock('../context/ContextoAutenticacao', () => ({
  useAutenticacao: () => ({
    usuario: { nome_usuario: 'admin', nome_completo: 'Administrador' },
    carregando: false,
    logout: vi.fn(),
  }),
}));

const RotaAtual = () => {
  const { pathname } = useLocation();
  return <div data-testid="rota-atual">{pathname}</div>;
};

describe('Onda 2 — Rotas Mobile (#22), Fluxo Rascunho (#21), Copy (#24) e Botão Verde (#23)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    limparCacheBaseOperacao();
  });

  it('redireciona "/" para "/calculadora" no mobile sem loop ao acessar "/dashboard" e preserva "/" no desktop (#22)', () => {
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

      const { unmount } = render(
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<RotaInicial />} />
            <Route path="/calculadora" element={<RotaAtual />} />
          </Routes>
        </MemoryRouter>,
      );

      expect(screen.getByTestId('rota-atual')).toHaveTextContent('/calculadora');
      unmount();

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Layout>
            <RotaAtual />
          </Layout>
        </MemoryRouter>,
      );

      expect(screen.getByTestId('rota-atual')).toHaveTextContent('/dashboard');
      const linkPainel = screen.getByRole('link', { name: /painel geral/i });
      expect(linkPainel).toHaveAttribute('href', '/dashboard');
      expect(screen.getByRole('button', { name: /fechar menu/i })).toBeInTheDocument();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('mantém "/" no Painel Geral quando em desktop (#22)', async () => {
    const originalMatchMedia = window.matchMedia;
    api.get.mockResolvedValue({
      data: {
        receita_confirmada: 0,
        total_a_receber: 0,
        pedidos_ativos: 0,
        orcamentos_abertos: 0,
        pedidos_prazo_vencido: 0,
        pedidos_vencendo_hoje: 0,
        pedidos_hoje: 0,
        alertas_estoque: { molduras_criticas: [], vidros_criticos: [], fundos_criticos: [] },
      },
    });

    try {
      window.matchMedia = vi.fn().mockImplementation((query) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }));

      render(
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<RotaInicial />} />
          </Routes>
        </MemoryRouter>,
      );

      expect(await screen.findByRole('heading', { name: /painel geral/i })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /painel geral/i })).toHaveClass('active');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('exibe rótulo canônico "A Iniciar" em StatusBadge para status_producao="pendente" (#24)', () => {
    render(<StatusBadge eixo="producao" status="pendente" />);
    expect(screen.getByText('A Iniciar')).toBeInTheDocument();
  });

  it('renderiza FaixaRascunhosKanban com contagem e aciona salto para rascunhos (#21)', async () => {
    const user = userEvent.setup();
    const onVerRascunhos = vi.fn();

    render(<FaixaRascunhosKanban quantidade={2} onVerRascunhos={onVerRascunhos} />);
    expect(screen.getByText(/2 orçamentos em rascunho aguardando confirmação/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /ver rascunhos/i }));
    expect(onVerRascunhos).toHaveBeenCalledTimes(1);
  });

  it('abre PedidoDetalhe automaticamente após criar orçamento em rascunho e destaca Confirmar Pedido verde (#21, #23 item 3)', async () => {
    const user = userEvent.setup();
    const itemCalc = {
      tipo_item: 'servico_livre',
      descricao: 'Moldura Especial',
      quantidade: 1,
      valor_sugerido: 180,
      preco_unitario: 180,
      molduras: [],
    };
    const pedidoCriado = {
      id: 99,
      cliente_id: 1,
      numero_pedido: '202600099',
      status_geral: 'rascunho',
      status_producao: 'pendente',
      status_financeiro: 'sem_pagamento',
      valor_total: 180,
      valor_pago: 0,
      saldo_devedor: 180,
      criado_em: '2026-12-14T10:00:00Z',
      cliente: { id: 1, nome: 'Marina', sobrenome: 'Liguili', telefone: '11999990000' },
      itens: [{ id: 1, ...itemCalc, subtotal: 180, molduras: [] }],
      pagamentos: [],
      eventos: [],
    };

    api.get.mockImplementation((url) => {
      if (url === '/clientes/') {
        return Promise.resolve({ data: [{ id: 1, nome: 'Marina', sobrenome: 'Liguili', telefone: '11999990000' }] });
      }
      return Promise.resolve({ data: [] });
    });
    api.post.mockResolvedValueOnce({ data: pedidoCriado });

    render(
      <MemoryRouter initialEntries={[{ pathname: '/pedidos', state: { itemCalculadora: itemCalc } }]}>
        <Pedidos />
      </MemoryRouter>,
    );

    const dialogNovo = await screen.findByRole('dialog', { name: /novo orçamento \/ pedido/i });
    await waitFor(() => {
      expect(dialogNovo.querySelector('#ped-cliente')).toHaveValue('1');
    });

    await user.click(screen.getByRole('button', { name: /criar orçamento \(rascunho\)/i }));

    const dialogDetalhe = await screen.findByRole('dialog', { name: /pedido 202600099/i });
    expect(dialogDetalhe).toBeInTheDocument();
    expect(screen.getByText(/salvo como rascunho/i)).toBeInTheDocument();

    const btnConfirmar = screen.getByRole('button', { name: /confirmar pedido/i });
    expect(btnConfirmar).toHaveClass('at-btn--success');

    await user.click(screen.getByRole('button', { name: /fechar janela/i }));
    expect(screen.getByText(/1 orçamento em rascunho aguardando confirmação/i)).toBeInTheDocument();
  });
});
