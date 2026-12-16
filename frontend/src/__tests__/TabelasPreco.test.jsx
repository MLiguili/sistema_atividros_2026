import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import api from '../api/config';
import TabelasPreco from '../pages/TabelasPreco';

vi.mock('../api/config', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('TabelasPreco', () => {
  it('exibe a aba Molduras carregando de /estoque/molduras e permite abrir modal de nova moldura', async () => {
    const user = userEvent.setup();

    api.get.mockResolvedValueOnce({
      data: [{ id: 1, tipo: 'incolor', descricao: 'Comum', preco_por_m2: 120, area_minima_m2: 0.25 }],
    });
    api.get.mockResolvedValueOnce({
      data: [
        {
          id: 9,
          codigo: 'MLD-TEST-01',
          cor: 'Preta',
          marca: 'Moldurarte',
          largura_barra: 3.0,
          tamanho_barra: 2.75,
          preco_custo: 30,
          preco_venda: 85,
        },
      ],
    });

    render(<TabelasPreco />);
    expect(await screen.findByText('Comum')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /molduras/i }));
    expect(await screen.findByText('MLD-TEST-01')).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/estoque/molduras');

    await user.click(screen.getByRole('button', { name: /nova moldura/i }));
    expect(screen.getByLabelText(/preço de venda \(R\$\/m\)/i)).toBeInTheDocument();
  });

  it('usa nomenclatura Novo Material em Vidros, Fundos e Paspatour (#24)', async () => {
    const user = userEvent.setup();

    api.get.mockResolvedValueOnce({ data: [] });

    render(<TabelasPreco />);
    expect(await screen.findByText(/nenhum material cadastrado/i)).toBeInTheDocument();

    const btnNovoMaterial = screen.getByRole('button', { name: /novo material/i });
    await user.click(btnNovoMaterial);

    expect(screen.getByRole('dialog', { name: /novo material/i })).toBeInTheDocument();
  });

  it('ignora resposta obsoleta ao alternar rapidamente de aba para Fundos (#50)', async () => {
    const user = userEvent.setup();
    let resolverVidro;
    let resolverFundo;

    api.get.mockImplementation((url) => {
      if (url === '/calculadora/tabela-vidro') {
        return new Promise((resolve) => {
          resolverVidro = resolve;
        });
      }
      if (url === '/calculadora/tabela-fundo') {
        return new Promise((resolve) => {
          resolverFundo = resolve;
        });
      }
      return Promise.resolve({ data: [] });
    });

    render(<TabelasPreco />);

    // Troca imediatamente para a aba Fundos antes da resposta inicial de Vidros chegar
    await user.click(screen.getByRole('tab', { name: /fundos/i }));

    resolverFundo({
      data: [{ id: 2, tipo: 'MDF 3mm Fundo', preco_por_m2: 45, descricao: 'MDF fundo atual' }],
    });
    expect(await screen.findByText('MDF fundo atual')).toBeInTheDocument();

    // Resposta atrasada de Vidros resolve depois, mas não pode sobrescrever a aba Fundos
    resolverVidro({
      data: [{ id: 1, tipo: 'incolor', descricao: 'Vidro atrasado obsoleto', preco_por_m2: 120, area_minima_m2: 0.25 }],
    });

    await screen.findByText('MDF fundo atual');
    expect(screen.queryByText('Vidro atrasado obsoleto')).not.toBeInTheDocument();
  });
});
