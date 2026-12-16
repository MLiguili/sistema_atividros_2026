import React, { useEffect, useState } from 'react';
import { Plus, Trash2, UserPlus } from 'lucide-react';
import api from '../../api/config';
import Dialog from '../ui/Dialog';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Callout from '../ui/Callout';
import ModalAdicionarItemPedido from './ModalAdicionarItemPedido';
import {
  calcularTotaisPreviewPedido,
  formatarData,
  formatarMoeda,
  formatarNomeCliente,
} from '../../utils/formatadores';
import {
  VALIDADE_PADRAO_DIAS_UTEIS,
  adicionarDiasUteis,
  obterDataHojeIsoLocal,
  subtrairDiasUteis,
} from '../../utils/datas';

/**
 * Formulário modal para criação de novo orçamento/pedido ou edição de rascunho existente.
 * Permite alteração do preço praticado abaixo do sugerido com alerta persistente não bloqueante.
 *
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   pedidoEdicao?: object | null,
 *   itemInicialCalculadora?: object | null,
 *   clientes: Array<object>,
 *   onClienteCriado: (cliente: object) => void,
 *   catalogos: object,
 *   parametros?: object | null,
 *   carregandoDados?: boolean,
 *   erroDados?: string,
 *   onTentarNovamenteDados?: () => void,
 *   onSalvo: (pedido: object) => void
 * }} props Propriedades do formulário.
 * @returns {JSX.Element | null} Formulário de pedido.
 */
const PedidoForm = ({
  open,
  onClose,
  pedidoEdicao = null,
  itemInicialCalculadora = null,
  clientes,
  onClienteCriado,
  catalogos,
  parametros = null,
  carregandoDados = false,
  erroDados = '',
  onTentarNovamenteDados,
  onSalvo,
}) => {
  const [clienteId, setClienteId] = useState('');
  const [modoPrazo, setModoPrazo] = useState('data');
  const [prazoEntrega, setPrazoEntrega] = useState('');
  const [prazoDiasUteis, setPrazoDiasUteis] = useState('');
  const [tempoProducaoDias, setTempoProducaoDias] = useState('3');
  const [validadeOrcamento, setValidadeOrcamento] = useState('');
  const [validadeEditadaManual, setValidadeEditadaManual] = useState(false);
  const [enderecoEntrega, setEnderecoEntrega] = useState('');
  const [frete, setFrete] = useState('0');
  const [descontoValor, setDescontoValor] = useState('0');
  const [descontoTipo, setDescontoTipo] = useState('valor');
  const [observacoes, setObservacoes] = useState('');
  const [itens, setItens] = useState([]);
  const [modalItemAberto, setModalItemAberto] = useState(false);
  const [modalClienteAberto, setModalClienteAberto] = useState(false);
  const [novoCliente, setNovoCliente] = useState({ nome: '', sobrenome: '', telefone: '' });
  const [erroCliente, setErroCliente] = useState('');
  const [salvandoCliente, setSalvandoCliente] = useState(false);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const validadeDiasPadrao = parametros?.validade_orcamento_dias_uteis ?? VALIDADE_PADRAO_DIAS_UTEIS;
  const dataHojeBase = parametros?.data_hoje_loja || obterDataHojeIsoLocal();
  const validadePadraoSugerida =
    parametros?.validade_padrao_sugerida || adicionarDiasUteis(dataHojeBase, validadeDiasPadrao);

  useEffect(() => {
    if (!open) return;
    setErro('');
    setValidadeEditadaManual(false);
    setModoPrazo('data');
    setPrazoDiasUteis('');
    if (pedidoEdicao) {
      setClienteId(String(pedidoEdicao.cliente_id || ''));
      setPrazoEntrega(pedidoEdicao.prazo_entrega || '');
      setTempoProducaoDias(String(pedidoEdicao.tempo_estimado_producao_dias ?? 3));
      setValidadeOrcamento(pedidoEdicao.data_validade_orcamento || '');
      setEnderecoEntrega(pedidoEdicao.endereco_entrega || '');
      setFrete(String(pedidoEdicao.frete ?? '0'));
      setDescontoValor(String(pedidoEdicao.desconto_valor ?? '0'));
      setDescontoTipo(pedidoEdicao.desconto_tipo || 'valor');
      setObservacoes(pedidoEdicao.observacoes || '');
      const baseItens = (pedidoEdicao.itens || []).map((it) => ({
        tipo_item: it.tipo_item,
        descricao: it.descricao,
        quantidade: it.quantidade,
        valor_sugerido: Number(it.valor_sugerido),
        preco_unitario: Number(it.preco_unitario),
        obra_largura: it.obra_largura ? Number(it.obra_largura) : null,
        obra_altura: it.obra_altura ? Number(it.obra_altura) : null,
        paspatour: Boolean(it.paspatour),
        tamanho_paspatour: Number(it.tamanho_paspatour || 0),
        paspatour_id: it.paspatour_id || null,
        vidro_tipo: it.vidro_tipo || null,
        vidro_id: it.vidro_id || null,
        fundo_tipo: it.fundo_tipo || null,
        fundo_id: it.fundo_id || null,
        mao_de_obra: Number(it.mao_de_obra || 0),
        molduras: (it.molduras || []).map((m) => ({ moldura_id: m.moldura_id, ordem: m.ordem })),
      }));
      setItens(itemInicialCalculadora ? [...baseItens, itemInicialCalculadora] : baseItens);
    } else {
      setClienteId('');
      setPrazoEntrega('');
      setTempoProducaoDias('3');
      setValidadeOrcamento(validadePadraoSugerida);
      setEnderecoEntrega('');
      setFrete('0');
      setDescontoValor('0');
      setDescontoTipo('valor');
      setObservacoes('');
      setItens(itemInicialCalculadora ? [itemInicialCalculadora] : []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pedidoEdicao, itemInicialCalculadora, carregandoDados]);

  useEffect(() => {
    if (!open || pedidoEdicao || validadeEditadaManual || !parametros?.validade_padrao_sugerida) {
      return;
    }
    setValidadeOrcamento(parametros.validade_padrao_sugerida);
  }, [open, pedidoEdicao, validadeEditadaManual, parametros]);

  useEffect(() => {
    if (!open || pedidoEdicao) return;
    setClienteId((atual) => atual || (clientes[0] ? String(clientes[0].id) : ''));
  }, [open, pedidoEdicao, clientes]);

  const totais = calcularTotaisPreviewPedido(itens, frete, descontoValor, descontoTipo);
  const temItemAbaixo = itens.some((i) => Number(i.preco_unitario) < Number(i.valor_sugerido || 0));

  const prazoEfetivoIso = (() => {
    if (modoPrazo === 'dias_uteis') {
      const diasNum = Number(prazoDiasUteis);
      if (Number.isInteger(diasNum) && diasNum >= 1 && diasNum <= 365) {
        return adicionarDiasUteis(dataHojeBase, diasNum);
      }
      return '';
    }
    return prazoEntrega || '';
  })();

  const tempoProducaoValido =
    tempoProducaoDias !== '' &&
    Number.isInteger(Number(tempoProducaoDias)) &&
    Number(tempoProducaoDias) >= 0 &&
    Number(tempoProducaoDias) <= 365;

  const dataEntradaFilaPrevista =
    prazoEfetivoIso && tempoProducaoValido
      ? subtrairDiasUteis(prazoEfetivoIso, Number(tempoProducaoDias))
      : '';

  const hintTempoProducao = (() => {
    if (!tempoProducaoValido) {
      return 'Informe um número inteiro entre 0 e 365 dias úteis.';
    }
    if (!prazoEfetivoIso) {
      return 'Defina um prazo de entrega para ativar a entrada automática em Na Fila.';
    }
    if (dataEntradaFilaPrevista && dataEntradaFilaPrevista <= dataHojeBase) {
      return 'Com este prazo, entra imediatamente em Na Fila ao confirmar';
    }
    return dataEntradaFilaPrevista
      ? `Entra automaticamente em Na Fila em ${formatarData(dataEntradaFilaPrevista)} (seg–sex)`
      : '';
  })();

  const criarClienteRapido = async (e) => {
    e.preventDefault();
    setErroCliente('');
    const nomeLimpo = novoCliente.nome.trim();
    const sobrenomeLimpo = novoCliente.sobrenome.trim();
    const telefoneLimpo = novoCliente.telefone.trim();

    if (!nomeLimpo || !sobrenomeLimpo || !telefoneLimpo) {
      setErroCliente('Nome, sobrenome e telefone são obrigatórios.');
      return;
    }

    setSalvandoCliente(true);
    try {
      const resp = await api.post('/clientes/', {
        nome: nomeLimpo,
        sobrenome: sobrenomeLimpo,
        telefone: telefoneLimpo,
      });
      onClienteCriado(resp.data);
      setClienteId(String(resp.data.id));
      setNovoCliente({ nome: '', sobrenome: '', telefone: '' });
      setModalClienteAberto(false);
    } catch (err) {
      setErroCliente(err.response?.data?.detail || 'Erro ao cadastrar cliente rápido.');
    } finally {
      setSalvandoCliente(false);
    }
  };

  const salvarPedido = async (e) => {
    e.preventDefault();
    setErro('');
    if (!clienteId) {
      setErro('Selecione um cliente para salvar o pedido.');
      return;
    }
    if (itens.length === 0) {
      setErro('Adicione ao menos um item ao pedido.');
      return;
    }

    let prazoEntregaPayload = null;
    let prazoDiasPayload = null;
    if (modoPrazo === 'dias_uteis') {
      if (prazoDiasUteis !== '') {
        const diasInt = Number(prazoDiasUteis);
        if (!Number.isInteger(diasInt) || diasInt < 1 || diasInt > 365) {
          setErro('Informe uma quantidade inteira de dias úteis entre 1 e 365.');
          return;
        }
        prazoDiasPayload = diasInt;
      }
    } else {
      prazoEntregaPayload = prazoEntrega || null;
    }

    const tempoProducaoPayload = tempoProducaoDias === '' ? 3 : Number(tempoProducaoDias);
    if (!Number.isInteger(tempoProducaoPayload) || tempoProducaoPayload < 0 || tempoProducaoPayload > 365) {
      setErro('Informe um tempo estimado de produção inteiro entre 0 e 365 dias úteis.');
      return;
    }

    setSalvando(true);
    try {
      const payload = {
        cliente_id: parseInt(clienteId, 10),
        data_validade_orcamento: validadeOrcamento || null,
        prazo_entrega: prazoEntregaPayload,
        prazo_entrega_dias_uteis: prazoDiasPayload,
        tempo_estimado_producao_dias: tempoProducaoPayload,
        endereco_entrega: enderecoEntrega.trim() || null,
        frete: Number(frete || 0),
        desconto_valor: Number(descontoValor || 0),
        desconto_tipo: descontoTipo,
        observacoes: observacoes.trim() || null,
        itens: itens.map((it) => ({
          tipo_item: it.tipo_item,
          descricao: it.descricao || null,
          quantidade: parseInt(it.quantidade || 1, 10),
          preco_unitario: Number(it.preco_unitario),
          obra_largura: it.obra_largura ?? null,
          obra_altura: it.obra_altura ?? null,
          paspatour: Boolean(it.paspatour),
          tamanho_paspatour: Number(it.tamanho_paspatour || 0),
          paspatour_id: it.paspatour_id || null,
          vidro_tipo: it.vidro_tipo || null,
          vidro_id: it.vidro_id || null,
          fundo_tipo: it.fundo_tipo || null,
          fundo_id: it.fundo_id || null,
          mao_de_obra: Number(it.mao_de_obra || 0),
          molduras: it.molduras || [],
        })),
      };

      const resp = pedidoEdicao
        ? await api.put(`/pedidos/${pedidoEdicao.id}`, payload)
        : await api.post('/pedidos/', payload);
      onSalvo(resp.data);
      onClose();
    } catch (err) {
      setErro(err.response?.data?.detail || 'Erro ao salvar pedido.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={pedidoEdicao ? `Editar Orçamento ${pedidoEdicao.numero_pedido}` : 'Novo Orçamento / Pedido'}
        size="lg"
        closeOnBackdrop={false}
      >
        {erro && <Callout variant="danger">{erro}</Callout>}

        {erroDados ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-3)' }}>
            <Callout variant="danger">{erroDados}</Callout>
            <div className="at-actions" style={{ justifyContent: 'flex-end' }}>
              <Button type="button" variant="secondary" onClick={onClose}>
                Fechar
              </Button>
              {onTentarNovamenteDados && (
                <Button type="button" variant="primary" onClick={onTentarNovamenteDados}>
                  Tentar novamente
                </Button>
              )}
            </div>
          </div>
        ) : carregandoDados ? (
          <p className="at-muted" aria-busy="true">
            Carregando catálogos e dados do orçamento...
          </p>
        ) : (
        <form onSubmit={salvarPedido} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-4)' }}>
          <div style={{ display: 'flex', gap: 'var(--at-space-2)', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <Field id="ped-cliente" label="Cliente" required>
                <select
                  id="ped-cliente"
                  className="at-select"
                  value={clienteId}
                  onChange={(e) => setClienteId(e.target.value)}
                >
                  <option value="">Selecione um cliente...</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {formatarNomeCliente(c, c.id)} {c.telefone ? `(${c.telefone})` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setErroCliente('');
                setModalClienteAberto(true);
              }}
            >
              <UserPlus size={16} aria-hidden="true" /> Novo Cliente
            </Button>
          </div>

          <div className="at-grid-2">
            <Field
              id="ped-validade"
              label="Validade do Orçamento"
              hint={`Padrão da loja: ${validadeDiasPadrao} dias úteis (seg–sex)`}
            >
              <input
                id="ped-validade"
                type="date"
                className="at-input"
                value={validadeOrcamento}
                onChange={(e) => {
                  setValidadeEditadaManual(true);
                  setValidadeOrcamento(e.target.value);
                }}
              />
            </Field>
            <Field id="ped-endereco" label="Endereço de Entrega" optional>
              <input
                id="ped-endereco"
                className="at-input"
                placeholder="Retirada ou endereço"
                value={enderecoEntrega}
                onChange={(e) => setEnderecoEntrega(e.target.value)}
              />
            </Field>
          </div>

          <div className="at-grid-2">
            <Field
              id={modoPrazo === 'data' ? 'ped-prazo' : 'ped-prazo-dias'}
              label="Prazo de Entrega"
              optional
              hint={
                modoPrazo === 'dias_uteis' && prazoDiasUteis
                  ? (() => {
                      const diasNum = Number(prazoDiasUteis);
                      if (!Number.isInteger(diasNum) || diasNum < 1 || diasNum > 365) {
                        return 'Informe um número inteiro entre 1 e 365 dias úteis.';
                      }
                      const prevista = adicionarDiasUteis(dataHojeBase, diasNum);
                      return prevista ? `Previsão: ${formatarData(prevista)} (seg–sex)` : '';
                    })()
                  : ''
              }
            >
              <div className="at-segmented at-segmented--compact" role="group" aria-label="Formato de preenchimento">
                <button
                  type="button"
                  className="at-segmented__btn"
                  aria-pressed={modoPrazo === 'data'}
                  onClick={() => setModoPrazo('data')}
                >
                  Por data
                </button>
                <button
                  type="button"
                  className="at-segmented__btn"
                  aria-pressed={modoPrazo === 'dias_uteis'}
                  onClick={() => setModoPrazo('dias_uteis')}
                >
                  Dias úteis
                </button>
              </div>
              {modoPrazo === 'data' ? (
                <input
                  id="ped-prazo"
                  type="date"
                  className="at-input"
                  value={prazoEntrega}
                  onChange={(e) => setPrazoEntrega(e.target.value)}
                />
              ) : (
                <input
                  id="ped-prazo-dias"
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  className="at-input at-num"
                  placeholder="Ex.: 7"
                  value={prazoDiasUteis}
                  onChange={(e) => setPrazoDiasUteis(e.target.value)}
                />
              )}
            </Field>
            <Field
              id="ped-tempo-producao"
              label="Tempo Estimado de Produção (dias úteis)"
              optional
              hint={hintTempoProducao}
            >
              <input
                id="ped-tempo-producao"
                type="number"
                min="0"
                max="365"
                step="1"
                className="at-input at-num"
                value={tempoProducaoDias}
                onChange={(e) => setTempoProducaoDias(e.target.value)}
              />
            </Field>
          </div>

          <div className="at-card">
            <div className="at-card__header">
              <h3>
                Itens do Pedido ({itens.length}) <span aria-hidden="true">*</span>{' '}
                <span className="at-field__optional">(mínimo 1 item)</span>
              </h3>
              <Button type="button" variant="secondary" size="sm" onClick={() => setModalItemAberto(true)}>
                <Plus size={15} aria-hidden="true" /> Adicionar Item
              </Button>
            </div>

            {temItemAbaixo && (
              <Callout variant="warning">
                Um ou mais itens estão com preço praticado abaixo do valor sugerido pela calculadora. O salvamento continua permitido, mas o pedido ficará marcado internamente.
              </Callout>
            )}

            {itens.length === 0 ? (
              <p className="at-muted">Nenhum item adicionado ainda.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-2)' }}>
                {itens.map((it, idx) => {
                  const abaixo = Number(it.preco_unitario) < Number(it.valor_sugerido || 0);
                  return (
                    <div key={idx} className={`at-baixa-row ${abaixo ? 'at-baixa-row--ruptura' : ''}`}>
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <strong>{it.descricao}</strong>
                        <div className="at-muted at-num at-meta-xs">
                          Qtd: {it.quantidade} · Sugerido: {formatarMoeda(it.valor_sugerido)}
                        </div>
                      </div>

                      <div className="at-actions">
                        <Field id={`preco-it-${idx}`} label="Preço Unit. Praticado (R$)">
                          <input
                            id={`preco-it-${idx}`}
                            type="number"
                            step="0.01"
                            min="0"
                            className="at-input at-num"
                            style={{ width: 120 }}
                            value={it.preco_unitario}
                            onChange={(e) => {
                              const novos = itens.map((itemAtual, i) =>
                                i === idx ? { ...itemAtual, preco_unitario: e.target.value } : itemAtual,
                              );
                              setItens(novos);
                            }}
                          />
                        </Field>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Remover item ${idx + 1}`}
                          onClick={() => setItens(itens.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="at-grid-3">
            <Field id="ped-frete" label="Frete (R$)" optional>
              <input
                id="ped-frete"
                type="number"
                step="0.01"
                min="0"
                className="at-input at-num"
                value={frete}
                onChange={(e) => setFrete(e.target.value)}
              />
            </Field>
            <Field id="ped-desc-tipo" label="Tipo de Desconto" optional>
              <select
                id="ped-desc-tipo"
                className="at-select"
                value={descontoTipo}
                onChange={(e) => setDescontoTipo(e.target.value)}
              >
                <option value="valor">Valor Fixo (R$)</option>
                <option value="percentual">Percentual (%)</option>
              </select>
            </Field>
            <Field id="ped-desc-val" label={descontoTipo === 'percentual' ? 'Desconto (%)' : 'Desconto (R$)'} optional>
              <input
                id="ped-desc-val"
                type="number"
                step="0.01"
                min="0"
                className="at-input at-num"
                value={descontoValor}
                onChange={(e) => setDescontoValor(e.target.value)}
              />
            </Field>
          </div>

          <Field id="ped-obs" label="Observações" optional>
            <textarea
              id="ped-obs"
              className="at-textarea"
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
            />
          </Field>

          <div className="at-calc-list">
            <div className="at-calc-list__row">
              <span className="at-muted">Subtotal dos Itens:</span>
              <span className="at-num">{formatarMoeda(totais.subtotalItens)}</span>
            </div>
            <div className="at-calc-list__row at-calc-list__row--total">
              <span>Total Estimado do Pedido:</span>
              <span className="at-num" style={{ color: 'var(--at-color-text-brand)' }}>
                {formatarMoeda(totais.valorTotal)}
              </span>
            </div>
          </div>

          <div className="at-actions" style={{ justifyContent: 'flex-end' }}>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" loading={salvando} disabled={carregandoDados || Boolean(erroDados)}>
              {pedidoEdicao ? 'Salvar Alterações' : 'Criar Orçamento (Rascunho)'}
            </Button>
          </div>
        </form>
        )}
      </Dialog>

      <ModalAdicionarItemPedido
        open={modalItemAberto}
        onClose={() => setModalItemAberto(false)}
        catalogos={catalogos}
        onAdicionarItem={(item) => setItens((atual) => [...atual, item])}
      />

      <Dialog
        open={modalClienteAberto}
        onClose={() => {
          setErroCliente('');
          setModalClienteAberto(false);
        }}
        title="Cadastro Rápido de Cliente"
        size="sm"
        closeOnBackdrop={false}
      >
        <form onSubmit={criarClienteRapido} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-3)' }}>
          {erroCliente && <Callout variant="danger">{erroCliente}</Callout>}
          <Field id="qc-nome" label="Nome" required>
            <input
              id="qc-nome"
              className="at-input"
              required
              value={novoCliente.nome}
              onChange={(e) => setNovoCliente({ ...novoCliente, nome: e.target.value })}
            />
          </Field>
          <Field id="qc-sobrenome" label="Sobrenome" required>
            <input
              id="qc-sobrenome"
              className="at-input"
              required
              value={novoCliente.sobrenome}
              onChange={(e) => setNovoCliente({ ...novoCliente, sobrenome: e.target.value })}
            />
          </Field>
          <Field id="qc-tel" label="Telefone / WhatsApp" required>
            <input
              id="qc-tel"
              className="at-input"
              required
              value={novoCliente.telefone}
              onChange={(e) => setNovoCliente({ ...novoCliente, telefone: e.target.value })}
            />
          </Field>
          <div className="at-actions" style={{ justifyContent: 'flex-end' }}>
            <Button
              type="button"
              variant="secondary"
              disabled={salvandoCliente}
              onClick={() => {
                setErroCliente('');
                setModalClienteAberto(false);
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" loading={salvandoCliente}>
              Cadastrar
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
};

export default PedidoForm;
