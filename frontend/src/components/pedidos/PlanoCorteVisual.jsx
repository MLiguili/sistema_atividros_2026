import React from 'react';
import { AlertTriangle, CheckCircle2, Scissors } from 'lucide-react';
import Callout from '../ui/Callout';
import { formatarMetragem } from '../../utils/formatadores';

/**
 * Formata um comprimento em centímetros no padrão decimal pt-BR com duas casas.
 *
 * @param {number | string} valor Comprimento em centímetros.
 * @returns {string} Valor formatado (ex.: 80,05).
 */
function formatarCm(valor) {
  const num = Number(valor || 0);
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Formata um percentual de aproveitamento no padrão pt-BR com duas casas.
 *
 * @param {number | string} valor Percentual numérico.
 * @returns {string} Percentual formatado (ex.: 69,19).
 */
function formatarPercentual(valor) {
  const num = Number(valor || 0);
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Agrupa pernas idênticas de uma barra pelo comprimento para leitura rápida na bancada.
 *
 * @param {Array<object>} pernas Lista de pernas encaixadas na barra.
 * @returns {string} Resumo agrupado (ex.: 2× 80,05 cm · 1× 60,05 cm).
 */
function resumirPernasAgrupadas(pernas) {
  const grupos = [];
  const indicePorComp = new Map();
  (pernas || []).forEach((perna) => {
    const chave = formatarCm(perna.comprimento_cm);
    if (indicePorComp.has(chave)) {
      grupos[indicePorComp.get(chave)].qtd += 1;
    } else {
      indicePorComp.set(chave, grupos.length);
      grupos.push({ chave, qtd: 1 });
    }
  });
  return grupos.map((g) => `${g.qtd}× ${g.chave} cm`).join(' · ');
}

/**
 * Diagrama visual 1D do plano de corte de moldura em barras inteiras (ADR-016).
 * Compartilhado entre Calculadora, Detalhe do Pedido e Baixa Assistida.
 *
 * @param {{
 *   plano: object,
 *   modo?: 'calculadora' | 'oficina',
 *   barrasAjustadasManual?: number | null
 * }} props Propriedades do plano de corte visual.
 * @returns {JSX.Element | null} Componente visual do plano de corte.
 */
const PlanoCorteVisual = ({ plano, modo = 'oficina', barrasAjustadasManual = null }) => {
  if (!plano) return null;

  const barras = plano.barras || [];
  const totalBarraCm = Number(plano.tamanho_barra_cm || 0);
  const limiarCm = formatarCm(plano.limiar_ponta_aproveitavel_cm ?? 30);
  const haDivergenciaManual =
    barrasAjustadasManual !== null &&
    barrasAjustadasManual !== undefined &&
    Number(barrasAjustadasManual) !== Number(plano.barras_necessarias);

  return (
    <div className="at-corte-painel">
      {haDivergenciaManual && (
        <Callout variant="warning">
          Baixa manual ajustada para <strong className="at-num">{barrasAjustadasManual} bar.</strong>{' '}
          (plano calculado sugere <strong className="at-num">{plano.barras_necessarias} bar.</strong>).
        </Callout>
      )}

      <div className="at-corte-resumo">
        <div className="at-corte-stat">
          <div className="at-corte-stat__label">Barras</div>
          <div className="at-corte-stat__valor at-num">
            {plano.barras_necessarias} bar. ({formatarCm(plano.tamanho_barra_cm)} cm)
          </div>
        </div>
        <div className="at-corte-stat">
          <div className="at-corte-stat__label">Aproveitamento</div>
          <div className="at-corte-stat__valor at-num">
            {formatarPercentual(plano.aproveitamento_percentual)}%
          </div>
        </div>
        <div className="at-corte-stat">
          <div className="at-corte-stat__label">Consumo físico</div>
          <div className="at-corte-stat__valor at-num">
            {formatarMetragem(plano.metragem_consumo_fisico_m)}
          </div>
        </div>
        {modo === 'calculadora' && (
          <div className="at-corte-stat">
            <div className="at-corte-stat__label">Metragem cobrada</div>
            <div className="at-corte-stat__valor at-num">
              {formatarMetragem(plano.metragem_cobrada_total_m)}
            </div>
          </div>
        )}
      </div>

      {modo === 'calculadora' ? (
        <p className="at-corte-legenda">
          <strong>Cobrado no orçamento:</strong> pernas (+{formatarCm(plano.folga_encaixe_cm)} cm encaixe) + cortes 45° + serra ({formatarCm(plano.serra_kerf_cm)} cm/corte) + pontas perdidas &lt; {limiarCm} cm.{' '}
          <strong>Retalhos úteis &gt;= {limiarCm} cm</strong> permanecem na oficina e <strong>não são cobrados</strong>.
        </p>
      ) : (
        <p className="at-corte-legenda at-num">
          Serra {formatarCm(plano.serra_kerf_cm)} cm/corte · Folga +{formatarCm(plano.folga_encaixe_cm)} cm · Retalhos úteis &gt;= {limiarCm} cm.
        </p>
      )}

      <div className="at-corte-barras">
        {barras.map((barra) => {
          const ehRetalho = !barra.ponta_nao_aproveitavel && Number(barra.retalho_aproveitavel_cm) > 0;
          const ehPerda = Boolean(barra.ponta_nao_aproveitavel) && Number(barra.ponta_perdida_cm) > 0;
          const sobraNum = Number(barra.sobra_cm || 0);
          const sobraPct = totalBarraCm > 0 ? (sobraNum / totalBarraCm) * 100 : 0;

          return (
            <div key={barra.indice_barra} className="at-corte-barra">
              <div className="at-corte-barra__head">
                <div>
                  <strong>
                    Barra {barra.indice_barra} de {plano.barras_necessarias}
                  </strong>{' '}
                  <span className="at-muted at-num at-meta-xs">
                    · {barra.cortes_serra} cortes (serra {formatarCm(barra.consumo_serra_cm)} cm)
                  </span>
                </div>

                {ehRetalho ? (
                  <span className="at-corte-barra__sobra-badge at-corte-barra__sobra-badge--retalho at-num">
                    <Scissors size={12} aria-hidden="true" />
                    Retalho útil: {formatarCm(barra.retalho_aproveitavel_cm)} cm (não cobrado)
                  </span>
                ) : ehPerda ? (
                  <span className="at-corte-barra__sobra-badge at-corte-barra__sobra-badge--perda at-num">
                    <AlertTriangle size={12} aria-hidden="true" />
                    Perda: {formatarCm(barra.ponta_perdida_cm)} cm (&lt; {limiarCm} cm · cobrada)
                  </span>
                ) : (
                  <span className="at-corte-barra__sobra-badge at-corte-barra__sobra-badge--neutro at-num">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Aproveitamento total (0,00 cm)
                  </span>
                )}
              </div>

              <div className="at-corte-barra__trilha" aria-label={`Diagrama da barra ${barra.indice_barra}`}>
                {(barra.pernas || []).map((perna, idx) => {
                  const pct = totalBarraCm > 0 ? (Number(perna.comprimento_cm) / totalBarraCm) * 100 : 0;
                  const textoPerna = `${formatarCm(perna.comprimento_cm)} cm`;
                  return (
                    <div
                      key={`${barra.indice_barra}-${idx}`}
                      className="at-corte-barra__perna at-num"
                      style={{ width: `${pct.toFixed(2)}%` }}
                      title={`${perna.etiqueta}: ${textoPerna}`}
                    >
                      {pct >= 12 ? textoPerna : ''}
                    </div>
                  );
                })}

                {sobraNum > 0 && (
                  <div
                    className={`at-corte-barra__sobra at-num ${
                      ehRetalho ? 'at-corte-barra__sobra--retalho' : 'at-corte-barra__sobra--perda'
                    }`}
                    title={`${ehRetalho ? 'Retalho útil' : 'Perda'}: ${formatarCm(sobraNum)} cm`}
                  >
                    {sobraPct >= 14 ? `${formatarCm(sobraNum)} cm` : ''}
                  </div>
                )}
              </div>

              <div className="at-corte-barra__pernas-lista at-num">
                <span>
                  <strong>Cortes:</strong> {resumirPernasAgrupadas(barra.pernas)}
                </span>
                <span>
                  {modo === 'calculadora'
                    ? `Cobrado na barra: ${formatarCm(barra.metragem_cobrada_cm)} cm`
                    : `Consumo físico: ${formatarCm(barra.consumo_total_cm)} cm`}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PlanoCorteVisual;
