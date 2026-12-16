import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import PlanoCorteVisual from '../components/pedidos/PlanoCorteVisual';

/**
 * Monta fixture determinística de PlanoCorteMoldura para testes visuais do otimizador 1D (#47).
 *
 * @param {object} [overrides] Sobrescritas parciais do plano.
 * @returns {object} Objeto PlanoCorteMoldura simulado.
 */
function criarPlanoMock(overrides = {}) {
  return {
    moldura_id: 12,
    codigo: 'MLD-DOURADA-4CM',
    cor: 'Dourada',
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
        pernas: [
          { etiqueta: 'Item 1 · Altura', lado_interno_cm: '70.00', comprimento_cm: '80.05' },
          { etiqueta: 'Item 1 · Altura', lado_interno_cm: '70.00', comprimento_cm: '80.05' },
          { etiqueta: 'Item 1 · Largura', lado_interno_cm: '50.00', comprimento_cm: '60.05' },
        ],
        cortes_serra: 6,
        consumo_pernas_cm: '220.15',
        consumo_serra_cm: '0.30',
        consumo_total_cm: '220.45',
        sobra_cm: '49.55',
        ponta_nao_aproveitavel: false,
        ponta_perdida_cm: '0.00',
        retalho_aproveitavel_cm: '49.55',
        metragem_cobrada_cm: '220.45',
      },
      {
        indice_barra: 2,
        tamanho_barra_cm: '270.00',
        pernas: [
          { etiqueta: 'Item 2 · Curta', lado_interno_cm: '10.00', comprimento_cm: '20.00' },
          { etiqueta: 'Item 2 · Alta', lado_interno_cm: '200.00', comprimento_cm: '220.35' },
        ],
        cortes_serra: 4,
        consumo_pernas_cm: '240.35',
        consumo_serra_cm: '0.20',
        consumo_total_cm: '240.55',
        sobra_cm: '29.45',
        ponta_nao_aproveitavel: true,
        ponta_perdida_cm: '29.45',
        retalho_aproveitavel_cm: '0.00',
        metragem_cobrada_cm: '270.00',
      },
      {
        indice_barra: 3,
        tamanho_barra_cm: '270.00',
        pernas: [
          { etiqueta: 'Item 3 · Exata', lado_interno_cm: '259.90', comprimento_cm: '269.90' },
        ],
        cortes_serra: 2,
        consumo_pernas_cm: '269.90',
        consumo_serra_cm: '0.10',
        consumo_total_cm: '270.00',
        sobra_cm: '0.00',
        ponta_nao_aproveitavel: false,
        ponta_perdida_cm: '0.00',
        retalho_aproveitavel_cm: '0.00',
        metragem_cobrada_cm: '270.00',
      },
    ],
    ...overrides,
  };
}

describe('PlanoCorteVisual — Otimizador de Corte 1D (#47)', () => {
  it('renderiza KPIs, retalho útil vs perda vs aproveitamento total, cortes agrupados e ocultação de rótulo estreito (<12%)', () => {
    render(<PlanoCorteVisual plano={criarPlanoMock()} modo="calculadora" />);

    expect(screen.getByText(/3 bar\. \(270,00 cm\)/i)).toBeInTheDocument();
    expect(screen.getByText('69,19%')).toBeInTheDocument();
    expect(screen.getByText('5,612 m')).toBeInTheDocument();
    expect(screen.getByText('6,0015 m')).toBeInTheDocument();

    expect(screen.getByText(/Retalho útil: 49,55 cm \(não cobrado\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Perda: 29,45 cm \(< 30,00 cm · cobrada\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Aproveitamento total \(0,00 cm\)/i)).toBeInTheDocument();
    expect(screen.getByText(/2× 80,05 cm · 1× 60,05 cm/i)).toBeInTheDocument();

    // Perna de 20,00 cm em barra de 270 cm (7.41% < 12%) oculta texto interno mas preserva title
    const segmentoEstreito = screen.getByTitle('Item 2 · Curta: 20,00 cm');
    expect(segmentoEstreito).toHaveTextContent('');
  });

  it('exibe alerta de divergência manual na oficina quando barras ajustadas diferem do sugerido', () => {
    render(
      <PlanoCorteVisual plano={criarPlanoMock()} modo="oficina" barrasAjustadasManual={2} />,
    );

    expect(screen.getByText(/Baixa manual ajustada para/i)).toBeInTheDocument();
    expect(screen.getByText(/plano calculado sugere/i)).toBeInTheDocument();
    expect(screen.queryByText('Metragem cobrada')).not.toBeInTheDocument();
  });
});
