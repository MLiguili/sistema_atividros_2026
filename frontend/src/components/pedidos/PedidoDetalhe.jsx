import React, { useEffect, useState } from 'react';
import {
  Archive,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Clock,
  Edit3,
  FileDown,
  Frame,
  Hammer,
  PackageCheck,
  Trash2,
} from 'lucide-react';
import Dialog from '../ui/Dialog';
import ConfirmDialog from '../ui/ConfirmDialog';
import Button from '../ui/Button';
import StatusBadge from '../ui/StatusBadge';
import Callout from '../ui/Callout';
import PedidoAnexosSection from './PedidoAnexosSection';
import PlanoCorteVisual from './PlanoCorteVisual';
import { subtrairDiasUteis } from '../../utils/datas';
import {
  formatarData,
  formatarMetragem,
  formatarMoeda,
  formatarNomeCliente,
  resolverUrlMidia,
} from '../../utils/formatadores';

/**
 * Painel modal de detalhe completo do pedido com controles dos 3 eixos, especificações de corte e timeline.
 *
 * @param {{
 *   open: boolean,
 *   recemCriado?: boolean,
 *   onClose: () => void,
 *   pedido: object | null,
 *   carregando?: boolean,
 *   erro?: string,
 *   onTentarNovamente?: () => void,
 *   onEditarRascunho: (p: object) => void,
 *   onAbrirBaixa: (p: object) => void,
 *   onAbrirPagamento: (p: object) => void,
 *   onMudarStatus: (p: object, eixo: 'geral' | 'producao', novoStatus: string) => Promise<void>,
 *   onBaixarPdf: (p: object) => Promise<void>,
 *   onExcluirPedido: (p: object) => Promise<void>,
 *   onAtualizarTempoProducao?: (p: object, dias: number) => Promise<object>,
 *   onAnexosAtualizados?: (p: object, anexos: Array<object>) => void,
 *   onNotificar?: (msg: string, tipo?: 'success' | 'danger' | 'warning' | 'info') => void
 * }} props Propriedades do detalhe.
 * @returns {JSX.Element | null} Modal de detalhe do pedido.
 */
const PedidoDetalhe = ({
  open,
  recemCriado = false,
  onClose,
  pedido,
  carregando = false,
  erro = '',
  onTentarNovamente,
  onEditarRascunho,
  onAbrirBaixa,
  onAbrirPagamento,
  onMudarStatus,
  onBaixarPdf,
  onExcluirPedido,
  onAtualizarTempoProducao,
  onAnexosAtualizados,
  onNotificar,
}) => {
  const [confirmCancelar, setConfirmCancelar] = useState(false);
  const [confirmExcluir, setConfirmExcluir] = useState(false);
  const [molduraAmpliada, setMolduraAmpliada] = useState(null);
  const [thumbsMolduraErro, setThumbsMolduraErro] = useState({});
  const [planosAbertos, setPlanosAbertos] = useState({});
  const [processando, setProcessando] = useState(false);
  const [editandoTempo, setEditandoTempo] = useState(false);
  const [tempoEditado, setTempoEditado] = useState('3');
  const [salvandoTempo, setSalvandoTempo] = useState(false);
  const [erroTempo, setErroTempo] = useState('');

  useEffect(() => {
    setEditandoTempo(false);
    setErroTempo('');
    setTempoEditado(String(pedido?.tempo_estimado_producao_dias ?? 3));
  }, [open, pedido?.id, pedido?.tempo_estimado_producao_dias]);

  useEffect(() => {
    setPlanosAbertos({});
  }, [open, pedido?.id]);

  if (!open) return null;

  const tituloDialog = pedido?.numero_pedido ? `Pedido ${pedido.numero_pedido}` : 'Detalhes do Pedido';
  const planosConsolidados = Array.isArray(pedido?.planos_corte_molduras)
    ? pedido.planos_corte_molduras
    : [];

  const resolverPlanoAberto = (plano) => {
    if (Object.prototype.hasOwnProperty.call(planosAbertos, plano.moldura_id)) {
      return Boolean(planosAbertos[plano.moldura_id]);
    }
    return planosConsolidados.length === 1 && Number(plano.barras_necessarias || 0) <= 4;
  };

  if (carregando || !pedido || erro) {
    return (
      <Dialog open={open} onClose={onClose} title={tituloDialog} size="lg">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-3)' }}>
          {erro ? (
            <>
              <Callout variant="danger">{erro}</Callout>
              {onTentarNovamente && (
                <div className="at-actions" style={{ justifyContent: 'flex-end' }}>
                  <Button type="button" variant="secondary" onClick={onClose}>
                    Fechar
                  </Button>
                  <Button type="button" variant="primary" onClick={onTentarNovamente}>
                    Tentar novamente
                  </Button>
                </div>
              )}
            </>
          ) : (
            <p className="at-muted" aria-busy="true">
              Carregando detalhes completos do pedido...
            </p>
          )}
        </div>
      </Dialog>
    );
  }

  const preProducao = ['pendente', 'aguardando_material', 'na_fila'].includes(pedido.status_producao);
  const podeExcluir =
    pedido.status_geral === 'rascunho' ||
    (pedido.status_geral === 'cancelado' && !(pedido.pagamentos || []).some((pg) => !pg.estornado));

  const executarMudanca = async (eixo, novoStatus) => {
    setProcessando(true);
    try {
      await onMudarStatus(pedido, eixo, novoStatus);
    } finally {
      setProcessando(false);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} title={`Pedido ${pedido.numero_pedido}`} size="lg">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-4)' }}>
          {recemCriado && pedido.status_geral === 'rascunho' && (
            <Callout variant="success">
              <strong>Orçamento {pedido.numero_pedido} salvo como rascunho.</strong> Você pode baixar o PDF, editar os itens ou clicar em <strong>Confirmar Pedido</strong> para enviá-lo à coluna <em>A Iniciar</em> do Kanban.
            </Callout>
          )}

          <div className="at-actions">
            <StatusBadge eixo="geral" status={pedido.status_geral} />
            <StatusBadge eixo="producao" status={pedido.status_producao} />
            <StatusBadge eixo="financeiro" status={pedido.status_financeiro} />
          </div>

          {pedido.requer_estorno && (
            <Callout variant="warning">
              Pedido cancelado com pagamento ativo ({formatarMoeda(pedido.valor_pago)}). Abra Pagamentos para realizar o estorno.
            </Callout>
          )}

          {pedido.tem_item_abaixo_do_sugerido && (
            <Callout variant="warning">
              Este pedido contém item(ns) com preço praticado abaixo do valor sugerido pela calculadora.
            </Callout>
          )}

          <div className="at-grid-3">
            <div className="at-card">
              <div className="at-muted">Cliente</div>
              <strong>{formatarNomeCliente(pedido.cliente, pedido.cliente_id)}</strong>
              {pedido.cliente?.telefone && <div className="at-muted">{pedido.cliente.telefone}</div>}
            </div>
            <div className="at-card">
              <div className="at-muted">Datas</div>
              <div>Emissão: {formatarData(pedido.criado_em)}</div>
              <div>Prazo: {formatarData(pedido.prazo_entrega)}</div>
              <div className="at-num">
                Produção est.: {pedido.tempo_estimado_producao_dias ?? 3} dias úteis
              </div>
              {pedido.data_entrada_fila_prevista && (
                <div className="at-muted at-meta-xs at-num">
                  Entrada na fila: {formatarData(pedido.data_entrada_fila_prevista)}
                </div>
              )}
              {['rascunho', 'confirmado'].includes(pedido.status_geral) &&
                onAtualizarTempoProducao &&
                !editandoTempo && (
                  <div style={{ marginTop: 'var(--at-space-2)' }}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="at-detalhe-tempo-toggle"
                      onClick={() => {
                        setTempoEditado(String(pedido.tempo_estimado_producao_dias ?? 3));
                        setErroTempo('');
                        setEditandoTempo(true);
                      }}
                    >
                      <Clock size={14} aria-hidden="true" /> Ajustar tempo
                    </Button>
                  </div>
                )}
              {editandoTempo && (
                <div className="at-detalhe-tempo-edit">
                  <input
                    type="number"
                    min="0"
                    max="365"
                    step="1"
                    className="at-input at-num"
                    aria-label="Tempo estimado de produção (dias úteis)"
                    value={tempoEditado}
                    onChange={(e) => setTempoEditado(e.target.value)}
                  />
                  {(() => {
                    const dias = Number(tempoEditado);
                    if (
                      pedido.prazo_entrega &&
                      tempoEditado !== '' &&
                      Number.isInteger(dias) &&
                      dias >= 0 &&
                      dias <= 365
                    ) {
                      const prev = subtrairDiasUteis(pedido.prazo_entrega, dias);
                      if (prev) {
                        return (
                          <div className="at-muted at-meta-xs at-num">
                            Nova entrada prevista: {formatarData(prev)} (seg–sex)
                          </div>
                        );
                      }
                    }
                    return null;
                  })()}
                  {erroTempo && (
                    <Callout variant="danger" role="alert">
                      {erroTempo}
                    </Callout>
                  )}
                  <div className="at-detalhe-tempo-edit__acoes">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={salvandoTempo}
                      disabled={salvandoTempo}
                      onClick={async () => {
                        const valorInt = Number(tempoEditado);
                        if (
                          tempoEditado === '' ||
                          !Number.isInteger(valorInt) ||
                          valorInt < 0 ||
                          valorInt > 365
                        ) {
                          setErroTempo('Informe um inteiro entre 0 e 365 dias úteis.');
                          return;
                        }
                        setErroTempo('');
                        setSalvandoTempo(true);
                        try {
                          await onAtualizarTempoProducao(pedido, valorInt);
                          setEditandoTempo(false);
                        } catch (err) {
                          setErroTempo(
                            err.response?.data?.detail ||
                              'Não foi possível atualizar o tempo estimado.',
                          );
                        } finally {
                          setSalvandoTempo(false);
                        }
                      }}
                    >
                      Salvar
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={salvandoTempo}
                      onClick={() => {
                        setEditandoTempo(false);
                        setErroTempo('');
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </div>
            <div className="at-card">
              <div className="at-muted">Financeiro</div>
              <div className="at-num">Total: {formatarMoeda(pedido.valor_total)}</div>
              <div className="at-num">Devedor: {formatarMoeda(pedido.saldo_devedor)}</div>
            </div>
          </div>

          <section className="at-card">
            <h3 style={{ marginBottom: 'var(--at-space-2)' }}>Ações Operacionais</h3>
            <div className="at-detalhe-acoes">
              <div className="at-detalhe-acoes__topo">
                <div className="at-detalhe-acoes__primaria">
                  {pedido.status_geral === 'rascunho' && (
                    <Button
                      type="button"
                      variant="success"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('geral', 'confirmado')}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" /> Confirmar Pedido
                    </Button>
                  )}

                  {pedido.status_geral === 'confirmado' && preProducao && (
                    <Button type="button" variant="primary" size="sm" onClick={() => onAbrirBaixa(pedido)}>
                      <Hammer size={14} aria-hidden="true" /> Baixar e Produzir
                    </Button>
                  )}

                  {pedido.status_geral === 'confirmado' && pedido.status_producao === 'em_producao' && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('producao', 'embalando')}
                    >
                      Mover para Embalando
                    </Button>
                  )}

                  {pedido.status_geral === 'confirmado' && pedido.status_producao === 'embalando' && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('producao', 'pronto_entrega')}
                    >
                      Pronto para Entrega
                    </Button>
                  )}

                  {pedido.status_geral === 'confirmado' && pedido.status_producao === 'pronto_entrega' && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('geral', 'entregue')}
                    >
                      <PackageCheck size={14} aria-hidden="true" /> Marcar Entregue
                    </Button>
                  )}

                  {pedido.status_geral === 'entregue' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('geral', 'arquivado')}
                    >
                      <Archive size={14} aria-hidden="true" /> Arquivar
                    </Button>
                  )}
                </div>

                <div className="at-detalhe-acoes__utilitarios">
                  <Button type="button" variant="secondary" size="sm" onClick={() => onBaixarPdf(pedido)}>
                    <FileDown size={14} aria-hidden="true" /> Baixar PDF
                  </Button>
                  <Button type="button" variant="secondary" size="sm" onClick={() => onAbrirPagamento(pedido)}>
                    <CircleDollarSign size={14} aria-hidden="true" /> Pagamentos
                  </Button>

                  {pedido.status_geral === 'rascunho' && (
                    <Button type="button" variant="secondary" size="sm" onClick={() => onEditarRascunho(pedido)}>
                      <Edit3 size={14} aria-hidden="true" /> Editar Rascunho
                    </Button>
                  )}

                  {pedido.status_geral === 'confirmado' && preProducao && pedido.status_producao !== 'aguardando_material' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('producao', 'aguardando_material')}
                    >
                      Aguardando Material
                    </Button>
                  )}

                  {pedido.status_geral === 'confirmado' && preProducao && pedido.status_producao !== 'na_fila' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={processando}
                      disabled={processando}
                      onClick={() => executarMudanca('producao', 'na_fila')}
                    >
                      Enviar p/ Fila
                    </Button>
                  )}
                </div>
              </div>

              {(['rascunho', 'confirmado'].includes(pedido.status_geral) || podeExcluir) && (
                <div className="at-detalhe-acoes__perigo">
                  {['rascunho', 'confirmado'].includes(pedido.status_geral) && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmCancelar(true)}
                    >
                      <Ban size={14} aria-hidden="true" /> Cancelar Pedido
                    </Button>
                  )}

                  {podeExcluir && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmExcluir(true)}
                    >
                      <Trash2 size={14} aria-hidden="true" /> Excluir
                    </Button>
                  )}
                </div>
              )}
            </div>
          </section>

          <section>
            <h3 style={{ marginBottom: 'var(--at-space-2)' }}>Itens e Especificações de Corte</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--at-space-2)' }}>
              {(pedido.itens || []).map((item) => (
                <div key={item.id} className="at-card">
                  <div className="at-pedido-card__top">
                    <strong>
                      {item.quantidade}× {item.descricao}
                    </strong>
                    <strong className="at-num">{formatarMoeda(item.subtotal)}</strong>
                  </div>
                  <div className="at-muted at-num at-meta-xs">
                    Unit. praticado: {formatarMoeda(item.preco_unitario)} (Sugerido: {formatarMoeda(item.valor_sugerido)})
                  </div>
                  {(item.molduras || []).length > 0 && (
                    <div className="at-detalhe-molduras">
                      {item.molduras.map((m, idx) => {
                        const chaveThumb = `${item.id}-${m.moldura_id}-${m.ordem ?? idx}`;
                        const urlThumb = resolverUrlMidia(m.url_miniatura);
                        const urlFoto = resolverUrlMidia(m.url_foto);
                        const exibirFoto = Boolean(urlThumb) && !thumbsMolduraErro[chaveThumb];

                        return (
                          <div key={chaveThumb} className="at-detalhe-moldura-row">
                            {exibirFoto && urlFoto ? (
                              <button
                                type="button"
                                className="at-detalhe-moldura-thumb"
                                aria-label={`Ampliar foto oficial da moldura ${m.codigo_moldura_snapshot}`}
                                onClick={() =>
                                  setMolduraAmpliada({
                                    codigo: m.codigo_moldura_snapshot,
                                    urlFoto,
                                  })
                                }
                              >
                                <img
                                  src={urlThumb}
                                  alt=""
                                  onError={() =>
                                    setThumbsMolduraErro((prev) => ({
                                      ...prev,
                                      [chaveThumb]: true,
                                    }))
                                  }
                                />
                              </button>
                            ) : (
                              <div className="at-detalhe-moldura-thumb" aria-hidden="true">
                                <Frame size={18} />
                              </div>
                            )}

                            <div className="at-detalhe-moldura-info">
                              <div className="at-meta-xs">
                                Moldura {idx + 1} ·{' '}
                                <strong className="at-mono at-code-nowrap">
                                  {m.codigo_moldura_snapshot}
                                </strong>
                              </div>
                              <div className="at-muted at-num at-meta-xs">
                                Corte {m.largura_calculada_cm} × {m.altura_calculada_cm} cm ·{' '}
                                {formatarMetragem(m.metragem_total_m)} ({m.barras_sugeridas} bar.)
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {planosConsolidados.length > 0 && (
              <div className="at-detalhe-plano-corte">
                <div className="at-detalhe-plano-corte__head">
                  <strong>Plano de Corte Consolidado do Pedido</strong>
                  <span className="at-muted at-meta-xs">
                    Agrupa todas as pernas da mesma moldura entre os itens deste pedido.
                  </span>
                </div>

                {planosConsolidados.map((plano) => {
                  const aberto = resolverPlanoAberto(plano);
                  return (
                    <div key={plano.moldura_id} className="at-corte-acordeao">
                      <button
                        type="button"
                        className="at-corte-toggle"
                        aria-expanded={aberto}
                        onClick={() =>
                          setPlanosAbertos((atual) => ({ ...atual, [plano.moldura_id]: !aberto }))
                        }
                      >
                        <span className="at-corte-toggle__lado">
                          {aberto ? (
                            <ChevronUp size={16} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={16} aria-hidden="true" />
                          )}
                          <span>
                            <strong className="at-mono">{plano.codigo}</strong>
                            {plano.cor ? ` — ${plano.cor}` : ''}
                          </span>
                        </span>
                        <span className="at-muted at-num at-meta-xs">
                          {plano.barras_necessarias} bar. ·{' '}
                          {Number(plano.aproveitamento_percentual || 0).toFixed(1).replace('.', ',')}% aprov.
                        </span>
                      </button>
                      {aberto && <PlanoCorteVisual plano={plano} modo="oficina" />}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <PedidoAnexosSection
            pedidoId={pedido.id}
            statusGeral={pedido.status_geral}
            anexos={pedido.anexos || []}
            onAnexosAtualizados={(novosAnexos) => onAnexosAtualizados?.(pedido, novosAnexos)}
            onNotificar={onNotificar}
          />

          <section>
            <h3 style={{ marginBottom: 'var(--at-space-2)' }}>Histórico de Eventos</h3>
            <div className="at-timeline">
              {(pedido.eventos || []).map((ev) => (
                <div key={ev.id} className="at-timeline__item">
                  <strong>
                    {ev.eixo}: {ev.status_anterior ? `${ev.status_anterior} → ` : ''}{ev.status_novo}
                  </strong>
                  {ev.observacao && <div className="at-secondary">{ev.observacao}</div>}
                  <div className="at-muted at-meta-xs">
                    {formatarData(ev.criado_em)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmCancelar}
        onClose={() => setConfirmCancelar(false)}
        title={`Cancelar ${pedido.numero_pedido}?`}
        confirmLabel="Sim, Cancelar Pedido"
        loading={processando}
        onConfirm={async () => {
          await executarMudanca('geral', 'cancelado');
          setConfirmCancelar(false);
        }}
      >
        <p>Deseja realmente cancelar este pedido? Ele sairá da fila de produção.</p>
        {Number(pedido.valor_pago) > 0 && (
          <Callout variant="warning">
            Há {formatarMoeda(pedido.valor_pago)} já pagos neste pedido. Após cancelar, faça o estorno manual em Pagamentos.
          </Callout>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmExcluir}
        onClose={() => setConfirmExcluir(false)}
        title={`Excluir ${pedido.numero_pedido}?`}
        confirmLabel="Excluir Permanentemente"
        loading={processando}
        onConfirm={async () => {
          setProcessando(true);
          try {
            await onExcluirPedido(pedido);
            setConfirmExcluir(false);
          } finally {
            setProcessando(false);
          }
        }}
      >
        <p>Esta ação removerá o pedido permanentemente do banco de dados.</p>
      </ConfirmDialog>

      <Dialog
        open={Boolean(molduraAmpliada)}
        onClose={() => setMolduraAmpliada(null)}
        title={`Moldura ${molduraAmpliada?.codigo || ''}`}
        size="md"
      >
        <div className="at-anexo-lightbox__media">
          <img
            className="at-anexo-lightbox__img"
            src={molduraAmpliada?.urlFoto || ''}
            alt={`Foto oficial da moldura ${molduraAmpliada?.codigo || ''}`}
          />
        </div>
      </Dialog>
    </>
  );
};

export default PedidoDetalhe;
