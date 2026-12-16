import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PainelResultadoCalculo from '../components/calculadora/PainelResultadoCalculo';

/**
 * Monta um payload simulado do resultado de cálculo para validar regras visuais da ADR-013 (#44).
 *
 * @param {{
 *   possuiPaspatour?: boolean,
 *   tamanhoPaspatour?: number,
 *   possuiVidro?: boolean,
 *   possuiFundo?: boolean,
 *   vidroLargura?: number,
 *   vidroAltura?: number,
 *   areaReal?: number,
 *   areaCobrada?: number
 * }} [opcoes] Opções de materiais e áreas.
 * @returns {object} Objeto resultado compatível com PainelResultadoCalculo.
 */
function criarResultadoMock(opcoes = {}) {
  const {
    possuiPaspatour = false,
    tamanhoPaspatour = 0,
    possuiVidro = false,
    possuiFundo = false,
    vidroLargura = 50,
    vidroAltura = 70,
    areaReal = 0.35,
    areaCobrada = 0.35,
  } = opcoes;

  return {
    total_sugerido: 120,
    valor_sugerido_unitario: 120,
    dimensoes: {
      obra: { largura: 50, altura: 70 },
      vidro: { largura: vidroLargura, altura: vidroAltura },
      molduras: [
        {
          codigo: 'M5CM',
          largura: 60,
          altura: 80,
          perimetro_seco_m: '2.4000',
          metragem_comercial_m: '2.4000',
          metragem_consumo_m: '2.8000',
          metragem_total_m: '2.8000',
          barras_sugeridas: 2,
        },
      ],
      quadro_final: { largura: 60, altura: 80 },
      possui_paspatour: possuiPaspatour,
      tamanho_paspatour_cm: tamanhoPaspatour,
      possui_vidro: possuiVidro,
      possui_fundo: possuiFundo,
    },
    areas: {
      area_real_m2: areaReal,
      area_cobrada_vidro_m2: areaCobrada,
      area_minima_vidro_m2: possuiVidro ? 0.25 : 0,
      area_fundo_m2: possuiFundo ? areaReal : 0,
    },
    custos: [{ nome: 'Moldura M5CM', medida: '2.4000', unidade: 'm', subtotal: 120 }],
  };
}

describe('PainelResultadoCalculo — Ocultação de Vidro/Fundo/Paspatour e 45° 1× (#44)', () => {
  it('oculta Vidro/Fundo, Paspatour e área mínima quando quadro não possui vidro, fundo nem paspatour', () => {
    render(
      <PainelResultadoCalculo
        resultado={criarResultadoMock({
          possuiPaspatour: false,
          possuiVidro: false,
          possuiFundo: false,
          areaReal: 0.12,
          areaCobrada: 0.25,
        })}
        quantidade={1}
        onLimpar={vi.fn()}
      />,
    );

    expect(screen.getByText('Obra:')).toBeInTheDocument();
    expect(screen.getByText('Quadro Final:')).toBeInTheDocument();
    expect(screen.queryByText(/Vidro \/ Fundo:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Vidro:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Fundo:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Paspatour/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Área mínima cobrada/i)).not.toBeInTheDocument();
    expect(screen.getByText(/orç\. 2,40 m · cons\. 2,80 m \(2 bar\.\)/i)).toBeInTheDocument();
  });

  it('exibe Paspatour sem linha de Vidro / Fundo quando há apenas paspatour', () => {
    render(
      <PainelResultadoCalculo
        resultado={criarResultadoMock({
          possuiPaspatour: true,
          tamanhoPaspatour: 5,
          possuiVidro: false,
          possuiFundo: false,
          vidroLargura: 60,
          vidroAltura: 80,
          areaReal: 0.48,
        })}
        quantidade={1}
        onLimpar={vi.fn()}
      />,
    );

    expect(screen.getByText('Paspatour (5 cm):')).toBeInTheDocument();
    expect(screen.queryByText(/Vidro/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Fundo/i)).not.toBeInTheDocument();
  });

  it('exibe apenas Vidro e Área mínima cobrada quando possui vidro pequeno sem fundo', () => {
    render(
      <PainelResultadoCalculo
        resultado={criarResultadoMock({
          possuiVidro: true,
          possuiFundo: false,
          areaReal: 0.12,
          areaCobrada: 0.25,
        })}
        quantidade={1}
        onLimpar={vi.fn()}
      />,
    );

    expect(screen.getByText('Vidro:')).toBeInTheDocument();
    expect(screen.getByText('Área mínima cobrada (vidro):')).toBeInTheDocument();
    expect(screen.queryByText(/Vidro \/ Fundo:/i)).not.toBeInTheDocument();
  });

  it('exibe apenas Fundo e oculta Área mínima quando possui só fundo sem vidro', () => {
    render(
      <PainelResultadoCalculo
        resultado={criarResultadoMock({
          possuiVidro: false,
          possuiFundo: true,
          areaReal: 0.12,
          areaCobrada: 0.12,
        })}
        quantidade={1}
        onLimpar={vi.fn()}
      />,
    );

    expect(screen.getByText('Fundo:')).toBeInTheDocument();
    expect(screen.queryByText(/Vidro \/ Fundo:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Área mínima cobrada/i)).not.toBeInTheDocument();
  });

  it('exibe Vidro / Fundo juntos quando ambos estão selecionados', () => {
    render(
      <PainelResultadoCalculo
        resultado={criarResultadoMock({
          possuiVidro: true,
          possuiFundo: true,
        })}
        quantidade={1}
        onLimpar={vi.fn()}
      />,
    );

    expect(screen.getByText('Vidro / Fundo:')).toBeInTheDocument();
  });
});
