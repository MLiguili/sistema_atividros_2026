import React, { useMemo, useState } from 'react';
import Button from '../ui/Button';
import Callout from '../ui/Callout';
import {
  adicionarDiasUteis,
  obterDataHojeIsoLocal,
  subtrairDiasUteis,
} from '../../utils/datas';
import { formatarData } from '../../utils/formatadores';

/**
 * Editor inline para ajustar prazo de entrega, validade do orçamento (em rascunho)
 * e tempo estimado de produção no card Datas de PedidoDetalhe.
 *
 * @param {{
 *   pedido: object,
 *   onSalvar: (payload: object) => Promise<void>,
 *   onCancelar: () => void
 * }} props Propriedades do editor de prazos.
 * @returns {JSX.Element} Formulário inline de ajuste de prazos.
 */
const EditorPrazosPedido = ({ pedido, onSalvar, onCancelar }) => {
  const [modoPrazo, setModoPrazo] = useState('data');
  const [prazoData, setPrazoData] = useState(pedido?.prazo_entrega || '');
  const [prazoDiasUteis, setPrazoDiasUteis] = useState('');
  const [validadeData, setValidadeData] = useState(pedido?.data_validade_orcamento || '');
  const [tempoEditado, setTempoEditado] = useState(
    String(pedido?.tempo_estimado_producao_dias ?? 3),
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const dataHojeBase = useMemo(() => obterDataHojeIsoLocal(), []);
  const ehRascunho = pedido?.status_geral === 'rascunho';

  const prazoEfetivoIso = useMemo(() => {
    if (modoPrazo === 'data') {
      return prazoData || '';
    }
    const diasNum = Number(prazoDiasUteis);
    if (!prazoDiasUteis || !Number.isInteger(diasNum) || diasNum < 1 || diasNum > 365) {
      return '';
    }
    return adicionarDiasUteis(dataHojeBase, diasNum);
  }, [modoPrazo, prazoData, prazoDiasUteis, dataHojeBase]);

  const entradaPrevistaIso = useMemo(() => {
    const diasTempo = Number(tempoEditado);
    if (
      !prazoEfetivoIso ||
      tempoEditado === '' ||
      !Number.isInteger(diasTempo) ||
      diasTempo < 0 ||
      diasTempo > 365
    ) {
      return '';
    }
    return subtrairDiasUteis(prazoEfetivoIso, diasTempo);
  }, [prazoEfetivoIso, tempoEditado]);

  const confirmarAjuste = async () => {
    const valorTempo = Number(tempoEditado);
    if (
      tempoEditado === '' ||
      !Number.isInteger(valorTempo) ||
      valorTempo < 0 ||
      valorTempo > 365
    ) {
      setErro('Informe um inteiro entre 0 e 365 dias úteis para o tempo estimado.');
      return;
    }

    const payload = {
      tempo_estimado_producao_dias: valorTempo,
    };

    if (modoPrazo === 'dias_uteis') {
      const valorPrazoDias = Number(prazoDiasUteis);
      if (
        prazoDiasUteis === '' ||
        !Number.isInteger(valorPrazoDias) ||
        valorPrazoDias < 1 ||
        valorPrazoDias > 365
      ) {
        setErro('Informe um inteiro entre 1 e 365 dias úteis para o prazo de entrega.');
        return;
      }
      payload.prazo_entrega_dias_uteis = valorPrazoDias;
    } else {
      payload.prazo_entrega = prazoData || null;
    }

    if (ehRascunho) {
      payload.data_validade_orcamento = validadeData || null;
    }

    setErro('');
    setSalvando(true);
    try {
      await onSalvar(payload);
    } catch (err) {
      setErro(err.response?.data?.detail || 'Não foi possível atualizar os prazos.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="at-detalhe-tempo-edit">
      <div>
        <div className="at-meta-xs at-muted" style={{ marginBottom: 4 }}>
          Prazo de entrega
        </div>
        <div
          className="at-segmented at-segmented--compact"
          role="group"
          aria-label="Formato do prazo de entrega"
          style={{ marginBottom: 6 }}
        >
          <button
            type="button"
            className="at-segmented__btn"
            aria-pressed={modoPrazo === 'data'}
            onClick={() => {
              setModoPrazo('data');
              setErro('');
            }}
          >
            Por data
          </button>
          <button
            type="button"
            className="at-segmented__btn"
            aria-pressed={modoPrazo === 'dias_uteis'}
            onClick={() => {
              setModoPrazo('dias_uteis');
              setErro('');
            }}
          >
            Dias úteis
          </button>
        </div>

        {modoPrazo === 'data' ? (
          <div style={{ display: 'flex', gap: 'var(--at-space-1)', alignItems: 'center' }}>
            <input
              type="date"
              className="at-input at-num"
              aria-label="Prazo de entrega (data)"
              value={prazoData}
              onChange={(e) => setPrazoData(e.target.value)}
            />
            {prazoData && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPrazoData('')}
                aria-label="Limpar prazo de entrega"
              >
                Limpar
              </Button>
            )}
          </div>
        ) : (
          <>
            <input
              type="number"
              min="1"
              max="365"
              step="1"
              className="at-input at-num"
              aria-label="Prazo de entrega (dias úteis)"
              placeholder="Ex.: 5"
              value={prazoDiasUteis}
              onChange={(e) => setPrazoDiasUteis(e.target.value)}
            />
            {prazoEfetivoIso && (
              <div className="at-muted at-meta-xs at-num" style={{ marginTop: 4 }}>
                Previsão: {formatarData(prazoEfetivoIso)} (seg–sex)
              </div>
            )}
          </>
        )}
      </div>

      {ehRascunho && (
        <div>
          <label
            htmlFor={`det-val-${pedido.id}`}
            className="at-meta-xs at-muted"
            style={{ display: 'block', marginBottom: 4 }}
          >
            Validade do orçamento
          </label>
          <input
            id={`det-val-${pedido.id}`}
            type="date"
            className="at-input at-num"
            aria-label="Validade do orçamento"
            value={validadeData}
            onChange={(e) => setValidadeData(e.target.value)}
          />
        </div>
      )}

      <div>
        <label
          htmlFor={`det-tempo-${pedido.id}`}
          className="at-meta-xs at-muted"
          style={{ display: 'block', marginBottom: 4 }}
        >
          Produção est. (dias úteis)
        </label>
        <input
          id={`det-tempo-${pedido.id}`}
          type="number"
          min="0"
          max="365"
          step="1"
          className="at-input at-num"
          aria-label="Tempo estimado de produção (dias úteis)"
          value={tempoEditado}
          onChange={(e) => setTempoEditado(e.target.value)}
        />
      </div>

      {entradaPrevistaIso && (
        <div className="at-muted at-meta-xs at-num">
          Nova entrada prevista: {formatarData(entradaPrevistaIso)} (seg–sex)
        </div>
      )}

      {erro && (
        <Callout variant="danger" role="alert">
          {erro}
        </Callout>
      )}

      <div className="at-detalhe-tempo-edit__acoes">
        <Button
          type="button"
          variant="primary"
          size="sm"
          loading={salvando}
          disabled={salvando}
          onClick={confirmarAjuste}
        >
          Salvar
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={salvando}
          onClick={onCancelar}
        >
          Cancelar
        </Button>
      </div>
    </div>
  );
};

export default EditorPrazosPedido;
